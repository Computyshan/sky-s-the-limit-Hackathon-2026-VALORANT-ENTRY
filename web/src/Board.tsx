import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Meta, useApi } from "./api";
import { type Area, areaOf, brief, isHabit, repeats, sizeOf, turns } from "./areas";
import MapStage, { At, type Edit, type StageHandle, useLens } from "./MapStage";
import { enough, floorAt, type Heights, relief, scan, useWalls, type Walls } from "./sight";
import { More, Segments, SIDES, toast } from "./ui";

type Kind = "agent" | "ability" | "mark" | "arrow" | "line" | "zone" | "text" | "pen";
type Point = [number, number];
type Item = { id: string; type: Kind; who: "opp" | "us"; u: number; v: number; u2?: number; v2?: number; /** Where a pen line goes. The first one is also u and v. */ pts?: Point[]; agent?: string; ability?: string; img?: string; aim?: number; /** Metres, for walls that can be shorter. */ len?: number; /** Metres above the floor, and whether that is the upper of two storeys. */ up?: number; high?: boolean; /** Show the ground it covers. */ area?: boolean; text?: string };
type Step = { id: string; name: string; note: string; items: Item[] };
/** `vs` is the team it was started for, so habits of another team don't end up in it. */
type Plan = { id: string; name: string; map: string; side: string; vs?: string; updated: number; steps: Step[] };
export type Draft = { key: number; map: string; side: string; team: string; note: string; item: Omit<Item, "id" | "who"> };
/** A plan as it was, and the step that was open, so Undo also shows what it brought back. */
type Moment = { plan: Plan; at: number };
type Tool = "move" | "stamp" | "arrow" | "line" | "zone" | "text" | "pen" | "erase";

const KEY = "c9-valorant-plans";
const NEW = "New plan";
const uid = () => Math.random().toString(36).slice(2, 10);
const blank = (map: string, side = "attacker", name = NEW): Plan => ({ id: uid(), name, map, side, updated: Date.now(), steps: ["Setup", "Execute", "After plant"].map((n) => ({ id: uid(), name: n, note: "", items: [] })) });
const isPlan = (p: any, maps: object): p is Plan => p && typeof p.name === "string" && p.map in maps && Array.isArray(p.steps) && p.steps.length > 0 && p.steps.every((s: any) => typeof s?.name === "string" && Array.isArray(s.items));

/** Plans saved by an older version have steps without an id. */
const complete = (p: Plan): Plan => ({ ...p, steps: p.steps.map((s) => ({ ...s, id: s.id ?? uid(), note: s.note ?? "" })) });

function load(maps: object): Plan[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown[]).filter((p): p is Plan => isPlan(p, maps)).map(complete); } catch { return []; }
}

/** Worth keeping: it has something in it, or the coach gave it a name. */
const used = (p: Plan) => p.name !== NEW || p.steps.some((s) => s.items.length || s.note);

