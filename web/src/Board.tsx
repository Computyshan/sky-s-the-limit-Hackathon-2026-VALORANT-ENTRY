import { useEffect, useRef, useState } from "react";
import type { Meta } from "./api";
import { MapView, Segments, SIDES } from "./ui";

type Kind = "agent" | "ability" | "mark" | "arrow" | "line" | "zone" | "text";
type Item = { id: string; type: Kind; who: "opp" | "us"; u: number; v: number; u2?: number; v2?: number; agent?: string; ability?: string; img?: string; aim?: number; text?: string };
type Step = { name: string; note: string; items: Item[] };
type Plan = { id: string; name: string; map: string; side: string; updated: number; steps: Step[] };
export type Draft = { key: number; map: string; side: string; team: string; note: string; item: Omit<Item, "id" | "who"> };
type Tool = "move" | "stamp" | "arrow" | "line" | "zone" | "text";

const KEY = "c9-valorant-plans";
const uid = () => Math.random().toString(36).slice(2, 10);
const blank = (map: string, side = "attacker", name = "New plan"): Plan => ({ id: uid(), name, map, side, updated: Date.now(), steps: ["Setup", "Execute", "After plant"].map((n) => ({ name: n, note: "", items: [] })) });
const isPlan = (p: any, maps: object): p is Plan => p && typeof p.name === "string" && p.map in maps && Array.isArray(p.steps) && p.steps.length > 0 && p.steps.every((s: any) => typeof s?.name === "string" && Array.isArray(s.items));

function load(maps: object): Plan[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown[]).filter((p): p is Plan => isPlan(p, maps)); } catch { return []; }
}

