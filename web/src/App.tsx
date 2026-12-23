import { useEffect, useMemo, useState } from "react";
import { type Meta, type Options, type Spot, useApi } from "./api";
import Board, { type Draft } from "./Board";
import Insights from "./Insights";
import OperatorView from "./Operator";
import ReportView from "./Report";
import { Segments, Select, SIDES } from "./ui";
import UtilityView from "./Utility";

export type Scope = { team: string; us: string; map: string; side: string; event: string; patch: string; comp: string; since: string; until: string };
export type Send = (spot: Pick<Spot, "u" | "v"> & Partial<Spot>, map: string, side: string, note: string) => void;
const TABS = [["insights", "Insights"], ["report", "Team report"], ["utility", "Utility"], ["operator", "Operator"], ["board", "Board"]] as const;
const EMPTY: Scope = { team: "", us: "", map: "", side: "", event: "", patch: "", comp: "", since: "", until: "" };

const PERIODS = [["3", "Last 3 months"], ["6", "Last 6 months"], ["12", "Last 12 months"]];
/** Counted back from the team's latest match, because rosters change and old habits mislead. */
function monthsBack(last: string, months: number) {
  const d = new Date(`${last}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

export default function App() {
  const { data: meta, error } = useApi<Meta>("meta", {});
  if (error) return <p className="status bad" role="alert">{error}. Start the server, then reload this page.</p>;
  return meta ? <Tool meta={meta} /> : <p className="status">Loading match index…</p>;
}

function Tool({ meta }: { meta: Meta }) {
  const c9 = useMemo(() => meta.teams.filter((t) => /cloud9/i.test(t.name)).sort((a, b) => b.last.localeCompare(a.last)), [meta]);
  const [scope, setScope] = useState<Scope>(() => {
    const url = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
    const us = url.us || c9[0]?.id || "";
    const circuit = c9.find((t) => t.id === us)?.circuit;
    // Default to the opponent in our circuit with the most footage.
    const rival = meta.teams.filter((t) => t.circuit === circuit && t.id !== us).sort((a, b) => b.maps - a.maps)[0];
    const start = meta.teams.find((t) => t.id === url.team) ?? rival ?? meta.teams[0];
    return { ...EMPTY, us, team: start.id, ...(url.team ? {} : { since: monthsBack(start.last, 6) }), ...url };
  });
  const [tab, setTab] = useState<string>(() => new URLSearchParams(location.hash.slice(1)).get("tab") ?? "insights");
  const [draft, setDraft] = useState<Draft | null>(null);
  const scout = (id: string) => setScope({ ...EMPTY, us: scope.us, team: id, since: monthsBack(meta.teams.find((t) => t.id === id)!.last, 6) });
  const patch = (p: Partial<Scope>) => setScope((s) => ({ ...s, ...p }));

  useEffect(() => {
    const q = new URLSearchParams(Object.entries({ ...scope, tab }).filter(([, v]) => v));
    history.replaceState(null, "", `#${q}`);
  }, [scope, tab]);

  const { data: options } = useApi<Options>("options", { ...scope, us: undefined, side: undefined });
  const team = meta.teams.find((t) => t.id === scope.team) ?? meta.teams[0];
  const self = scope.team === scope.us;
  const mapped = tab === "utility" || tab === "operator";
  const busiest = options?.maps[0]?.id ?? "";
  const map = scope.map || (mapped ? busiest : "");

  const send: Send = (spot, onMap, side, note) => {
    setDraft({ key: Date.now(), map: onMap, side, team: team.name, note, item: { type: spot.ability ? "ability" : "mark", agent: spot.agent, ability: spot.ability, img: spot.img ?? undefined, u: spot.u, v: spot.v, aim: spot.aim ?? undefined } });
    setTab("board");
  };

  return (
    <>
      <header>
        <h1>{self ? "Self-scout" : "Scouting"} <span>{team.name}</span></h1>
        <nav aria-label="Sections">{TABS.map(([id, name]) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{name}</button>)}</nav>
      </header>
      {tab !== "board" && (
        <div className="filters">
          <TeamPicker meta={meta} value={scope.team} onChange={scout} />
          <button className="self" aria-pressed={self} disabled={!scope.us} onClick={() => {
            const rival = meta.teams.filter((t) => t.circuit === team.circuit && t.id !== scope.us).sort((a, b) => b.maps - a.maps)[0];
            scout(self ? rival.id : scope.us);
          }}>{self ? "Scout an opponent" : "Scout ourselves"}</button>
          <label className="field"><span>Our team</span>
            <select value={scope.us} onChange={(e) => patch({ us: e.target.value })}>
              {c9.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.circuit})</option>)}
            </select>
          </label>
          <label className="field"><span>Period</span>
            <select value={scope.until ? "custom" : scope.since ? PERIODS.find(([m]) => monthsBack(team.last, +m) === scope.since)?.[0] ?? "custom" : ""}
              onChange={(e) => patch({ since: e.target.value ? monthsBack(team.last, +e.target.value) : "", until: "" })}>
              {PERIODS.map(([m, name]) => <option key={m} value={m}>{name}</option>)}
              <option value="">All matches</option><option value="custom" disabled>Custom dates</option>
            </select>
          </label>
          {tab !== "report" && <>
            <Select label="Map" value={map} onChange={(v) => patch({ map: v, comp: "" })} items={options?.maps ?? []} all={mapped ? undefined : "All maps"} name={(id) => meta.maps[id]?.name ?? id} />
            <Segments label="Side" value={scope.side} onChange={(side) => patch({ side })} items={[["", "Both"], ["defender", SIDES.defender], ["attacker", SIDES.attacker]]} />
          </>}
          <details className="more">
            <summary>More filters{[scope.event, scope.patch, scope.comp].filter(Boolean).length ? ` (${[scope.event, scope.patch, scope.comp].filter(Boolean).length} on)` : ""}</summary>
            <div>
              <Select label="Event" value={scope.event} onChange={(event) => patch({ event })} items={options?.events ?? []} all="All events" />
              <Select label="Patch" value={scope.patch} onChange={(p) => patch({ patch: p })} items={options?.patches ?? []} all="All patches" />
              {tab !== "report" && <Select label="Composition" value={scope.comp} onChange={(comp) => patch({ comp })} items={options?.comps ?? []} all="Any five"
                name={(id) => id.split(",").map((a) => meta.agents[a]?.name ?? a).join(", ")} />}
              <label className="field"><span>From</span><input type="date" value={scope.since} onChange={(e) => patch({ since: e.target.value })} /></label>
              <label className="field"><span>To</span><input type="date" value={scope.until} onChange={(e) => patch({ until: e.target.value })} /></label>
              <button onClick={() => patch({ event: "", patch: "", comp: "" })}>Clear</button>
            </div>
          </details>
        </div>
      )}
      <main>
        {tab === "insights" && <Insights meta={meta} scope={scope} send={send} open={(p, t) => { patch(p); setTab(t); }} />}
        {tab === "report" && <ReportView meta={meta} scope={scope} open={(m) => { patch({ map: m }); setTab("utility"); }} />}
        {tab === "utility" && map && <UtilityView key={scope.team + map} meta={meta} scope={{ ...scope, map }} options={options} send={send} />}
        {tab === "operator" && map && <OperatorView key={scope.team} meta={meta} scope={{ ...scope, map }} options={options} send={send} />}
        <div hidden={tab !== "board"}><Board meta={meta} draft={draft} opponent={team.name} startMap={map || busiest || Object.keys(meta.maps)[0]} /></div>
      </main>
      <footer>Counted from {meta.totals.rounds.toLocaleString()} rounds on {meta.totals.maps.toLocaleString()} maps. Match data © GRID eSports GmbH and Riot Games. Map and ability images © Riot Games. Not endorsed by Riot Games.</footer>
    </>
  );
}

function TeamPicker({ meta, value, onChange }: { meta: Meta; value: string; onChange: (id: string) => void }) {
  const groups = useMemo(() => Object.entries(Object.groupBy(meta.teams, (t) => t.circuit)).sort(([a], [b]) => a.localeCompare(b)), [meta]);
  return (
    <label className="field team"><span>Team to scout</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {groups.map(([c, teams]) => <optgroup key={c} label={c}>{teams!.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.maps} maps)</option>)}</optgroup>)}
      </select>
    </label>
  );
}
