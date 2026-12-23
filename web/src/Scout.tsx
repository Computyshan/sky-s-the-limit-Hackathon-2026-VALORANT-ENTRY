import { useState } from "react";
import { type Go, type Route, TeamBanner } from "./App";
import { type Meta, type Options, type Spot, type Team, useApi } from "./api";
import Board, { type Draft } from "./Board";
import Insights from "./Insights";
import { Period } from "./MapSelect";
import { MapViews } from "./MapStage";
import OperatorView from "./Operator";
import StatsView from "./Stats";
import { Segments, Select, SIDES } from "./ui";
import UtilityView from "./Utility";

export type Send = (spot: Pick<Spot, "u" | "v"> & Partial<Spot>, map: string, side: string, note: string) => void;
export type Screen = { meta: Meta; route: Route; go: Go; options?: Options; send: Send; self: boolean };
const TABS = [["insights", "Key habits"], ["utility", "Utility"], ["operator", "Operator"], ["stats", "Stats"], ["board", "Plan board"]] as const;

/** Step three: one team on one map. */
export default function Scout({ meta, team, us, route: raw, go }: { meta: Meta; team: Team; us?: Team; route: Route; go: Go }) {
  const tab = TABS.some(([id]) => id === raw.tab) ? raw.tab : "insights";
  const route = { ...raw, tab, side: raw.side || "defender" };
  const [draft, setDraft] = useState<Draft | null>(null);
  const { data: options } = useApi<Options>("options", { ...route, us: undefined, side: undefined, tab: undefined });
  const self = team.id === us?.id;
  const send: Send = (spot, map, side, note) => {
    setDraft({ key: Date.now(), map, side, team: team.name, note, item: { type: spot.ability ? "ability" : "mark", agent: spot.agent, ability: spot.ability, img: spot.img ?? undefined, u: spot.u, v: spot.v, aim: spot.aim ?? undefined } });
    go({ tab: "board" });
  };
  const screen = { meta, route, go, options, send, self };
  const key = `${route.map}${route.side}`;
  const extra = [route.event, route.patch, route.comp].filter(Boolean).length;
  return (
    <MapViews>
      <div className={self ? "scout self" : "scout"}>
        <header>
          <TeamBanner team={team} self={self} size={48} onChange={() => go({ team: "", map: "", tab: "" }, true)} />
          <div className="mapname"><img src={meta.maps[route.map].banner ?? meta.maps[route.map].img} alt="" /><div><small>Map</small><b>{meta.maps[route.map].name}</b></div><button onClick={() => go({ map: "", comp: "", tab: "", habit: "" }, true)}>Change map</button></div>
        </header>
        <div className="bar2">
          <nav aria-label="Analysis">{TABS.map(([id, name]) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go({ tab: id })}>{name}</button>)}</nav>
          {tab !== "board" && <div className="filters">
            {tab !== "stats" && <Segments label="Side" value={route.side} onChange={(side) => go({ side })} items={[["defender", `On ${SIDES.defender.toLowerCase()}`], ["attacker", `On ${SIDES.attacker.toLowerCase()}`]]} />}
            <Period team={team} route={route} go={go} />
            <details className="pop">
              <summary>Filters{extra ? ` (${extra})` : ""}</summary>
              <div>
                <Select label="Event" value={route.event} onChange={(event) => go({ event })} items={options?.events ?? []} all="All events" />
                <Select label="Patch" value={route.patch} onChange={(patch) => go({ patch })} items={options?.patches ?? []} all="All patches" />
                {tab !== "stats" && <Select label="Composition" value={route.comp} onChange={(comp) => go({ comp })} items={options?.comps ?? []} all="Any five" name={(id) => id.split(",").map((a) => meta.agents[a]?.name ?? a).join(", ")} />}
                <div className="row">
                  <label className="field"><span>From</span><input type="date" value={route.since} onChange={(e) => go({ since: e.target.value })} /></label>
                  <label className="field"><span>To</span><input type="date" value={route.until} onChange={(e) => go({ until: e.target.value })} /></label>
                </div>
                <button disabled={!extra} onClick={() => go({ event: "", patch: "", comp: "" })}>Clear filters</button>
              </div>
            </details>
          </div>}
        </div>
        {tab === "insights" && <Insights key={key} {...screen} />}
        {tab === "utility" && <UtilityView key={key} {...screen} />}
        {tab === "operator" && <OperatorView key={key} {...screen} />}
        {tab === "stats" && <StatsView {...screen} us={us} />}
        <div hidden={tab !== "board"}><Board key={route.map} meta={meta} draft={draft} opponent={team.name} startMap={route.map} /></div>
      </div>
    </MapViews>
  );
}