export default function Board({ meta, draft, opponent, startMap }: { meta: Meta; draft: Draft | null; opponent: string; startMap: string }) {
  const [plans, setPlans] = useState<Plan[]>(() => { const p = load(meta.maps); return p.length ? p : [blank(startMap)]; });
  const [open, setOpen] = useState(plans[0].id);
  const [at, setAt] = useState(0);
  const [tool, setTool] = useState<Tool>("move");
  const [who, setWho] = useState<"us" | "opp">("us");
  const [agent, setAgent] = useState("jett");
  const [stamp, setStamp] = useState<{ ability?: string; img: string }>({ img: meta.agents.jett.img });
  const [picked, pick] = useState<string>();
  const [message, say] = useState("");
  const [past, setPast] = useState<Plan[]>([]);
  const [temp, setTemp] = useState<Item | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; du: number; dv: number; before: Plan; moved: boolean } | null>(null);
  const plan = plans.find((p) => p.id === open) ?? plans[0];
  const step = plan.steps[Math.min(at, plan.steps.length - 1)];
  const item = step.items.find((i) => i.id === picked);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(plans)); } catch { say("This browser is out of space, so changes aren't being saved. Export the plan to a file."); } }, [plans]);

  const write = (next: Plan, remember: Plan | null = plan) => {
    if (remember) setPast((p) => [...p.slice(-49), remember]);
    setPlans((all) => all.map((p) => (p.id === next.id ? { ...next, updated: Date.now() } : p)));
  };
  const withStep = (p: Plan, change: Partial<Step>, i = at): Plan => ({ ...p, steps: p.steps.map((s, j) => (j === i ? { ...s, ...change } : s)) });
  const setItems = (items: Item[], remember?: Plan | null) => write(withStep(plan, { items }), remember);
  const add = (i: Omit<Item, "id" | "who">) => { const made = { ...i, id: uid(), who }; setItems([...step.items, made]); pick(made.id); };
  const change = (p: Partial<Item>) => setItems(step.items.map((i) => (i.id === picked ? { ...i, ...p } : i)));
  const remove = () => { setItems(step.items.filter((i) => i.id !== picked)); pick(undefined); };
  const undo = () => { const last = past.at(-1); if (!last) return; setPast(past.slice(0, -1)); setPlans((all) => all.map((p) => (p.id === last.id ? last : p))); setOpen(last.id); };
  const go = (p: Plan) => { setOpen(p.id); setAt(0); pick(undefined); };

  // A tendency sent from another screen lands in the open plan if it is on the same map, or starts a new one.
  const taken = useRef<number>(undefined);
  useEffect(() => {
    if (!draft || taken.current === draft.key) return;
    taken.current = draft.key;
    const answer = draft.side === "defender" ? "attacker" : "defender";
    const same = plan.map === draft.map && plan.side === answer;
    const base = same ? plan : blank(draft.map, answer, `${meta.maps[draft.map].name} vs ${draft.team}`);
    const made: Item = { ...draft.item, id: uid(), who: "opp" };
    const first = base.steps[0];
    const next = withStep(base, { items: [...first.items, made], note: [first.note, draft.note].filter(Boolean).join("\n") }, 0);
    if (same) write(next); else setPlans((all) => [next, ...all.filter((p) => p.steps.some((s) => s.items.length || s.note))]);
    setOpen(next.id); setAt(0); pick(made.id); setTool("move");
    say(same ? "Added to this plan." : "Started a new plan for this map.");
  }, [draft]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!svg.current?.checkVisibility() || (e.target as HTMLElement).closest("input, textarea, select")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && picked) { e.preventDefault(); remove(); }
      if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); }
      if (e.key === "Escape") { pick(undefined); setTool("move"); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const point = (e: React.PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    const c = (n: number) => Math.max(0, Math.min(1, n / 1000));
    return [c(p.x), c(p.y)] as const;
  };
  const down = (e: React.PointerEvent) => {
    if (e.button) return;
    const [u, v] = point(e);
    if (tool === "move") {
      const id = (e.target as Element).closest("[data-id]")?.getAttribute("data-id") ?? undefined;
      pick(id);
      const hit = step.items.find((i) => i.id === id);
      if (hit) { drag.current = { id: hit.id, du: u - hit.u, dv: v - hit.v, before: plan, moved: false }; svg.current!.setPointerCapture(e.pointerId); }
    } else if (tool === "stamp") add({ type: stamp.ability ? "ability" : "agent", agent, ability: stamp.ability, img: stamp.img, u, v });
    else if (tool === "text") { add({ type: "text", text: "Note", u, v }); setTool("move"); }
    else { setTemp({ id: "temp", type: tool, who, u, v, u2: u, v2: v }); svg.current!.setPointerCapture(e.pointerId); }
  };
  const move = (e: React.PointerEvent) => {
    const [u, v] = point(e);
    if (temp) setTemp({ ...temp, u2: u, v2: v });
    const d = drag.current;
    if (!d) return;
    setItems(step.items.map((i) => {
      if (i.id !== d.id) return i;
      const nu = u - d.du, nv = v - d.dv;
      return { ...i, u: nu, v: nv, ...(i.u2 !== undefined && { u2: i.u2 + nu - i.u, v2: i.v2! + nv - i.v }) };
    }), d.moved ? null : d.before);
    d.moved = true;
  };
  const up = () => {
    drag.current = null;
    if (temp && Math.hypot(temp.u2! - temp.u, temp.v2! - temp.v) > 0.012) { const { id: _, who: __, ...rest } = temp; add(rest); }
    setTemp(null);
  };

  const file = (blob: Blob, ext: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${plan.name.replace(/[^\w-]+/g, "-") || "plan"}${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const exportImage = async () => {
    try { file(await picture(svg.current!, `${plan.name}: ${step.name}`, step.note), `-${step.name.replace(/\W+/g, "-")}.png`); say("Image saved."); } catch { say("The image couldn't be made. Try again, or export the plan as a file."); }
  };
  const importPlan = async (f?: File) => {
    if (!f) return;
    try {
      const p = JSON.parse(await f.text());
      if (!isPlan(p, meta.maps)) throw 0;
      const next = { ...p, id: uid() };
      setPlans((all) => [next, ...all]); go(next); say("Plan opened.");
    } catch { say("That file isn't a plan exported from this board."); }
  };

  const tools: [Tool, string][] = [["move", "Select"], ["stamp", "Place icon"], ["arrow", "Arrow"], ["line", "Line"], ["zone", "Zone"], ["text", "Text"]];
  const a = meta.agents[agent];
  return (
    <div className="board">
      <aside>
        <h2>Plans</h2>
        <ul className="list plans">{plans.map((p) => <li key={p.id}><button aria-pressed={p === plan} onClick={() => go(p)}><span><b>{p.name}</b><small>{meta.maps[p.map].name}, {SIDES[p.side]?.toLowerCase()}</small></span></button></li>)}</ul>
        <div className="actions">
          <button onClick={() => { const p = blank(plan.map); setPlans([p, ...plans]); go(p); }}>New</button>
          <button onClick={() => { const p = { ...structuredClone(plan), id: uid(), name: `${plan.name} copy` }; setPlans([p, ...plans]); go(p); }}>Duplicate</button>
          <button onClick={() => { if (confirm(`Delete "${plan.name}"? This can't be undone.`)) { const rest = plans.filter((p) => p !== plan); const next = rest.length ? rest : [blank(startMap)]; setPlans(next); go(next[0]); setPast([]); } }}>Delete</button>
        </div>
        <label className="filebtn">Open plan file<input type="file" accept=".json,application/json" onChange={(e) => { importPlan(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <p className="note">Plans are kept in this browser only. Export a file to share or back up.</p>
      </aside>
      <section>
        <div className="toolbar">
          <Segments label="Tool" value={tool} onChange={(t) => setTool(t as Tool)} items={tools} />
          <Segments label="Color" value={who} onChange={(w) => setWho(w as "us" | "opp")} items={[["us", "Us"], ["opp", "Opponent"]]} />
          <button onClick={undo} disabled={!past.length}>Undo</button>
        </div>
        <MapView map={meta.maps[plan.map]} ref={svg} className={`map edit ${tool}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {[...step.items, ...(temp ? [temp] : [])].sort((x, y) => Number(y.type === "zone") - Number(x.type === "zone")).map((i) => <Shape key={i.id} i={i} on={i.id === picked} />)}
        </MapView>
        <div className="steps" role="group" aria-label="Steps">
          {plan.steps.map((s, i) => <button key={i} aria-pressed={i === at} onClick={() => { setAt(i); pick(undefined); }}>{i + 1}. {s.name} <small>{s.items.length || ""}</small></button>)}
          <button onClick={() => { write({ ...plan, steps: [...plan.steps, { name: `Step ${plan.steps.length + 1}`, note: "", items: step.items.map((i) => ({ ...i, id: uid() })) }] }); setAt(plan.steps.length); pick(undefined); }}>Copy to new step</button>
        </div>
      </section>
      <aside>
        <label className="field"><span>Plan name</span><input value={plan.name} maxLength={80} onChange={(e) => write({ ...plan, name: e.target.value }, null)} /></label>
        <div className="row">
          <label className="field"><span>Map</span><select value={plan.map} onChange={(e) => write({ ...plan, map: e.target.value })}>{Object.entries(meta.maps).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></label>
          <label className="field"><span>We play</span><select value={plan.side} onChange={(e) => write({ ...plan, side: e.target.value })}>{Object.entries(SIDES).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        </div>
        <h3>Icons</h3>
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
        <label className="field"><span>Step name</span><input value={step.name} maxLength={40} onChange={(e) => write(withStep(plan, { name: e.target.value }), null)} /></label>
        <label className="field"><span>Notes for this step</span><textarea rows={7} value={step.note} placeholder={`What does ${opponent} do here, and what is our answer?`} onChange={(e) => write(withStep(plan, { note: e.target.value }), null)} /></label>
        <div className="actions"><button className="primary" onClick={exportImage}>Export image</button><button onClick={() => { file(new Blob([JSON.stringify(plan, null, 1)], { type: "application/json" }), ".json"); say("Plan file saved."); }}>Export file</button></div>
        <p className="note" role="status">{message}</p>
      </aside>
    </div>
  );
}

const COLOR = { us: "#4cc3f7", opp: "#ff6b66" };
function Shape({ i, on }: { i: Item; on: boolean }) {
  const c = COLOR[i.who], x = i.u * 1000, y = i.v * 1000, x2 = (i.u2 ?? 0) * 1000, y2 = (i.v2 ?? 0) * 1000;
  const label = i.type !== "text" && i.text && <text x={i.type === "zone" ? (x + x2) / 2 : x} y={i.type === "zone" ? Math.min(y, y2) - 10 : y + 44} fill="#fff" fontSize="22" textAnchor="middle" stroke="#0b1015" strokeWidth="5" paintOrder="stroke">{i.text}</text>;
  const glow = on ? { stroke: "#fff", strokeWidth: 3, strokeDasharray: "8 6", fill: "none" } : null;
  if (i.type === "zone") return <g data-id={i.id}><rect x={Math.min(x, x2)} y={Math.min(y, y2)} width={Math.abs(x2 - x)} height={Math.abs(y2 - y)} rx="10" fill={c} fillOpacity="0.22" stroke={on ? "#fff" : c} strokeWidth="3" />{label}</g>;
  if (i.type === "arrow" || i.type === "line") {
    const t = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI;
    return <g data-id={i.id}><line x1={x} y1={y} x2={x2} y2={y2} stroke="transparent" strokeWidth="26" /><line x1={x} y1={y} x2={x2} y2={y2} stroke={on ? "#fff" : c} strokeWidth="6" strokeLinecap="round" />{i.type === "arrow" && <path d="M8 0 L-20 -14 L-20 14 Z" fill={on ? "#fff" : c} transform={`translate(${x2} ${y2}) rotate(${t})`} />}{label}</g>;
  }
  if (i.type === "text") return <text data-id={i.id} x={x} y={y} fill={c} fontSize="28" fontWeight="600" textAnchor="middle" stroke={on ? "#fff" : "#0b1015"} strokeWidth={on ? 2 : 6} paintOrder="stroke">{i.text || "Note"}</text>;
  return (
    <g data-id={i.id}><g transform={`translate(${x} ${y})`}>
      {i.aim !== undefined && <path d="M24 -9 L44 0 L24 9 Z" fill={c} transform={`rotate(${i.aim})`} />}
      <circle r="22" fill="#10171e" stroke={c} strokeWidth="4" />
      {i.img ? <image href={i.img} x="-15" y="-15" width="30" height="30" /> : <path d="M-8 -8 L8 8 M8 -8 L-8 8" stroke={c} strokeWidth="5" strokeLinecap="round" />}
      {glow && <circle r="30" {...glow} />}
    </g>{label}</g>
  );
}

/** Draw the current step and its notes to a PNG. Images are inlined because a serialized SVG can't load files. */
async function picture(source: SVGSVGElement, title: string, note: string): Promise<Blob> {
  const copy = source.cloneNode(true) as SVGSVGElement;
  await Promise.all([...copy.querySelectorAll("image")].map(async (el) => {
    const blob = await (await fetch(el.getAttribute("href")!)).blob();
    const data = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
    el.setAttribute("href", data);
  }));
  copy.querySelectorAll(".callout").forEach((t) => t.setAttribute("style", "fill:#aebbc7;font:15px sans-serif;text-anchor:middle"));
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
  g.fillStyle = "#0e141a"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#fff"; g.font = "600 38px sans-serif"; g.fillText(title, 40, 58);
  g.drawImage(img, 0, 80, 1200, 1200);
  g.font = "26px sans-serif"; g.fillStyle = "#d5dee6";
  if (note) lines.forEach((l, i) => g.fillText(l, 40, 1316 + i * 36));
  URL.revokeObjectURL(img.src);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no()), "image/png"));
}
