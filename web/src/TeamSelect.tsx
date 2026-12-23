import { useMemo, useState } from "react";
import type { Meta, Team } from "./api";
import { Exits } from "./Nav";
import { morph, Segments, TeamLogo } from "./ui";

const GC = "Game Changers ";
const REGIONS: Record<string, string> = {
  "VCT Americas": "Americas", "VALORANT Masters": "International", NA: "North America", BR: "Brazil", LATAM: "Latin America", JPN: "Japan", KR: "Korea", SEA: "Southeast Asia",
};
export const region = (t: Team) => { const id = t.circuit.replace(GC, ""); return REGIONS[id] ?? id; };
export const league = (t: Team) => (t.circuit.startsWith(GC) ? "gc" : "vct");
export const LEAGUES: [string, string][] = [["vct", "VCT"], ["gc", "Game Changers"]];
export const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function TeamSelect({ meta, ours, last, pick }: { meta: Meta; ours: Team[]; /** The team the coach comes back from. The page opens on its region. */ last?: Team; pick: (t: Team) => void }) {
  const [text, setText] = useState("");
  const [tier, setTier] = useState(last ? league(last) : "vct");
  const [place, setPlace] = useState(last ? region(last) : "");
  const others = useMemo(() => meta.teams.filter((t) => !ours.includes(t)).sort((a, b) => b.maps - a.maps), [meta, ours]);
  const places = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of others) if (league(t) === tier) n.set(region(t), (n.get(region(t)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [others, tier]);
  const first = tier === "gc" ? "North America" : "Americas";
  const here = places.some(([p]) => p === place) ? place : places.some(([p]) => p === first) ? first : places[0]?.[0];
  const q = plain(text.trim());
  const shown = q ? others.filter((t) => plain(t.name).includes(q)) : others.filter((t) => league(t) === tier && region(t) === here);
  return (
    <main className="self">
      <div className="topbar band"><Exits teams={false} /></div>
      <div className="band home">
        <div>
          <h1 className="ask">Which team do you want to scout?</h1>
          <div className="finder"><input type="search" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q && shown[0]) pick(shown[0]); }} placeholder="Search all teams" aria-label="Search all teams" /></div>
          <section>
            <h2>Our teams</h2>
            <ul className="teams">{ours.map((t) => <Tile key={t.id} team={t} note={`Scout ourselves, ${LEAGUES.find(([id]) => id === league(t))![1]}`} pick={pick} mine />)}</ul>
          </section>
        </div>
        {meta.agents.sova?.portrait && <div className="stand"><img src={meta.agents.sova.portrait} alt="" /></div>}
      </div>

      <section className="page">
        <div className="askline">
          <h2 className="ask">{q ? "Teams found" : "Opponents"}</h2>
          {!q && <Segments label="League" value={tier} onChange={setTier} items={LEAGUES} />}
        </div>
        {!q && <div className="chips" role="group" aria-label="Region">{places.map(([p, n]) => <button key={p} aria-pressed={p === here} onClick={() => setPlace(p)}>{p} <small>{n}</small></button>)}</div>}
        <ul className="teams">{shown.map((t) => <Tile key={t.id} team={t} note={q ? `${LEAGUES.find(([id]) => id === league(t))![1]} ${region(t)}` : `${t.maps} ${t.maps === 1 ? "map" : "maps"} on record`} pick={pick} />)}</ul>
        {!shown.length && <p className="status">No team matches “{text}”. Check the spelling, or clear the search to browse by region.</p>}
      </section>
    </main>
  );
}

function Tile({ team, note, pick, mine }: { team: Team; note: string; pick: (t: Team) => void; mine?: boolean }) {
  return <li><button data-team={team.id} className={mine ? "tile mine" : "tile"} onClick={(e) => morph(e.currentTarget, "logo", () => pick(team))}><TeamLogo team={team} size={mine ? 48 : 104} /><span><b>{team.name}</b><small>{note}</small></span></button></li>;
}
