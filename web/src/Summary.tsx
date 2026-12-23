import { type Go, type Route, TeamBanner } from "./App";
import { type Card, type Meta, type Strength, type Summary as Page, type SummaryMap, type Team, useApi } from "./api";
import { Period } from "./MapSelect";
import { AgentIcon, day, Lasts, pct, SIDES, Status } from "./ui";

const FEW = 3;   // up to a best of three, there is room for two habits a side
const ROOMY = 7; // more maps than this need smaller print to stay on one sheet
const LEVELS: Strength[] = ["strong", "fair"];

/** Match day on one page: who to expect on each map, what they do there, and our answer. Prints on one sheet. */
export default function Summary({ meta, team, us, route, go, pickTeam }: { meta: Meta; team: Team; us?: Team; route: Route; go: Go; pickTeam: (t: Team) => void }) {
  const { data, error, loading } = useApi<Page>("summary", { team: team.id, us: us?.id, since: route.since, until: route.until });
  const self = team.id === us?.id;
  const picked = route.maps.split(",").filter((m) => data?.maps.some((x) => x.map === m));
  const shown = data?.maps.filter((m) => (picked.length ? picked.includes(m.map) : m.current)) ?? [];
  const old = data?.maps.filter((m) => !m.current) ?? [];
  const toggle = (map: string) => go({ maps: (picked.includes(map) ? picked.filter((m) => m !== map) : [...picked, map]).join() });
  const lineup = data?.lasting.lineup;
  const unsure = shown.some((m) => [...m.defender, ...m.attacker].some((c) => c.spot?.exact === false));
  const names = (maps: SummaryMap[]) => maps.map((m) => meta.maps[m.map].name).join(", ");
  return (
    <main className={`summary ${self ? "self" : ""}`}>
      <TeamBanner meta={meta} team={team} self={self} size={72} pick={pickTeam} go={go} />
      <div className="page">
      <div className="askline">
        <div><h2 className="ask">Match summary</h2>{data?.from && <p className="note tight">{data.games} {data.games === 1 ? "map" : "maps"}, {day(data.from)} to {day(data.to!)}</p>}</div>
        <div className="tools"><Period team={team} route={route} go={go} /><button onClick={() => go({ tab: "", maps: "" }, true)}>Choose one map</button><button className="primary" onClick={() => print()} disabled={!shown.length}>Print</button></div>
      </div>
      {!data?.maps.length ? <Status loading={loading} error={error} empty="No matches in this period. Choose a longer one above." /> : <>
        <div className="veto">
          <p id="veto">{picked.length ? "Showing only these maps:" : "Maps decided? Pick them to show only those, with more detail."}</p>
          <div className="chips" role="group" aria-labelledby="veto">
            {data.maps.map((m) => <button key={m.map} aria-pressed={picked.includes(m.map)} onClick={() => toggle(m.map)}>{meta.maps[m.map].name}</button>)}
            {!!picked.length && <button className="plain" onClick={() => go({ maps: "" })}>Show all</button>}
          </div>
        </div>
        <ul className={`sheet ${shown.length > ROOMY ? "dense" : ""} ${loading ? "busy" : ""}`}>{shown.map((m) => <MapRow key={m.map} meta={meta} m={m} self={self} many={shown.length <= FEW} open={(c) => go({ map: m.map, side: c.side, tab: "insights", habit: c.id }, true)} />)}</ul>
        <div className="legend">
          {LEVELS.map((l) => data.lasting[l] && <p key={l}><Lasts level={l} /> <small>{Math.round(data.lasting[l]!.lasted * 100)}% of habits this clear were still there in later matches.</small></p>)}
          {unsure && <p><small><b>Numbers on the maps show where the player stood.</b> That isn't the actual location of smokes and other utility that is thrown, sent out or placed from a map.</small></p>}
          {lineup && <p><small>Teams brought the same five agents as last time on a map {Math.round(lineup.same * 100)}% of the time.</small></p>}
          {!picked.length && !!old.length && <p><small>Left out: {names(old)}. No team in our data played {old.length > 1 ? "them" : "it"} in the month before {self ? "our" : "their"} last match.</small></p>}
        </div>
      </>}
      </div>
    </main>
  );
}

function MapRow({ meta, m, self, many, open }: { meta: Meta; m: SummaryMap; self: boolean; many: boolean; open: (c: Card) => void }) {
  const map = meta.maps[m.map];
  const sides = (["defender", "attacker"] as const).map((side) => ({ side, cards: m[side].slice(0, many ? 2 : 1) }));
  const cards = sides.flatMap((s) => s.cards);
  const at = (c: Card) => (c.spot ? [c.spot.u, c.spot.v] : c.at!).map((x) => x * 1000);
  return (
    <li className="maprow">
      <div className="where">
        <svg viewBox="0 0 1000 1000" role="img" aria-label={`${map.name}, with the habits marked by number`}>
          {map.floor && <image className="onscreen" href={map.floor} width="1000" height="1000" />}
          <image className={map.floor && "onpaper"} href={map.img} width="1000" height="1000" />
          {cards.map((c, i) => <g key={c.id} transform={`translate(${at(c).join()})`}><circle r="62" /><text dy="30">{i + 1}</text></g>)}
        </svg>
        <div>
          <h3>{map.name}</h3>
          <p className="muted">Played {m.played === 1 ? "once" : `${m.played} times`}</p>
          <ul className="five" aria-label="Last lineup">{m.lineup.players.map((p) => <li key={p.name}><AgentIcon meta={meta} id={p.agent} size={30} /><span>{p.name}</span></li>)}</ul>
          <p className="muted">{m.played === 1 ? `Lineup on ${day(m.lineup.last)}` : `Last lineup, used in ${m.lineup.n} of ${m.played}`}</p>
        </div>
      </div>
      {sides.map(({ side, cards: list }) => (
        <section key={side}>
          <h4>{self ? "Us" : "Them"} on {SIDES[side].toLowerCase()}</h4>
          {!list.length && <p className="muted">{m.enough ? `Nothing stands out. ${self ? "We" : "They"} play it much like other teams.` : "Too few matches to find habits."}</p>}
          {list.map((c) => (
            <article key={c.id}>
              <button onClick={() => open(c)} title="Open on the map"><em>{cards.indexOf(c) + 1}</em><b>{c.title}</b></button>
              <p className="muted"><Dots level={c.level} /> {pct(c.rate)} of rounds, others {c.others}%</p>
              <p>{c.answer}</p>
            </article>
          ))}
        </section>
      ))}
    </li>
  );
}

const Dots = ({ level }: { level: Strength }) => <span className={`evidence ${level}`} title={level === "strong" ? "Likely to last" : "May last"}><i /><i /><i /></span>;
