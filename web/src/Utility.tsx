import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Spot, type Utility, useApi } from "./api";
import MapStage from "./MapStage";
import { crosses, gapsOf } from "./gaps";
import type { Screen } from "./Scout";
import { useWalls } from "./sight";
import { AddToPlan, Evidence, HeatKey, HeatLayer, NotExact, pct, Pin, Row, Segments, SIDES, Status, Wall } from "./ui";

/** Utility used after the plant has its own entry. Key habits leaves it out, so the two screens count the same rounds. */
const TIMES: [string, string][] = [["", "Up to the plant"], ["Setup", "Before the round"], ["0-20s", "First 20 seconds"], ["20-40s", "20 to 40 seconds"], ["40s+", "After 40 seconds"], ["post", "After the plant"]];
const FIRST = 8;
/** The list a coach goes back to, named after the type they had chosen. */
const LISTS: Record<string, string> = { placeable: "Placeables", recon: "Recon", smoke: "Smokes", stall: "Stall & damage", flash: "Flashes", other: "Movement & other", all: "All utility" };
/** With more places than this, one that is closer than `NEAR` (in map widths) to a place they use more is left out. */
const CROWD = 40, NEAR = matchMedia("(max-width: 700px)").matches ? 0.12 : 0.065;
/** While one place is open the others are only dots, so the map shows one thing at a time. Pointing at a dot shows the rest of it. */
const DOT = { dot: true, size: 10, img: undefined, by: undefined, aim: undefined, loose: false };

