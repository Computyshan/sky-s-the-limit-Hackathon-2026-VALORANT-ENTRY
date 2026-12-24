import { useContext, useEffect, useState } from "react";
import type { Go, Route } from "./App";
import { type Meta, type Options, type Spot, type Team, useApi } from "./api";
import Board, { type Draft } from "./Board";
import Filters, { dates } from "./Filters";
import Insights from "./Insights";
import { MapViews } from "./MapStage";
import { settled } from "./move";
import { Exits, Ways } from "./Nav";
import OperatorView from "./Operator";
import StatsView from "./Stats";
import { MapList, MapSwitch, onMap, TeamSwitch } from "./Switch";
import { TeamLogo } from "./ui";
import UtilityView from "./Utility";

export type Send = (spot: Pick<Spot, "u" | "v"> & Partial<Spot>, note: string) => void;
/** `scope` is what every request on these screens sends: the matches to count, and the side. */
export type Screen = { meta: Meta; route: Route; go: Go; scope: Record<"team" | "map" | "side" | "event" | "patch" | "comp" | "since" | "until", string>; send: Send; self: boolean };
const TABS = [["insights", "Key habits"], ["utility", "Utility"], ["operator", "Operator"], ["stats", "Stats"], ["board", "Plan board"]] as const;

/** Step three: one team on one map. */
export default function Scout({ meta, team, us, route: raw, go, pickTeam }: { meta: Meta; team: Team; us?: Team; route: Route; go: Go; pickTeam: (t: Team) => void }) {
  const tab = TABS.some(([id]) => id === raw.tab) ? raw.tab : "insights";
  const route = { ...raw, tab, side: raw.side === "attacker" ? "attacker" : "defender" };
  const { map, side, event, patch, comp, since, until } = route;
  const matches = { team: team.id, map, event, patch, comp, since, until };
  const ways = useContext(Ways);
  const [draft, setDraft] = useState<Draft | null>(null);
  // The plan board is big and usually out of sight at first, so it is built once the page has stopped moving.
  const [board, setBoard] = useState(tab === "board");
  useEffect(() => { settled().then(() => setBoard(true)); }, []);
  const { data: options } = useApi<Options>("options", matches);
  const self = team.id === us?.id, name = meta.maps[map].name;
  const send: Send = (spot, note) => {
    // Only the player was there, so the board gets the player. An icon of the smoke would say it lands on them.
    const away = spot.exact === false && spot.agent ? meta.agents[spot.agent] : undefined;
    setDraft({
      key: Date.now(), map, side, team: team.name,
      note: away ? `${note} The icon is where the player stood, not the actual location of the ${spot.cls === "smoke" ? "smoke" : "utility"}.` : note,
      item: { type: away ? "agent" : spot.ability ? "ability" : "mark", agent: spot.agent, ability: away ? undefined : spot.ability, img: away?.img ?? spot.img ?? undefined, u: spot.u, v: spot.v, aim: spot.aim ?? undefined, text: away ? `Uses ${spot.name} from here` : undefined },
    });
  };
  const screen = { meta, route, go, scope: { ...matches, side }, send, self };
  const unplayed = tab !== "board" && !!options && !options.maps.some((m) => m.id === map);
  return (
    <MapViews>
      <div className={self ? "scout self" : "scout"}>
        <header>
          <img className="scene" src={meta.maps[map].scene ?? meta.maps[map].banner ?? meta.maps[map].img} alt="" />
          <h1 className="unseen">{team.name} on {name}</h1>
          <Exits />
          <button className="crest" onClick={ways.maps} aria-label={`${team.name}, all maps`} title={`${team.name}, all maps`}><TeamLogo key={team.id} team={team} size={52} /></button>
          <TeamSwitch meta={meta} team={team} pick={pickTeam}><span><small>{self ? "Scouting ourselves" : "Scouting"}</small><b>{team.name}</b></span></TeamSwitch>
          <MapSwitch meta={meta} route={route} go={go}><span><small>Map</small><b>{name}</b></span></MapSwitch>
          <nav aria-label="Analysis">{TABS.map(([id, label]) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go({ tab: id }, tab !== id)}>{label}</button>)}</nav>
        </header>
        {tab !== "board" && <Filters meta={meta} team={team} route={route} go={go} options={options} />}
        {unplayed ? <main className="page unplayed">
          <h2 className="ask">{self ? "We" : team.name} didn't play {name} in these matches</h2>
          <p className="note tight">Counting matches {dates(team, route).replace("Up to", "up to")}.</p>
          {(since || until || event || patch) && <button onClick={() => go({ since: "", until: "", event: "", patch: "" })}>Use all matches</button>}
          <h3>Maps {self ? "we" : "they"} did play</h3>
          <MapList meta={meta} route={route} pick={(m) => go(onMap(m), true)} />
        </main> : <>
          {tab === "insights" && <Insights key={map + side} {...screen} us={us} />}
          {tab === "utility" && <UtilityView key={map} {...screen} />}
          {tab === "operator" && <OperatorView key={map} {...screen} />}
          {tab === "stats" && <StatsView {...screen} us={us} />}
        </>}
        {(board || tab === "board") && <div hidden={tab !== "board"}><Board meta={meta} draft={draft} opponent={team.name} map={map} onMap={(m) => go(onMap(m))} onOpen={(map) => go({ map, tab: "board" }, true)} /></div>}
      </div>
    </MapViews>
  );
}