/** Always shows a plan for `map`, the one in the page header. Opening a plan for another map changes the header with it. */
export default function Board({ meta, draft, opponent, map, onMap, onOpen }: { meta: Meta; draft: Draft | null; opponent: string; map: string; onMap: (map: string) => void; onOpen: (map: string) => void }) {
  const [plans, setPlans] = useState<Plan[]>(() => { const p = load(meta.maps); return p.some((x) => x.map === map) ? p : [blank(map), ...p.filter(used)]; });
  const [open, setOpen] = useState(() => plans.find((p) => p.map === map)!.id);
  const [opened, setAt] = useState(0);
  const [tool, setTool] = useState<Tool>("move");
  const [who, setWho] = useState<"us" | "opp">("us");
  const [agent, setAgent] = useState("jett");
  const [stamp, setStamp] = useState<{ ability?: string; img: string }>({ img: meta.agents.jett.img });
  const [picked, pick] = useState<string>();
  const [past, setPast] = useState<Moment[]>([]);
  const [future, setFuture] = useState<Moment[]>([]);
  const [temp, setTemp] = useState<Item | null>(null);
  const [areas, setAreas] = useState(true);
  const [renaming, rename] = useState<string>();
  const [sliding, slide] = useState<{ from: number; to: number } | null>(null);
  const stage = useRef<StageHandle>(null);
  const whole = useRef<HTMLDivElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const labelBox = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: string; end: string | null; du: number; dv: number; u: number; v: number; moved: boolean; tag: string } | null>(null);
  const pen = useRef<Point[]>(null);
  /** `items` is what is left so far, because the mouse can move twice before the screen is drawn again. */
  const rub = useRef<{ id?: string; from: Point; at: Point; items: Item[]; moved: boolean; tag: string } | null>(null);
  const grip = useRef<{ from: number; x: number; y: number } | null>(null);
  const undoTo = useRef<{ plan: Plan; at: number; past: Moment[]; future: Moment[]; tool: Tool; picked?: string } | null>(null);
  const burst = useRef({ tag: "", time: 0 });
  const copied = useRef<Item>(undefined);
  const typeNext = useRef(false);
  const plan = plans.find((p) => p.id === open) ?? plans[0];
  const at = Math.min(opened, plan.steps.length - 1);
  const step = plan.steps[at];
  const item = step.items.find((i) => i.id === picked);
  const metre = Math.abs(meta.maps[plan.map].xm);
  const area = item?.type === "ability" ? areaOf(item.ability) : undefined;
  const [relieved, setRelief] = useState(false);
  const sights = areas ? step.items.filter((i) => { const a = covers(i) && areaOf(i.ability); return a && a.kind === "sight" && (!brief(a) || i.id === picked); }) : [];
  const walls = useWalls(meta.maps[plan.map].img, sights.length > 0 || relieved || area?.kind === "sight");
  const { data: heights } = useApi<Heights>("heights", { map: plan.map });
  const ground = useMemo(() => (relieved && walls && enough(heights) ? relief(walls, heights) : undefined), [relieved, walls, heights]);
  const spot = area?.kind === "sight" && walls ? floorAt(walls, heights, item!.u, item!.v) : undefined;

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(plans)); } catch { toast("This browser is out of space, so changes aren't being saved. Export the plan to a file."); } }, [plans]);

  /** Every change can be undone. Changes with the same `tag` in quick succession, like typing or dragging, are undone together. */
  const write = (next: Plan, tag = "", before: Moment = { plan, at }) => {
    const { tag: last, time } = burst.current, now = Date.now();
    const same = tag && tag === last && (tag.startsWith("drag") || now - time < 1500);
    burst.current = { tag, time: now };
    if (!same) setPast((p) => [...p.slice(-49), before]);
    setFuture([]);
    setPlans((all) => all.map((p) => (p.id === next.id ? { ...next, updated: now } : p)));
  };
  const forget = () => { setPast([]); setFuture([]); burst.current.tag = ""; };
  const withStep = (p: Plan, change: Partial<Step>, i = at): Plan => ({ ...p, steps: p.steps.map((s, j) => (j === i ? { ...s, ...change } : s)) });
  const setItems = (items: Item[], tag?: string) => write(withStep(plan, { items }), tag);
  /** A team can only have one of each agent, so placing one again moves it. Both teams can have the same agent. */
  const twinOf = (i: Pick<Item, "type" | "agent">, side: Item["who"]) => (i.type === "agent" && i.agent ? step.items.find((x) => x.type === "agent" && x.agent === i.agent && x.who === side) : undefined);
  const add = (i: Omit<Item, "id" | "who">, side = who, tag?: string) => {
    const twin = twinOf(i, side);
    if (twin) {
      setItems(step.items.map((x) => (x === twin ? { ...x, u: i.u, v: i.v } : x))); pick(twin.id);
      toast(`${meta.agents[i.agent!]?.name ?? "This agent"} was already in this step, so it moved here.`);
      return twin.id;
    }
    const made = { ...i, id: uid(), who: side }; setItems([...step.items, made], tag); pick(made.id);
    return made.id;
  };
  const change = (p: Partial<Item>, tag?: string) => setItems(step.items.map((i) => (i.id === picked ? { ...i, ...p } : i)), tag);
  const remove = () => { setItems(step.items.filter((i) => i.id !== picked)); pick(undefined); };
  const swapSide = () => {
    const to = item!.who === "us" ? "opp" : "us";
    if (twinOf(item!, to)) return toast(`${to === "us" ? "We" : "The opponent"} already ${to === "us" ? "have" : "has"} ${meta.agents[item!.agent!]?.name ?? "this agent"} in this step.`);
    change({ who: to });
  };
  const travel = (from: Moment[], setFrom: typeof setPast, setTo: typeof setPast) => {
    const last = from.at(-1);
    if (!last) return;
    burst.current.tag = "";
    setFrom(from.slice(0, -1)); setTo((t) => [...t, { plan, at }]);
    setPlans((all) => all.map((p) => (p.id === last.plan.id ? last.plan : p)));
    setAt(last.at); rename(undefined);
    if (last.plan.map !== map) onMap(last.plan.map);
  };
  const undo = () => travel(past, setPast, setFuture);
  const redo = () => travel(future, setFuture, setPast);
  const go = (p: Plan) => { setOpen(p.id); setAt(0); pick(undefined); rename(undefined); forget(); if (p.map !== map) onMap(p.map); };
  const arm = (t: Tool) => { setTool(t); if (t !== "move") pick(undefined); };
  const pickAgent = (id: string) => { setAgent(id); setStamp({ img: meta.agents[id].img }); };

  // ---- steps
  const show = (i: number) => { if (i < 0 || i >= plan.steps.length) return; setAt(i); if (i !== at) pick(undefined); };
  /** Goes right after the open step. A copy starts from the same positions, so only what changes has to be moved. */
  const addStep = (copy: boolean) => {
    let n = plan.steps.length + 1;
    while (plan.steps.some((s) => s.name === `Step ${n}`)) n++;
    const made: Step = { id: uid(), name: `Step ${n}`, note: "", items: copy ? step.items.map((i) => ({ ...i, id: uid() })) : [] };
    write({ ...plan, steps: plan.steps.toSpliced(at + 1, 0, made) }); setAt(at + 1); pick(undefined);
  };
  const moveStep = (from: number, to: number) => {
    if (from === to || to < 0 || to >= plan.steps.length) return;
    const steps = plan.steps.toSpliced(from, 1).toSpliced(to, 0, plan.steps[from]);
    write({ ...plan, steps }); setAt(steps.indexOf(step));
  };
  const removeStep = (i: number) => {
    if (plan.steps.length < 2) return toast("A plan needs at least one step.");
    const gone = plan.steps[i];
    write({ ...plan, steps: plan.steps.toSpliced(i, 1) });
    setAt(i < at ? at - 1 : Math.min(at, plan.steps.length - 2)); if (i === at) pick(undefined);
    toast(`Removed “${gone.name}”.`, ["Put it back", () => putBack.current(plan.id, gone, i)]);
  };
  // Through a ref, because the message can still be pressed after other changes.
  const putBack = useRef<(id: string, s: Step, i: number) => void>(() => {});
  putBack.current = (id, s, i) => {
    const p = plans.find((x) => x.id === id);
    if (!p || p.steps.some((x) => x.id === s.id)) return;
    if (p !== plan) go(p);
    write({ ...p, steps: p.steps.toSpliced(i, 0, s) }, "", { plan: p, at: p === plan ? at : 0 }); setAt(Math.min(i, p.steps.length)); pick(undefined);
  };
  const nameStep = (s: Step, name: string) => {
    rename(undefined);
    if (name.trim() && name.trim() !== s.name) write({ ...plan, steps: plan.steps.map((x) => (x.id === s.id ? { ...x, name: name.trim() } : x)) });
  };

  // The map was changed in the page header.
  useLayoutEffect(() => {
    if (plan.map === map) return;
    const there = plans.find((p) => p.map === map) ?? blank(map);
    setPlans((all) => (all.includes(there) ? all : [there, ...all.filter(used)]));
    go(there);
  }, [map]);

  // A habit sent from another screen lands in a plan for that map, side and team, or starts a new one.
  const taken = useRef<number>(undefined);
  useEffect(() => {
    if (!draft || taken.current === draft.key) return;
    taken.current = draft.key;
    const answer = draft.side === "defender" ? "attacker" : "defender";
    const fits = (p: Plan) => p.map === draft.map && p.side === answer && (p.vs === draft.team || (!p.vs && used(p)));
    const found = fits(plan) ? plan : plans.find(fits);
    const base = found ?? { ...blank(draft.map, answer, `${meta.maps[draft.map].name} vs ${draft.team}`), vs: draft.team };
    const made: Item = { ...draft.item, id: uid(), who: "opp", ...(draft.item.type === "ability" && { area: !!areaOf(draft.item.ability)?.self }) };
    const first = base.steps[0];
    const next = withStep(base, { items: [...first.items, made], note: [first.note, draft.note].filter(Boolean).join("\n") }, 0);
    if (found !== plan) forget();
    if (found) write(next, "", { plan: found, at: 0 }); else setPlans((all) => [next, ...all.filter(used)]);
    setOpen(next.id); setAt(0); pick(made.id); setTool("move");
    toast(found ? `Added to “${next.name}”.` : `Started a plan: “${next.name}”.`, ["Open plan board", () => onOpen(next.map)]);
  }, [draft]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const on = e.target as HTMLElement;
      if (e.altKey || !whole.current?.checkVisibility() || on.closest('textarea, select, input:not([type="range"]), .pop, dialog')) return;
      if ((drag.current || rub.current || temp) && e.key !== "Escape") return;
      const k = e.key.toLowerCase(), slider = on.matches("input");
      const nudge = (x: number, y: number) => {
        // Up is up on the screen, however the map is turned.
        const a = (-stage.current!.look().rot * Math.PI) / 180, far = e.shiftKey ? 0.02 : 0.004;
        const du = (x * Math.cos(a) - y * Math.sin(a)) * far, dv = (x * Math.sin(a) + y * Math.cos(a)) * far;
        change(shift(item!, du, dv), `nudge ${item!.id}`);
      };
      const paste = () => {
        const { id: _, who: side, ...rest } = copied.current!;
        const covered = step.items.some((i) => i.type === rest.type && i.u === rest.u && i.v === rest.v);
        add(covered && !twinOf(rest, side) ? { ...rest, ...shift(rest, 0.03, 0.03) } : rest, side); setTool("move");
      };
      let act: (() => void) | undefined | false;
      if (e.ctrlKey || e.metaKey) {
        if (k === "z") act = e.shiftKey ? redo : undo;
        else if (k === "y") act = redo;
        else if (k === "c" && !e.shiftKey) act = item && !getSelection()?.toString() && (() => { copied.current = item; toast("Copied. Press Ctrl+V in any step to paste it."); });
        else if (k === "v" && !e.shiftKey) act = copied.current && paste;
      } else if (k.startsWith("arrow")) {
        if (item && !slider) act = () => nudge(Number(k === "arrowright") - Number(k === "arrowleft"), Number(k === "arrowdown") - Number(k === "arrowup"));
      } else if (k === "," || k === ".") act = () => show(at + (k === "." ? 1 : -1));
      else if (e.repeat) return;
      else if (k === "delete" || k === "backspace") act = e.shiftKey ? () => removeStep(at) : item && remove;
      else if (k === "escape") { setTemp(null); pen.current = rub.current = null; pick(undefined); setTool("move"); return; }
      else if (k === "enter") act = item && !on.closest("button, a, summary, label") && (() => labelBox.current?.focus());
      else if (k === "<" || k === ">") act = () => moveStep(at, at + (k === ">" ? 1 : -1));
      else if (k === "n") act = () => addStep(!e.shiftKey);
      else if (k === "?") act = () => help.current!.showModal();
      else if (/^[1-9]$/.test(k)) act = () => show(+k - 1);
      else if (e.shiftKey) return;
      else if (k === "r" || k === "f2") act = () => rename(step.id);
      else if (k === "g") act = () => setAreas(!areas);
      else if (k === "h") act = enough(heights) && (() => setRelief(!relieved));
      else if (k === "x") act = () => setWho(who === "us" ? "opp" : "us");
      else { const t = TOOLS.find(([, , hint]) => hint.toLowerCase() === k); act = t && (() => arm(t[0])); }
      if (act) { e.preventDefault(); e.stopPropagation(); act(); }
    };
    // Before the map sees it, because arrow keys move the selected item instead of the map.
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  });

  // Returning false hands the drag to the map, which moves it.
  const edit: Edit = {
    down: (u, v, e) => {
      undoTo.current = { plan, at, past, future, tool, picked };
      if (tool === "move") {
        const on = e.target as Element, id = on.closest("[data-id]")?.getAttribute("data-id") ?? undefined;
        pick(id);
        const hit = step.items.find((i) => i.id === id);
        if (hit) drag.current = { id: hit.id, end: on.getAttribute("data-end"), du: u - hit.u, dv: v - hit.v, u, v, moved: false, tag: `drag ${uid()}` };
        // Their abilities are most likely what comes next.
        if (hit?.type === "agent" && hit.agent && hit.agent in meta.agents) { pickAgent(hit.agent); setWho(hit.who); }
        return !!hit;
      }
      if (tool === "stamp") {
        const aimed = turns(areaOf(stamp.ability)), tag = `drag ${uid()}`;
        const id = add({ type: stamp.ability ? "ability" : "agent", agent, ability: stamp.ability, img: stamp.img, u, v, ...(aimed && { aim: 0 }) }, who, tag);
        // Keep holding to point a wall or a cone the right way.
        if (aimed) drag.current = { id, end: "aim", du: 0, dv: 0, u, v, moved: false, tag };
        if (!stamp.ability || !repeats(stamp.ability)) setTool("move");
      }
      else if (tool === "text") { add({ type: "text", text: "Note", u, v }); setTool("move"); typeNext.current = e.pointerType !== "touch"; }
      else if (tool === "pen") { pen.current = [[u, v]]; pick(undefined); setTemp({ id: "temp", type: "pen", who, u, v, pts: pen.current }); }
      else if (tool === "erase") rub.current = { id: (e.target as Element).closest("[data-id]")?.getAttribute("data-id") ?? undefined, from: [u, v], at: [u, v], items: step.items, moved: false, tag: `drag ${uid()}` };
      else setTemp({ id: "temp", type: tool, who, u, v, u2: u, v2: v });
      return true;
    },
    move: (u, v) => {
      const { unit } = stage.current!.look(), line = pen.current, r = rub.current;
      if (line) {
        const [pu, pv] = line.at(-1)!;
        if (Math.hypot(u - pu, v - pv) < 2 * unit) return;
        pen.current = [...line, [u, v]];
        return setTemp({ id: "temp", type: "pen", who, u: line[0][0], v: line[0][1], pts: pen.current });
      }
      if (r) {
        if (!r.moved && Math.hypot(u - r.from[0], v - r.from[1]) < 4 * unit) return;
        const left = r.items.flatMap((i) => (i.type === "pen" ? rubOut(i, r.at, [u, v], ERASER * unit, unit) : [i]));
        r.moved = true; r.at = [u, v];
        if (left.length !== r.items.length || left.some((i, n) => i !== r.items[n])) { r.items = left; setItems(left, r.tag); }
        return;
      }
      if (temp) setTemp({ ...temp, u2: u, v2: v });
      const d = drag.current;
      if (!d || (!d.moved && Math.hypot(u - d.u, v - d.v) < 0.003)) return;
      d.moved = true;
      setItems(step.items.map((i) => {
        if (i.id !== d.id) return i;
        if (d.end === "aim") {
          const far = Math.hypot(u - i.u, v - i.v), a = areaOf(i.ability);
          if (far < 14 * unit) return i;
          return { ...i, aim: Math.round((Math.atan2(v - i.v, u - i.u) * 180) / Math.PI), ...(a?.kind === "box" && a.min && { len: Math.round(Math.max(a.min, Math.min(a.to - a.from, far / metre - a.from)) * 10) / 10 }) };
        }
        if (d.end) return d.end === "1" ? { ...i, u, v } : { ...i, u2: u, v2: v };
        return { ...i, ...shift(i, u - d.du - i.u, v - d.dv - i.v) };
      }), d.tag);
    },
    up: () => {
      const line = pen.current, r = rub.current;
      drag.current = pen.current = rub.current = null;
      if (line && line.length > 1) { add({ type: "pen", u: line[0][0], v: line[0][1], pts: thin(line, stage.current!.look().unit) }); pick(undefined); }
      // A click removes whatever is under it. Rubbing only takes pen lines, so it can't take an agent along by accident.
      if (r && !r.moved && r.id) setItems(step.items.filter((i) => i.id !== r.id));
      if (temp?.u2 !== undefined && Math.hypot(temp.u2! - temp.u, temp.v2! - temp.v) > 0.012) { const { id: _, who: __, ...rest } = temp; add(rest); }
      setTemp(null);
      if (typeNext.current) { typeNext.current = false; labelBox.current?.focus(); labelBox.current?.select(); }
    },
    right: (on) => {
      const id = on.closest("[data-id]")?.getAttribute("data-id");
      if (!id) return;
      setItems(step.items.filter((i) => i.id !== id));
      if (id === picked) pick(undefined);
    },
    // A second finger means the coach is zooming, so take back whatever the first one just did.
    cancel: () => {
      drag.current = pen.current = rub.current = null; typeNext.current = false; burst.current.tag = "";
      setTemp(null);
      const back = undoTo.current;
      if (back) { setPlans((all) => all.map((p) => (p.id === back.plan.id ? back.plan : p))); setPast(back.past); setFuture(back.future); setTool(back.tool); pick(back.picked); }
    },
  };

  const file = (blob: Blob, ext: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${plan.name.replace(/[^\w-]+/g, "-") || "plan"}${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const exportImage = async () => {
    try {
      flushSync(() => pick(undefined));   // the selection outline isn't part of the plan
      const back = stage.current!.showAll();
      const image = picture(stage.current!.svg, `${plan.name}: ${step.name}`, step.note);   // copies the map before its first await
      back(); pick(picked);
      file(await image, `-${step.name.replace(/\W+/g, "-")}.png`);
      toast("Image saved.");
    } catch { toast("The image couldn't be made. Try again, or export the plan as a file."); }
  };
  const importPlan = async (f?: File) => {
    if (!f) return;
    try {
      const p = JSON.parse(await f.text());
      if (!isPlan(p, meta.maps)) throw 0;
      const next = complete({ ...p, id: uid() });
      setPlans((all) => [next, ...all]); go(next); toast("Plan opened.");
    } catch { toast("That file isn't a plan exported from this board."); }
  };

  const a = meta.agents[agent];
  const placed = new Set(step.items.filter((i) => i.type === "agent" && i.who === who).map((i) => i.agent));
  return (
    <div className="work board" ref={whole}>
      <div className="canvas">
        <MapStage map={meta.maps[plan.map]} edit={edit} cursor={tool === "move" ? undefined : tool === "erase" ? RUBBER : "crosshair"} full={whole} handle={stage} under={ground && <image href={ground.src} width="1000" height="1000" />} toolbar={<>
          <Segments label="Tool" value={tool} onChange={(t) => arm(t as Tool)} items={TOOLS} />
          <Segments label="Drawing for" value={who} onChange={(w) => setWho(w as "us" | "opp")} items={[["us", "Us", "X"], ["opp", "Opponent", "X"]]} />
          <div className="segments" role="group" aria-label="History">
            <button onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">Undo</button>
            <button onClick={redo} disabled={!future.length} title="Redo (Ctrl+Shift+Z)">Redo</button>
          </div>
          <button aria-pressed={areas} onClick={() => setAreas(!areas)} title="Show the ground each ability covers (G)">Areas</button>
          <button aria-pressed={relieved} disabled={!enough(heights)} onClick={() => setRelief(!relieved)} title={enough(heights) ? "Show how high the ground is (H)" : "There isn't enough match data to know the heights of this map"}>Heights</button>
          <button className="keysbtn" onClick={() => help.current!.showModal()} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">?</button>
        </>}>
          {walls && sights.map((i) => <Lit key={i.id} i={i} a={areaOf(i.ability) as Sight} walls={walls} heights={heights} metre={metre} />)}
          {areas && step.items.map((i) => covers(i) && areaOf(i.ability)!.kind !== "sight" && <Covered key={i.id} i={i} a={areaOf(i.ability)!} metre={metre} on={i.id === picked} />)}
          {[...step.items, ...(temp ? [temp] : [])].sort((x, y) => layer(x) - layer(y)).map((i) => <Shape key={i.id} i={i} on={i.id === picked} small={areas && covers(i) && !brief(areaOf(i.ability)!)} />)}
          {areas && item && covers(item) && turns(area) && <Turner i={item} a={area!} metre={metre} />}
        </MapStage>
        <div className="steps">
          {/* On the whole row, because a fast mouse has left the step before the drag starts. */}
          <ol aria-label="Steps"
            onPointerMove={(e) => {
              const g = grip.current;
              if (!g) return;
              if (!sliding && !e.buttons) { grip.current = null; return; }
              if (!sliding && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
              if (!sliding) e.currentTarget.setPointerCapture(e.pointerId);
              const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-step]")?.getAttribute("data-step");
              slide({ from: g.from, to: over ? +over : g.from });
            }}
            onPointerUp={() => { if (sliding) moveStep(sliding.from, sliding.to); grip.current = null; slide(null); }}
            onPointerCancel={() => { grip.current = null; slide(null); }}>
            {plan.steps.map((s, i) => (
              <li key={s.id} data-step={i} className={`${i === at ? "on" : ""} ${sliding?.from === i ? "held" : ""} ${sliding && sliding.to === i && sliding.from !== i ? (sliding.to < sliding.from ? "before" : "after") : ""}`}
                onPointerDown={(e) => { if (!e.button && e.pointerType !== "touch" && !(e.target as Element).closest("input, .x")) grip.current = { from: i, x: e.clientX, y: e.clientY }; }}>
                {renaming === s.id
                  ? <input autoFocus aria-label="Step name" defaultValue={s.name} maxLength={40} onFocus={(e) => e.target.select()} onBlur={(e) => nameStep(s, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.value = s.name; if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }} />
                  : <button aria-pressed={i === at} title={`${i < 9 ? `Press ${i + 1} to open. ` : ""}Double-click to rename, drag to move`} onClick={() => show(i)} onDoubleClick={() => rename(s.id)}>{i + 1}. {s.name}</button>}
                <button className="x" aria-label={`Remove step ${i + 1}, ${s.name}`} title={plan.steps.length < 2 ? "A plan needs at least one step" : "Remove step"} disabled={plan.steps.length < 2} onClick={() => removeStep(i)}><Icon d="M7 7l10 10M17 7L7 17" /></button>
              </li>
            ))}
          </ol>
          <div className="stepacts" role="group" aria-label="Change the open step">
            <button aria-label="Move step earlier" title="Move step earlier (<)" disabled={at === 0} onClick={() => moveStep(at, at - 1)}><Icon d="M19 12H5M11 6l-6 6 6 6" /></button>
            <button aria-label="Move step later" title="Move step later (>)" disabled={at === plan.steps.length - 1} onClick={() => moveStep(at, at + 1)}><Icon d="M5 12h14M13 6l6 6-6 6" /></button>
            <button title="Rename step (R)" onClick={() => rename(step.id)}>Rename</button>
            <button title="Add a step after this one that starts from the same positions (N)" onClick={() => addStep(true)}>Add step</button>
            <button title="Add a step after this one with nothing on it (Shift+N)" onClick={() => addStep(false)}>Add empty step</button>
          </div>
        </div>
      </div>
      <aside className="panel" onKeyDown={(e) => { if (e.key === "Escape") (e.target as HTMLElement).blur(); }}>
        <div className="planpick">
          <label className="field"><span>Plan</span><select value={plan.id} onChange={(e) => go(plans.find((p) => p.id === e.target.value)!)}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({meta.maps[p.map].name}, {SIDES[p.side]?.toLowerCase()})</option>)}</select></label>
          <button onClick={() => { const p = blank(plan.map); setPlans([p, ...plans]); go(p); }}>New plan</button>
        </div>
        {ground && <div className="key relief"><span>Low</span>{[25, 79, 133, 186, 240].map((t) => <i key={t} style={{ background: `rgb(${t} ${t} ${t})` }} />)}<span>High (+{Math.round(ground.top)} m)</span><i className="drop" /><span>Drop</span></div>}
        <h3>Place on the map</h3>
        <div className="agents" role="group" aria-label="Agent">
          {Object.entries(meta.agents).sort(([, x], [, y]) => x.name.localeCompare(y.name)).map(([id, x]) => (
            <button key={id} title={placed.has(id) ? `${x.name} is in this step. Placing it again moves it` : x.name} aria-label={`Place ${x.name}${placed.has(id) ? ", already in this step" : ""}`} aria-pressed={tool === "stamp" && !stamp.ability && id === agent}
              className={`${id === agent ? "now" : ""} ${placed.has(id) ? `placed ${who}` : ""}`} onClick={() => { pickAgent(id); arm("stamp"); }}><img src={x.img} alt="" width="30" height="30" /></button>
          ))}
        </div>
        <div className="palette" role="group" aria-label={`${a.name}'s abilities`}>
          <small>{a.name}</small>
          {Object.entries(a.abilities).map(([id, x]) => x.img && (
            <button key={id} title={x.name} aria-label={`Place ${x.name}`} aria-pressed={tool === "stamp" && stamp.ability === id} onClick={() => { setStamp({ ability: id, img: x.img! }); arm("stamp"); }}><img src={x.img} alt="" width="30" height="30" /></button>
          ))}
        </div>
        {item && <div className="selected">
          <h3>Selected {item.type === "pen" ? "drawing" : item.type}</h3>
          {(item.type === "ability" || item.type === "agent") && <label className="field"><span>Aim direction</span><input type="range" min="-180" max="180" value={item.aim ?? 0} onChange={(e) => change({ aim: +e.target.value }, `aim ${item.id}`)} /></label>}
          {area?.kind === "box" && area.min && <label className="field"><span>Length: {item.len ?? area.to - area.from} m</span><input type="range" min={area.min} max={area.to - area.from} step="0.5" value={item.len ?? area.to - area.from} onChange={(e) => change({ len: +e.target.value }, `length ${item.id}`)} /></label>}
          {item.type === "ability" && (area
            ? <><label className="check"><input type="checkbox" checked={covers(item)} onChange={(e) => { change({ area: e.target.checked }); if (e.target.checked) setAreas(true); }} /> {area.kind === "sight" ? `Show who gets ${area.does}` : "Show the area"} ({sizeOf(area, item.len)})</label>
              {area.kind === "sight" && covers(item) && (spot === null ? <p className="note tight">Move it onto the floor to see what it reaches.</p> : <>
                {enough(heights) && spot?.high !== undefined && <div className="field"><span>Which storey it is on</span><Segments label="Storey" value={item.high ? "high" : "low"} onChange={(v) => change({ high: v === "high" })} items={[["low", "Lower"], ["high", "Upper"]]} /></div>}
                {enough(heights) && <label className="field"><span>Height above the floor: {item.up ?? area.up} m</span><input type="range" min="0.5" max="12" step="0.5" value={item.up ?? area.up} onChange={(e) => change({ up: +e.target.value }, `height ${item.id}`)} /></label>}
                <p className="note tight">{area.does === "revealed" ? "Bright: enemies here are revealed." : area.does === "blinded" ? "Bright: anyone here is hit, even when turned away." : `Bright: anyone here who looks at it is ${area.does}.`} {enough(heights) ? "Dark: in range, but too high or too low to see." : "There isn't enough match data on this map to know its heights, so it counts as flat."}</p>
              </>)}
              {item.who === "opp" && !covers(item) && !area.self && <p className="note tight">For a habit, the icon is where the player stood. Move it to where this lands before you show the area.</p>}</>
            : <p className="note tight">There is no set area to show for this ability.</p>)}
          <label className="field"><span>Label</span><input ref={labelBox} value={item.text ?? ""} maxLength={60} placeholder="Shown next to it" onChange={(e) => change({ text: e.target.value }, `label ${item.id}`)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
          <div className="actions"><button onClick={swapSide}>Make it {item.who === "us" ? "opponent" : "ours"}</button><button onClick={remove}>Remove</button></div>
        </div>}
        <h3>{step.name}</h3>
        <label className="field"><span>Notes for this step</span><textarea rows={6} value={step.note} placeholder={`What does ${opponent} do here, and what is our answer?`} onChange={(e) => write(withStep(plan, { note: e.target.value }), `note ${step.id}`)} /></label>
        <div className="actions"><button className="primary" onClick={exportImage}>Save as image</button></div>
        <More name="Plan settings">
          <label className="field"><span>Plan name</span><input value={plan.name} maxLength={80} onChange={(e) => write({ ...plan, name: e.target.value }, "plan name")} /></label>
          <div className="row">
            <label className="field"><span>Map</span><select value={plan.map} onChange={(e) => { write({ ...plan, map: e.target.value }); onMap(e.target.value); }}>{Object.entries(meta.maps).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></label>
            <label className="field"><span>We play</span><select value={plan.side} onChange={(e) => write({ ...plan, side: e.target.value })}>{Object.entries(SIDES).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          </div>
          <div className="actions">
            <button onClick={() => { const p = { ...structuredClone(plan), id: uid(), name: `${plan.name} copy` }; setPlans([p, ...plans]); go(p); }}>Duplicate plan</button>
            <button onClick={() => { file(new Blob([JSON.stringify(plan, null, 1)], { type: "application/json" }), ".json"); toast("Plan file saved."); }}>Save as file</button>
            <label className="filebtn">Open plan file<input type="file" accept=".json,application/json" onChange={(e) => { importPlan(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <button onClick={() => { if (confirm(`Delete "${plan.name}"? This can't be undone.`)) { const rest = plans.filter((p) => p !== plan); const next = rest.length ? rest : [blank(map)]; setPlans(next); go(next.find((p) => p.map === map) ?? next[0]); } }}>Delete plan</button>
          </div>
          <p className="note">Plans are kept in this browser only. Save a file to share one or back it up.</p>
        </More>
      </aside>
      <dialog className="keys" ref={help} aria-label="Keyboard shortcuts" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div>
          <header><h2>Keyboard shortcuts</h2><button onClick={() => help.current!.close()}>Close</button></header>
          {KEYS.map(([name, rows]) => <section key={name}><h3>{name}</h3><dl>{rows.map(([keys, what]) => <div key={what}><dt>{keys.split(" ").map((k) => (k === "or" || k === "to" ? ` ${k} ` : <kbd key={k}>{k}</kbd>))}</dt><dd>{what}</dd></div>)}</dl></section>)}
          <p className="note">On a Mac, use Cmd instead of Ctrl. While you type, press Esc to get back to the shortcuts.</p>
        </div>
      </dialog>
    </div>
  );
}

/** Each tool with the key that picks it. */
const TOOLS: [Tool, string, string][] = [["move", "Select", "V"], ["stamp", "Place icon", "P"], ["arrow", "Arrow", "A"], ["line", "Line", "L"], ["zone", "Zone", "Z"], ["text", "Text", "T"], ["pen", "Pen", "D"], ["erase", "Eraser", "E"]];
const KEYS: [string, [string, string][]][] = [
  ["Tools", [...TOOLS.map(([, name, k]): [string, string] => [k, name === "Eraser" ? "Eraser: drag over pen lines, or click any item" : name]), ["X", "Switch between us and opponent"], ["G", "Show or hide ability areas and flashes"], ["H", "Show or hide how high the ground is"], ["Esc", "Back to Select"]]],
  ["Steps", [["1 to 9", "Open a step"], [", or .", "Previous or next step"], ["N", "Add step"], ["Shift+N", "Add empty step"], ["R", "Rename step"], ["< or >", "Move step earlier or later"], ["Shift+Delete", "Remove step"]]],
  ["Selected item", [["Arrows", "Move it a little"], ["Shift+Arrows", "Move it further"], ["Enter", "Edit its label"], ["Ctrl+C", "Copy"], ["Ctrl+V", "Paste, also in another step"], ["Delete", "Remove"], ["Right-click", "Remove any item"]]],
  ["Plan", [["Ctrl+Z", "Undo"], ["Ctrl+Shift+Z", "Redo"], ["?", "Show this list"]]],
];

/** The same item a bit further along, stopping at the edge of the map. */
type Spot = Pick<Item, "u" | "v" | "u2" | "v2" | "pts">;
function shift(i: Spot, du: number, dv: number): Spot {
  const us = i.pts?.map((p) => p[0]) ?? [i.u, i.u2 ?? i.u], vs = i.pts?.map((p) => p[1]) ?? [i.v, i.v2 ?? i.v];
  const fit = (d: number, at: number[]) => Math.max(-Math.min(...at), Math.min(1 - Math.max(...at), d));
  const x = fit(du, us), y = fit(dv, vs);
  return { u: i.u + x, v: i.v + y, ...(i.u2 !== undefined && { u2: i.u2 + x, v2: i.v2! + y }), ...(i.pts && { pts: i.pts.map(([u, v]): Point => [u + x, v + y]) }) };
}

// ---- the ground an ability covers
/** A habit is placed where the player stood, so by default it only shows what starts there. */
const covers = (i: Item) => { const a = i.type === "ability" ? areaOf(i.ability) : undefined; return !!a && (i.area ?? (!isHabit(i.ability!) || !!a.self)); };
const reach = (i: Item, a: Area) => (a.kind === "box" ? a.from + (i.len ?? a.to - a.from) : a.r ?? 0);
/** Drawn in map units, so it grows with the map. It lets clicks through to what lies under it. */
function Covered({ i, a, metre, on }: { i: Item; a: Area; metre: number; on: boolean }) {
  const { zoom, px } = useLens();
  const k = px * zoom ** -0.8, s = metre * 1000, c = COLOR[i.who], end = reach(i, a) * s;
  const look = { fill: c, fillOpacity: 0.2, stroke: on ? "#fff" : c, strokeWidth: 2 * k, strokeLinejoin: "round" as const };
  const half = a.kind === "cone" ? (a.angle * Math.PI) / 360 : 0;
  return (
    <g className="covered" pointerEvents="none" transform={`translate(${i.u * 1000} ${i.v * 1000}) rotate(${i.aim ?? 0})`}>
      {a.kind === "circle" && <><circle r={end} {...look} />{a.inner && <circle r={a.inner * s} {...look} strokeDasharray={`${5 * k} ${4 * k}`} />}</>}
      {a.kind === "cone" && <path d={`M0 0 L${end * Math.cos(half)} ${-end * Math.sin(half)} A${end} ${end} 0 0 1 ${end * Math.cos(half)} ${end * Math.sin(half)} Z`} {...look} />}
      {a.kind === "box" && <rect x={a.from * s} y={(-a.wide * s) / 2} width={end - a.from * s} height={a.wide * s} {...look} />}
      {a.kind === "cross" && <path d={`M${-end} 0 H${end} M0 ${-end} V${end}`} {...look} strokeWidth={4 * k} />}
    </g>
  );
}
type Sight = Extract<Area, { kind: "sight" }>;
/** Who a recon or a flash would catch from where it is. */
function Lit({ i, a, walls, heights, metre }: { i: Item; a: Sight; walls: Walls; heights?: Heights; metre: number }) {
  const { zoom, px } = useLens();
  const src = useMemo(() => {
    const spot = floorAt(walls, heights, i.u, i.v);
    if (!spot) return;
    const z = (i.high && spot.high !== undefined ? spot.high : spot.low) + (i.up ?? a.up);
    return scan(walls, heights, spot, z, a.r ?? 400, metre, brief(a) ? [255, 246, 194] : i.who === "us" ? [60, 192, 255] : [255, 72, 83]);
  }, [i.u, i.v, i.up, i.high, i.who, a, walls, heights, metre]);
  const k = px * zoom ** -0.8;
  return <g pointerEvents="none">{src && <image className="lit" href={src} width="1000" height="1000" />}{a.r && <circle cx={i.u * 1000} cy={i.v * 1000} r={a.r * metre * 1000} fill="none" stroke={COLOR[i.who]} strokeWidth={1.5 * k} strokeDasharray={`${7 * k} ${6 * k}`} />}</g>;
}
/** The dot that turns the selected ability, and sets the length if it has one. */
function Turner({ i, a, metre }: { i: Item; a: Area; metre: number }) {
  const { zoom, px } = useLens();
  const k = px * zoom ** -0.8, exact = a.kind === "box" && a.min;
  const far = Math.max(reach(i, a) > 100 ? 15 * metre * 1000 : reach(i, a) * metre * 1000, exact ? 0 : 38 * k), t = ((i.aim ?? 0) * Math.PI) / 180;
  return <g data-id={i.id}><circle className="end" data-end="aim" cx={i.u * 1000 + far * Math.cos(t)} cy={i.v * 1000 + far * Math.sin(t)} r={8 * k} fill="#fff" stroke={COLOR[i.who]} strokeWidth={3 * k}><title>Drag to turn</title></circle></g>;
}

// ---- pen and eraser
/** How far the eraser reaches, in screen pixels. The pointer is a circle of the same size. */
const ERASER = 12;
const RUBBER = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><circle cx="14" cy="14" r="${ERASER}" fill="#fff3" stroke="#000" stroke-width="3"/><circle cx="14" cy="14" r="${ERASER}" fill="none" stroke="#fff" stroke-width="1.5"/></svg>`)}") 14 14, crosshair`;
/** Zones lie at the bottom and drawings on top of them, so icons can always be reached. */
const layer = (i: Item) => (i.type === "zone" ? 0 : i.type === "pen" ? 1 : 2);

/** How far `p` is from the straight line between `a` and `b`. */
function away([u, v]: Point, a: Point, b: Point) {
  const x = b[0] - a[0], y = b[1] - a[1], len = x * x + y * y;
  const t = len ? Math.max(0, Math.min(1, ((u - a[0]) * x + (v - a[1]) * y) / len)) : 0;
  return Math.hypot(u - a[0] - t * x, v - a[1] - t * y);
}
/** The same line with fewer points, never more than `off` away from what was drawn. */
function thin(pts: Point[], off: number): Point[] {
  const keep = new Set([0, pts.length - 1]), todo: Point[] = [[0, pts.length - 1]];
  for (let part = todo.pop(); part; part = todo.pop()) {
    const [from, to] = part;
    let far = off, at = 0;
    for (let i = from + 1; i < to; i++) { const d = away(pts[i], pts[from], pts[to]); if (d > far) { far = d; at = i; } }
    if (at) { keep.add(at); todo.push([from, at], [at, to]); }
  }
  return pts.filter((_, i) => keep.has(i));
}
/** What is left of a pen line after the eraser went from `a` to `b`: the line itself if it wasn't touched, or its pieces. */
function rubOut(i: Item, a: Point, b: Point, reach: number, unit: number): Item[] {
  const pts = i.pts ?? [], dense = pts.slice(0, 1);
  // Points are far apart on a straight part, so fill those in to cut in the right place.
  for (const [u, v] of pts.slice(1)) {
    const [pu, pv] = dense.at(-1)!, n = Math.max(1, Math.ceil(Math.hypot(u - pu, v - pv) / (reach / 4)));
    for (let k = 1; k <= n; k++) dense.push([pu + ((u - pu) * k) / n, pv + ((v - pv) * k) / n]);
  }
  const pieces: Point[][] = [[]];
  let hit = false;
  for (const p of dense) if (away(p, a, b) > reach) pieces.at(-1)!.push(p); else { hit = true; if (pieces.at(-1)!.length) pieces.push([]); }
  if (!hit) return [i];
  // A label stays with the first piece.
  return pieces.filter((p) => p.length > 1).map((p, n) => ({ ...i, id: n ? uid() : i.id, text: n ? undefined : i.text, u: p[0][0], v: p[0][1], pts: thin(p, unit / 2) }));
}
/** Curves through the middle of each pair of points, so a drawing doesn't look angular. */
function curve(pts: Point[]) {
  const at = ([u, v]: Point) => `${(u * 1000).toFixed(2)} ${(v * 1000).toFixed(2)}`;
  const mid = pts.slice(1, -1).map((p, n) => `Q${at(p)} ${at(n === pts.length - 3 ? pts[n + 2] : [(p[0] + pts[n + 2][0]) / 2, (p[1] + pts[n + 2][1]) / 2])}`);
  return `M${at(pts[0])}${mid.length ? mid.join("") : `L${at(pts.at(-1)!)}`}`;
}

const Icon = ({ d }: { d: string }): ReactNode => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

const COLOR = { us: "#3cc0ff", opp: "#ff4853" };   // --us and --opp, written out because the saved image has no stylesheet
/** `small` makes room for the area around it, because a smoke is hardly bigger than its icon. */
function Shape({ i, on, small }: { i: Item; on: boolean; small?: boolean }) {
  const { zoom, rot, px } = useLens();
  // Lines keep the same thickness on screen at any zoom. Arrows and zones still cover the same ground.
  const k = px * zoom ** -0.8;
  const c = COLOR[i.who], x = i.u * 1000, y = i.v * 1000, x2 = (i.u2 ?? 0) * 1000, y2 = (i.v2 ?? 0) * 1000;
  const label = (u: number, v: number, dy: number) => i.text && <At u={u} v={v}><text className="ink" dy={dy}>{i.text}</text></At>;
  if (i.type === "pen") {
    if (!i.pts?.length) return null;
    const d = curve(i.pts);
    return <g data-id={i.id} fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={d} stroke="transparent" strokeWidth={18 * k} /><path d={d} stroke={on ? "#fff" : c} strokeWidth={4 * k} />{label(i.u, i.v, 24)}</g>;
  }
  // Pull an end of the selected arrow, line or zone to change its shape.
  const ends = on && [[x, y], [x2, y2]].map(([cx, cy], n) => <circle key={n} className="end" data-end={n + 1} cx={cx} cy={cy} r={8 * k} fill="#fff" stroke={c} strokeWidth={3 * k} />);
  if (i.type === "zone") return <g data-id={i.id}><rect x={Math.min(x, x2)} y={Math.min(y, y2)} width={Math.abs(x2 - x)} height={Math.abs(y2 - y)} rx="10" fill={c} fillOpacity="0.22" stroke={on ? "#fff" : c} strokeWidth={2.5 * k} />{label((i.u + i.u2!) / 2, (i.v + i.v2!) / 2, 5)}{ends}</g>;
  if (i.type === "arrow" || i.type === "line") {
    const t = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI, ink = on ? "#fff" : c;
    return <g data-id={i.id}><line x1={x} y1={y} x2={x2} y2={y2} stroke="transparent" strokeWidth={20 * k} /><line x1={x} y1={y} x2={x2} y2={y2} stroke={ink} strokeWidth={4 * k} strokeLinecap="round" />{i.type === "arrow" && <path d="M6 0 L-14 -10 L-14 10 Z" fill={ink} transform={`translate(${x2} ${y2}) rotate(${t}) scale(${k})`} />}{label(i.u, i.v, 24)}{ends}</g>;
  }
  if (i.type === "text") return <At data-id={i.id} u={i.u} v={i.v}><text className="ink big" style={{ fill: c }}>{i.text || "Note"}</text>{on && <rect x="-40" y="-20" width="80" height="28" rx="5" fill="none" stroke="#fff" strokeDasharray="5 4" />}</At>;
  return (
    <At data-id={i.id} u={i.u} v={i.v}>
      {small && <circle r="17" fill="transparent" />}
      <g transform={small ? "scale(.6)" : undefined}>
        {i.aim !== undefined && <path d="M19 -7 L33 0 L19 7 Z" fill={c} transform={`rotate(${i.aim + rot})`} />}
        <circle r="17" fill="#10171e" stroke={c} strokeWidth="3" />
        {i.img ? <image href={i.img} x="-12" y="-12" width="24" height="24" /> : <path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke={c} strokeWidth="4" strokeLinecap="round" />}
        {on && <circle r="23" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="6 5" />}
      </g>
      {i.text && <text className="ink" dy="34">{i.text}</text>}
    </At>
  );
}

/** Draw the whole map, turned the way it is on screen, plus the step's notes to a PNG. Images are inlined because a serialized SVG can't load files. */
async function picture(svg: SVGSVGElement, title: string, note: string): Promise<Blob> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  await Promise.all([...copy.querySelectorAll("image")].map(async (el) => {
    const blob = await (await fetch(el.getAttribute("href")!)).blob();
    const data = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
    el.setAttribute("href", data);
  }));
  copy.removeAttribute("class"); copy.removeAttribute("style");
  copy.querySelectorAll(".callout text").forEach((t) => t.setAttribute("style", "fill:#fff;font:12px sans-serif;text-anchor:middle;stroke:#0b1015;stroke-width:3;paint-order:stroke"));
  copy.querySelectorAll<SVGTextElement>(".ink").forEach((t) => { t.setAttribute("style", `fill:${t.style.fill || "#fff"};font:600 ${t.classList.contains("big") ? 20 : 14}px sans-serif;text-anchor:middle;stroke:#0b1015;stroke-width:4;paint-order:stroke`); });
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", "1200"); copy.setAttribute("height", "1200");
  copy.style.fontFamily = "sans-serif";
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" }));
  await img.decode();
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  g.font = "26px sans-serif";
  const lines = note.split("\n").flatMap((p) => { const out = [""]; for (const w of p.split(" ")) { const t = `${out.at(-1)} ${w}`.trim(); if (g.measureText(t).width > 1120) out.push(w); else out[out.length - 1] = t; } return out; }).slice(0, 14);
  canvas.width = 1200; canvas.height = 1290 + lines.length * 36 + (note ? 30 : 0);
  g.fillStyle = getComputedStyle(document.documentElement).backgroundColor; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#fff"; g.font = "600 38px sans-serif"; g.fillText(title, 40, 58);
  g.drawImage(img, 0, 80, 1200, 1200);
  g.font = "26px sans-serif"; g.fillStyle = "#d5dee6";
  if (note) lines.forEach((l, i) => g.fillText(l, 40, 1316 + i * 36));
  URL.revokeObjectURL(img.src);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no()), "image/png"));
}
