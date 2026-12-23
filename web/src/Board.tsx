import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Meta } from "./api";
import MapStage, { At, type Edit, type StageHandle, useLens } from "./MapStage";
import { More, Segments, SIDES, toast } from "./ui";

type Kind = "agent" | "ability" | "mark" | "arrow" | "line" | "zone" | "text";
type Item = { id: string; type: Kind; who: "opp" | "us"; u: number; v: number; u2?: number; v2?: number; agent?: string; ability?: string; img?: string; aim?: number; text?: string };
type Step = { name: string; note: string; items: Item[] };
/** `vs` is the team it was started for, so habits of another team don't end up in it. */
type Plan = { id: string; name: string; map: string; side: string; vs?: string; updated: number; steps: Step[] };
export type Draft = { key: number; map: string; side: string; team: string; note: string; item: Omit<Item, "id" | "who"> };
type Tool = "move" | "stamp" | "arrow" | "line" | "zone" | "text";

const KEY = "c9-valorant-plans";
const NEW = "New plan";
const uid = () => Math.random().toString(36).slice(2, 10);
const blank = (map: string, side = "attacker", name = NEW): Plan => ({ id: uid(), name, map, side, updated: Date.now(), steps: ["Setup", "Execute", "After plant"].map((n) => ({ name: n, note: "", items: [] })) });
const isPlan = (p: any, maps: object): p is Plan => p && typeof p.name === "string" && p.map in maps && Array.isArray(p.steps) && p.steps.length > 0 && p.steps.every((s: any) => typeof s?.name === "string" && Array.isArray(s.items));

function load(maps: object): Plan[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown[]).filter((p): p is Plan => isPlan(p, maps)); } catch { return []; }
}

/** Worth keeping: it has something in it, or the coach gave it a name. */
const used = (p: Plan) => p.name !== NEW || p.steps.some((s) => s.items.length || s.note);