/** One row per ability, with the places it is used from inside. The map shows every place of all of them, or only those of the open one. */
export default function UtilityView({ meta, route, go, scope, send, self }: Screen) {
  const [lit, light] = useState<string>();
  const [all, setAll] = useState(false);
  const [further, showFurther] = useState(false);
  /** Whether every wall from the open place is on the map, or only the usual one. */
  const [every, showEvery] = useState(false);
  const cls = route.cls || "placeable";
  const query = { ...scope, player: route.player, agent: route.agent, place: route.place, phase: route.phase, cls: cls === "all" ? "" : cls };
  const { data, error, loading, retry } = useApi<Utility>("utility", query);
  const [agent, ability, zone] = route.pick.split("|");
  const list = useMemo(() => {
    const rows = data?.abilities ?? [];
    return rows.slice(0, all || rows.findIndex((a) => a.agent === agent && a.ability === ability) >= FIRST ? undefined : FIRST);
  }, [data, all, agent, ability]);
  const open = list.find((a) => a.agent === agent && a.ability === ability);
  const spot = open && (open.places.find((s) => s.zone === zone) ?? open.places[0]);
  const narrowed = [route.player, route.agent, route.place, route.event, route.patch, route.comp].some(Boolean);
  const attack = route.side === "attacker";
  const show = route.show === "plants" && !attack ? "" : route.show;
  const pins = useMemo(() => (show ? [] : (open ? [open] : data?.abilities ?? []).flatMap((a) => a.places).sort((a, b) => b.used.k - a.used.k)), [show, open, data]);
  /** The place used in the most rounds of everything on the map. With a single pin there is nothing to compare. */
  const top = pins.length > 1 ? pins[0] : undefined;
  /** The places to draw. `pins` is sorted by use, so the most used one of every area stays. */
  const clear = useMemo(() => {
    if (open || pins.length <= CROWD) return new Set(pins);
    const kept: Spot[] = [];
    for (const s of pins) if (kept.every((k) => Math.hypot(k.u - s.u, k.v - s.v) >= NEAR)) kept.push(s);
    return new Set(kept);
  }, [pins, open]);
  const avoid = useMemo(() => [...[...clear].map((s): [number, number] => [s.u, s.v]), ...(every ? spot?.wall?.setups ?? [] : []).map((w): [number, number] => [w.line[2], w.line[3]])], [clear, spot, every]);
  const one = useApi<Utility>("utility", show === "heat" && open ? { ...query, agent: open.agent, ability: open.ability } : null);
  const heat = open ? one.data?.heat : data?.heat;
  const layers: [string, string][] = [["", "Spots"], ["heat", "Heatmap"], ...(attack ? [["plants", "Spike plants"] as [string, string]] : [])];
  /** Opening one is a step in the browser history, so Back closes it. Changing to another one while it is open isn't. */
  const pick = (id: string) => {
    if (!open) from.current = [panel.current?.scrollTop ?? 0, scrollY];
    go({ pick: id }, open ? false : "open");
  };
  const panel = useRef<HTMLElement>(null);
  /** How far down the list was, in the panel and on a phone's page, so going back shows the same part of it. */
  const from = useRef<[number, number]>(undefined);
  useLayoutEffect(() => {
    if (open) { panel.current?.scrollTo({ top: 0, behavior: "instant" }); return; }
    if (!from.current) return;
    panel.current?.scrollTo({ top: from.current[0], behavior: "instant" });
    scrollTo({ top: from.current[1], behavior: "instant" });
    from.current = undefined;
  }, [!open]);
  const close = () => {
    panel.current?.querySelector<HTMLElement>(".item.open > button")?.focus({ preventScroll: true });
    go({ pick: "" }, "close");
  };
  const shut = useRef(close);
  shut.current = close;
  const closable = !!open && show !== "plants";
  useEffect(() => {
    if (!closable) return;
    // In a menu, Escape belongs to the menu.
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest?.("select, input")) shut.current(); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [closable]);
  const who = (s: { agent: string }) => meta.agents[s.agent]?.name ?? s.agent;
  const pin = (key: string, s: Spot, props: object) => <Pin key={key} u={s.u} v={s.v} img={s.img} aim={s.wall ? null : s.aim} loose={!s.exact} by={meta.agents[s.agent]?.img} size={(open ? 12 : 10) + 7 * Math.min(1, (s.used.pct ?? 0) / 60)} top={s === top} {...props} />;
  const drawn = show === "heat" ? (open ? [open] : data?.abilities ?? []) : pins;
  const cast = (s: Spot, text: string) => (s.exact ? text : `Cast from ${text}`);
  const raised = pins.find((s) => s.id === lit);
  const same = (s: Spot) => s.agent === raised?.agent && s.ability === raised.ability;
  /** Which of the walls from the open place is drawn. Another place starts on its usual one again. */
  const [chosen, choose] = useState<[string, number]>(["", 0]);
  const setup = spot && chosen[0] === spot.id && spot.wall?.setups[chosen[1]] ? chosen[1] : 0;
  /** The plan gets the wall that is on screen, not always the usual one. */
  const add = (s: Spot) => {
    const w = s.wall?.setups[setup];
    if (!w) return send(s, `${who(s)} ${s.name} from ${s.zone}: ${s.used.k}/${s.used.n} rounds.`);
    const [x1, y1, x2, y2] = w.line;
    send({ ...s, u: x1, v: y1, aim: Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI) }, `${who(s)} ${s.name} from ${s.zone} toward ${w.toward}: ${w.n} of the ${s.wall!.of} walls from there.`);
  };
  const wall = spot?.wall?.setups[setup];
  // Ones they tried a single time only make the list longer, until the coach asks for all of them.
  const once = spot?.wall?.setups.filter((w, i) => i && w.n === 1).length ?? 0;
  const plan = useWalls(meta.maps[route.map].img, !!wall);
  const gaps = useMemo(() => (plan && wall ? gapsOf(plan, meta.maps[route.map], wall.line) : []), [plan, wall, meta, route.map]);
  const cuts = useMemo(() => (plan && wall ? crosses(plan, meta.maps[route.map], wall.line) : []), [plan, wall, meta, route.map]);
  /** In how many of its throws there is a gap at that end too. */
  const ends = useMemo(() => (plan && wall ? wall.throws.map((t) => gapsOf(plan, meta.maps[route.map], t).map((g) => g.end)) : []), [plan, wall, meta, route.map]);
  return (
    <div className="work">
      <MapStage map={meta.maps[route.map]} under={show === "heat" && heat && <HeatLayer heat={heat} />} avoid={avoid} tagged={[spot?.zone, raised?.zone]} focus={data && (!show && spot ? [spot.u, spot.v] : null)}
        place={route.place}
        toolbar={<><Segments label="Map layer" value={show} onChange={(show) => go({ show })} items={layers} /><NotExact of={drawn} heat={show === "heat"} /></>}
        caption={spot && <p><b>{who(spot)} {spot.name} from {spot.zone}</b><br />{spot.used.k} of {spot.used.n} rounds ({pct(spot.used)}), mostly {spot.players[0]?.name}</p>}>
        {data && show === "plants" && data.plants.points.map(([u, v, won], i) => <circle key={i} className={won ? "plant won" : "plant"} cx={u * 1000} cy={v * 1000} r="8" />)}
        {!show && <Wall of={spot} setup={setup} every={every} gaps={gaps} />}
        {raised !== spot && <Wall of={raised} />}
        {pins.filter((s) => clear.has(s) || same(s)).reverse().map((s) => pin(s.id, s, { ...(spot && s !== spot && DOT), away: !open && !!raised && !same(s), label: `${who(s)} ${s.name}, ${s.zone}: ${s.used.k} of ${s.used.n} rounds`, onClick: () => pick(s.id), onHover: (on: boolean) => light(on ? s.id : undefined) }))}
        {!show && spot && pin("open", spot, { hot: true, tag: cast(spot, spot.zone) })}
        {raised && raised !== spot && pin("lit", raised, { lit: true, tag: open ? cast(raised, `${raised.zone} ${pct(raised.used)}`) : `${raised.name}, ${raised.exact ? "" : "cast from "}${raised.zone}` })}
      </MapStage>
      <section ref={panel} className={`panel ${loading ? "busy" : ""}`}>
        {closable && <div className="backbar"><button onClick={close} title="Back to the list (Esc)">← {LISTS[cls] ?? meta.classes[cls]}</button></div>}
        {show === "plants" ? <>
          <h2>Where {self ? "we" : "they"} plant</h2>
          <ul className="plain">{data?.plants.sites.map((s) => <li key={s.site}><b>{s.site} site</b><span>{s.k} of {s.n} plants</span><strong>{pct(s)}</strong></li>)}</ul>
          <p className="note"><i className="swatch won" /> round won <i className="swatch" /> round lost</p>
        </> : <>
          {!open && <>
            <h2>Where {self ? "we" : "they"} use utility on {SIDES[route.side].toLowerCase()}</h2>
            <div className="row">
              <label className="field"><span>Type of utility</span><select value={cls} onChange={(e) => go({ cls: e.target.value, pick: "" })}>{Object.entries(meta.classes).map(([id, n]) => <option key={id} value={id}>{n}</option>)}<option value="all">All utility</option></select></label>
              <label className="field"><span>Time in round</span><select value={route.phase} onChange={(e) => go({ phase: e.target.value, pick: "" })}>{TIMES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            </div>
          </>}
          <Status loading={loading && !data} error={error} retry={retry} empty={data && !list.length ? `Nothing repeated ${route.place ? `at ${route.place}` : "here"}. Try another type of utility, a longer period${narrowed ? ", or turn off a filter above" : ""}.` : undefined} />
          {show === "heat" && heat && <HeatKey max={heat.max} unit="rounds" />}
          <ol className="items">{(open ? [open] : list).map((a) => {
            const id = `${a.agent}|${a.ability}`, busiest = a.places[0];
            return (
              <Row key={id} open={a === open} lit={!open && a.places.some((s) => s.id === lit)} onHover={(on) => light(on && !open ? busiest?.id : undefined)} onToggle={() => (a === open ? close() : pick(id))}
                lead={a.img && <img src={a.img} alt="" width="26" height="26" />} title={a.name} note={!open && top?.agent === a.agent && top.ability === a.ability ? <>{who(a)}<mark>★ Most used: {top.zone}</mark></> : who(a)} rate={a.used} art={meta.agents[a.agent]?.portrait}>
                {!a.places.length ? <p className="note tight">Used in {a.used.k} rounds, never twice from the same place.</p> : <>
                  <ul className="places">{a.places.slice(0, further || a.places.indexOf(spot!) >= FIRST ? undefined : FIRST).map((s) => (
                    <li key={s.id}><button aria-pressed={s === spot} className={s.id === lit ? "lit" : ""} onClick={() => pick(s.id)} onPointerEnter={() => light(s.id)} onPointerLeave={() => light(undefined)}><b>{s.zone}</b><small>{s.used.k} of {s.used.n}{s === top && <mark>★ Most used</mark>}</small><strong>{pct(s.used)}</strong></button></li>
                  ))}</ul>
                  {!further && a.places.length > FIRST && a.places.indexOf(spot!) < FIRST && <button className="wide" onClick={() => showFurther(true)}>Show {a.places.length - FIRST} more places</button>}
                  {spot && a === open && <>
                    <p className="note tight">{a.places.length > 1 ? <><i className="spotdot" />Dots on the map are the other places. Point at one to see it.</> : `The only place ${self ? "we" : "they"} used it from more than once.`}</p>
                    {!a.exact && <p className="notexact"><b>Not the actual location.</b> {a.name} was used from here. The match data doesn't record where it ends up.</p>}
                    {spot.wall && wall && <>
                      <h3>{spot.wall.setups.length > 1 ? `${spot.wall.setups.length} different walls from ${spot.zone}` : `The wall from ${spot.zone}`}</h3>
                      {spot.wall.setups.length > 1 && <button className="wide" aria-pressed={every} onClick={() => showEvery(!every)}>{every ? "Show only the usual wall" : `Show all ${spot.wall.setups.length} walls on the map`}</button>}
                      <ul className="places">{spot.wall.setups.map((w, i) => (!i || every || w.n > 1 || i === setup) && (
                        <li key={i}><button aria-pressed={i === setup} onClick={() => choose([spot.id, i])}><b>Toward {w.toward}</b><small>{w.n} of {spot.wall!.of}{!i && spot.wall!.setups.length > 1 && ", the usual one"}</small><strong>{Math.round((100 * w.n) / spot.wall!.of)}%</strong></button></li>
                      ))}</ul>
                      {!every && once > 0 && <p className="note tight">{once} more {once === 1 ? "wall was" : "walls were"} only used once.</p>}
                      {!!cuts.length && <p className="note tight"><b>Runs through</b> {cuts.join(", ")}.</p>}
                      {plan && <>
                        <h3>Gaps in this wall</h3>
                        {gaps.length ? <ul className="gaps">{gaps.map((g) => { const k = ends.filter((e) => e.includes(g.end)).length; return (
                          <li key={g.end}><b>About {Math.round(g.metres)} m open {g.end === "far" ? "past the far end" : "behind where it starts"}, at {g.zone}.</b> Either team can walk or look around the wall there. {k === wall.throws.length ? "It was open every time." : `Open in ${k} of ${wall.throws.length} throws.`}</li>
                        ); })}</ul> : <p className="note tight">None at the ends: both close against a wall of the map.</p>}
                      </>}
                      <p className="note tight">Drawn at the full 60 m, and it goes through walls. The shaded area is where most throws ran. Gaps are measured on the floor plan, which has no heights: from high ground, players may also see over the wall, which is about 4 m tall.</p>
                    </>}
                    <dl>
                      <div><dt>Who</dt><dd>{spot.players.map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>
                      <div><dt>When</dt><dd>{spot.when.filter((w) => w.n).map((w) => `${w.id === "Setup" ? "Before the round" : w.id}: ${w.n}`).join(", ")}</dd></div>
                    </dl>
                    <Evidence level={spot.strength} />
                    <AddToPlan onClick={() => add(spot)} />
                  </>}
                </>}
              </Row>
            );
          })}</ol>
          {!open && list.length < (data?.abilities.length ?? 0) && <button onClick={() => setAll(true)}>Show {data!.abilities.length - list.length} more</button>}
          <p className="note">{!open && top && "★ marks the place used in the most rounds in this view. "}{clear.size < pins.length && `${pins.length - clear.size} places close to a more used one are hidden. Point at an ability, or open it, to see all of its places. `}{!open && !show && "Places used only once are left out. "}Percentages count rounds with that agent, up to the plant. Icons show where the player stood and faced. An ability icon means the utility is there too. An agent's face with a dashed ring means they used it from there, and it ended up somewhere else, which the match data doesn't record.</p>
        </>}
      </section>
    </div>
  );
}