/** Always shows a plan for `map`, the one in the page header. Opening a plan for another map changes the header with it. */
export default function Board({ meta, draft, opponent, map, onMap, onOpen }: { meta: Meta; draft: Draft | null; opponent: string; map: string; onMap: (map: string) => void; onOpen: (map: string) => void }) {
  const [plans, setPlans] = useState<Plan[]>(() => { const p = load(meta.maps); return p.some((x) => x.map === map) ? p : [blank(map), ...p.filter(used)]; });
  const [open, setOpen] = useState(() => plans.find((p) => p.map === map)!.id);
  const [at, setAt] = useState(0);
  const [tool, setTool] = useState<Tool>("move");
  const [who, setWho] = useState<"us" | "opp">("us");
  const [agent, setAgent] = useState("jett");
  const [stamp, setStamp] = useState<{ ability?: string; img: string }>({ img: meta.agents.jett.img });
  const [picked, pick] = useState<string>();
  const [past, setPast] = useState<Plan[]>([]);
  const [temp, setTemp] = useState<Item | null>(null);
  const stage = useRef<StageHandle>(null);
  const whole = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; du: number; dv: number; before: Plan; moved: boolean } | null>(null);
  const undoTo = useRef<{ plan: Plan; past: Plan[] } | null>(null);
  const plan = plans.find((p) => p.id === open) ?? plans[0];
  const step = plan.steps[Math.min(at, plan.steps.length - 1)];
  const item = step.items.find((i) => i.id === picked);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(plans)); } catch { toast("This browser is out of space, so changes aren't being saved. Export the plan to a file."); } }, [plans]);

  const write = (next: Plan, remember: Plan | null = plan) => {
    if (remember) setPast((p) => [...p.slice(-49), remember]);
    setPlans((all) => all.map((p) => (p.id === next.id ? { ...next, updated: Date.now() } : p)));
  };
  const withStep = (p: Plan, change: Partial<Step>, i = at): Plan => ({ ...p, steps: p.steps.map((s, j) => (j === i ? { ...s, ...change } : s)) });
  const setItems = (items: Item[], remember?: Plan | null) => write(withStep(plan, { items }), remember);
  const add = (i: Omit<Item, "id" | "who">) => { const made = { ...i, id: uid(), who }; setItems([...step.items, made]); pick(made.id); };
  const change = (p: Partial<Item>) => setItems(step.items.map((i) => (i.id === picked ? { ...i, ...p } : i)));
  const remove = () => { setItems(step.items.filter((i) => i.id !== picked)); pick(undefined); };
  const undo = () => { const last = past.at(-1); if (!last) return; setPast(past.slice(0, -1)); setPlans((all) => all.map((p) => (p.id === last.id ? last : p))); if (last.map !== map) onMap(last.map); };
  const go = (p: Plan) => { setOpen(p.id); setAt(0); pick(undefined); setPast([]); if (p.map !== map) onMap(p.map); };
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
    const made: Item = { ...draft.item, id: uid(), who: "opp" };
    const first = base.steps[0];
    const next = withStep(base, { items: [...first.items, made], note: [first.note, draft.note].filter(Boolean).join("\n") }, 0);
    if (found) { if (found !== plan) setPast([]); write(next, found); } else { setPlans((all) => [next, ...all.filter(used)]); setPast([]); }
    setOpen(next.id); setAt(0); pick(made.id); setTool("move");
    toast(found ? `Added to “${next.name}”.` : `Started a plan: “${next.name}”.`, ["Open plan board", () => onOpen(next.map)]);
  }, [draft]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!whole.current?.checkVisibility() || (e.target as HTMLElement).closest("input, textarea, select")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && picked) { e.preventDefault(); remove(); }
      if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); }
      if (e.key === "Escape") { pick(undefined); setTool("move"); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  // Returning false hands the drag to the map, which moves it.
  const edit: Edit = {
    down: (u, v, e) => {
      undoTo.current = { plan, past };
      if (tool === "move") {
        const id = (e.target as Element).closest("[data-id]")?.getAttribute("data-id") ?? undefined;
        pick(id);
        const hit = step.items.find((i) => i.id === id);
        if (hit) drag.current = { id: hit.id, du: u - hit.u, dv: v - hit.v, before: plan, moved: false };
        return !!hit;
      }
      if (tool === "stamp") add({ type: stamp.ability ? "ability" : "agent", agent, ability: stamp.ability, img: stamp.img, u, v });
      else if (tool === "text") { add({ type: "text", text: "Note", u, v }); setTool("move"); }
      else setTemp({ id: "temp", type: tool, who, u, v, u2: u, v2: v });
      return true;
    },
    move: (u, v) => {
      if (temp) setTemp({ ...temp, u2: u, v2: v });
      const d = drag.current;
      if (!d) return;
      setItems(step.items.map((i) => {
        if (i.id !== d.id) return i;
        const nu = u - d.du, nv = v - d.dv;
        return { ...i, u: nu, v: nv, ...(i.u2 !== undefined && { u2: i.u2 + nu - i.u, v2: i.v2! + nv - i.v }) };
      }), d.moved ? null : d.before);
      d.moved = true;
    },
    up: () => {
      drag.current = null;
      if (temp && Math.hypot(temp.u2! - temp.u, temp.v2! - temp.v) > 0.012) { const { id: _, who: __, ...rest } = temp; add(rest); }
      setTemp(null);
    },
    // A second finger means the coach is zooming, so take back whatever the first one just did.
    cancel: () => {
      drag.current = null;
      setTemp(null);
      const back = undoTo.current;
      if (back) { setPlans((all) => all.map((p) => (p.id === back.plan.id ? back.plan : p))); setPast(back.past); }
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
      const back = stage.current!.showAll();
      const image = picture(stage.current!.svg, `${plan.name}: ${step.name}`, step.note);   // copies the map before its first await
      back();
      file(await image, `-${step.name.replace(/\W+/g, "-")}.png`);
      toast("Image saved.");
    } catch { toast("The image couldn't be made. Try again, or export the plan as a file."); }
  };
  const importPlan = async (f?: File) => {
    if (!f) return;
    try {
      const p = JSON.parse(await f.text());
      if (!isPlan(p, meta.maps)) throw 0;
      const next = { ...p, id: uid() };
      setPlans((all) => [next, ...all]); go(next); toast("Plan opened.");
    } catch { toast("That file isn't a plan exported from this board."); }
  };

  const tools: [Tool, string][] = [["move", "Select"], ["stamp", "Place icon"], ["arrow", "Arrow"], ["line", "Line"], ["zone", "Zone"], ["text", "Text"]];
  const a = meta.agents[agent];
  return (
    <div className="work board" ref={whole}>
      <div className="canvas">
        <MapStage map={meta.maps[plan.map]} edit={edit} cursor={tool === "move" ? undefined : "crosshair"} full={whole} handle={stage} toolbar={<>
          <Segments label="Tool" value={tool} onChange={(t) => setTool(t as Tool)} items={tools} />
          <Segments label="Drawing for" value={who} onChange={(w) => setWho(w as "us" | "opp")} items={[["us", "Us"], ["opp", "Opponent"]]} />
          <button onClick={undo} disabled={!past.length}>Undo</button>
        </>}>
          {[...step.items, ...(temp ? [temp] : [])].sort((x, y) => Number(y.type === "zone") - Number(x.type === "zone")).map((i) => <Shape key={i.id} i={i} on={i.id === picked} />)}
        </MapStage>
        <div className="steps" role="group" aria-label="Steps">
          {plan.steps.map((s, i) => <button key={i} aria-pressed={i === at} onClick={() => { setAt(i); pick(undefined); }}>{i + 1}. {s.name}</button>)}
          <button onClick={() => { write({ ...plan, steps: [...plan.steps, { name: `Step ${plan.steps.length + 1}`, note: "", items: step.items.map((i) => ({ ...i, id: uid() })) }] }); setAt(plan.steps.length); pick(undefined); }}>Add step</button>
        </div>
      </div>
      <aside className="panel">
        <div className="planpick">
          <label className="field"><span>Plan</span><select value={plan.id} onChange={(e) => go(plans.find((p) => p.id === e.target.value)!)}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({meta.maps[p.map].name}, {SIDES[p.side]?.toLowerCase()})</option>)}</select></label>
          <button onClick={() => { const p = blank(plan.map); setPlans([p, ...plans]); go(p); }}>New plan</button>
        </div>
        <h3>Place on the map</h3>
        <label className="field"><span>Agent</span><select value={agent} onChange={(e) => { setAgent(e.target.value); setStamp({ img: meta.agents[e.target.value].img }); setTool("stamp"); }}>
          {Object.entries(meta.agents).sort(([, x], [, y]) => x.name.localeCompare(y.name)).map(([id, x]) => <option key={id} value={id}>{x.name}</option>)}</select></label>
        <div className="palette">
          {[["", { name: a.name, img: a.img }] as const, ...Object.entries(a.abilities)].map(([id, x]) => x.img && (
            <button key={id} title={x.name} aria-label={`Place ${x.name}`} aria-pressed={tool === "stamp" && (stamp.ability ?? "") === id} onClick={() => { setStamp({ ability: id || undefined, img: x.img! }); setTool("stamp"); }}><img src={x.img} alt="" width="30" height="30" /></button>
          ))}
        </div>
        {item && <div className="selected">
          <h3>Selected {item.type}</h3>
          {(item.type === "ability" || item.type === "agent") && <label className="field"><span>Aim direction</span><input type="range" min="-180" max="180" value={item.aim ?? 0} onChange={(e) => change({ aim: +e.target.value })} /></label>}
          <label className="field"><span>Label</span><input value={item.text ?? ""} maxLength={60} placeholder="Shown next to it" onChange={(e) => change({ text: e.target.value })} /></label>
          <div className="actions"><button onClick={() => change({ who: item.who === "us" ? "opp" : "us" })}>Make it {item.who === "us" ? "opponent" : "ours"}</button><button onClick={remove}>Remove</button></div>
        </div>}
        <h3>{step.name}</h3>
        <label className="field"><span>Notes for this step</span><textarea rows={6} value={step.note} placeholder={`What does ${opponent} do here, and what is our answer?`} onChange={(e) => write(withStep(plan, { note: e.target.value }), null)} /></label>
        <div className="actions"><button className="primary" onClick={exportImage}>Save as image</button></div>
        <More name="Plan settings">
          <label className="field"><span>Plan name</span><input value={plan.name} maxLength={80} onChange={(e) => write({ ...plan, name: e.target.value }, null)} /></label>
          <label className="field"><span>Name of this step</span><input value={step.name} maxLength={40} onChange={(e) => write(withStep(plan, { name: e.target.value }), null)} /></label>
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
    </div>
  );
}

const COLOR = { us: "#3cc0ff", opp: "#ff4853" };   // --us and --opp, written out because the saved image has no stylesheet
function Shape({ i, on }: { i: Item; on: boolean }) {
  const { zoom, rot, px } = useLens();
  // Lines keep the same thickness on screen at any zoom. Arrows and zones still cover the same ground.
  const k = px * zoom ** -0.8;
  const c = COLOR[i.who], x = i.u * 1000, y = i.v * 1000, x2 = (i.u2 ?? 0) * 1000, y2 = (i.v2 ?? 0) * 1000;
  const label = (u: number, v: number, dy: number) => i.text && <At u={u} v={v}><text className="ink" dy={dy}>{i.text}</text></At>;
  if (i.type === "zone") return <g data-id={i.id}><rect x={Math.min(x, x2)} y={Math.min(y, y2)} width={Math.abs(x2 - x)} height={Math.abs(y2 - y)} rx="10" fill={c} fillOpacity="0.22" stroke={on ? "#fff" : c} strokeWidth={2.5 * k} />{label((i.u + i.u2!) / 2, (i.v + i.v2!) / 2, 5)}</g>;
  if (i.type === "arrow" || i.type === "line") {
    const t = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI, ink = on ? "#fff" : c;
    return <g data-id={i.id}><line x1={x} y1={y} x2={x2} y2={y2} stroke="transparent" strokeWidth={20 * k} /><line x1={x} y1={y} x2={x2} y2={y2} stroke={ink} strokeWidth={4 * k} strokeLinecap="round" />{i.type === "arrow" && <path d="M6 0 L-14 -10 L-14 10 Z" fill={ink} transform={`translate(${x2} ${y2}) rotate(${t}) scale(${k})`} />}{label(i.u, i.v, 24)}</g>;
  }
  if (i.type === "text") return <At data-id={i.id} u={i.u} v={i.v}><text className="ink big" style={{ fill: c }}>{i.text || "Note"}</text>{on && <rect x="-40" y="-20" width="80" height="28" rx="5" fill="none" stroke="#fff" strokeDasharray="5 4" />}</At>;
  return (
    <At data-id={i.id} u={i.u} v={i.v}>
      {i.aim !== undefined && <path d="M19 -7 L33 0 L19 7 Z" fill={c} transform={`rotate(${i.aim + rot})`} />}
      <circle r="17" fill="#10171e" stroke={c} strokeWidth="3" />
      {i.img ? <image href={i.img} x="-12" y="-12" width="24" height="24" /> : <path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke={c} strokeWidth="4" strokeLinecap="round" />}
      {on && <circle r="23" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="6 5" />}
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
