import { useEffect, useMemo, useState } from "react";
import type { Meta, Team } from "./api";
import { still } from "./move";
import { league, LEAGUES } from "./TeamSelect";
import { paint } from "./ui";

const EVERY = 7000;
/** Who stands in front of each painting, in turn. */
const CAST = ["jett", "omen", "viper", "raze", "cypher", "sage", "phoenix", "killjoy", "reyna", "sova"];

/** The front page: the maps go by, one at a time, and the whole page takes on their colour. */
export default function Home({ meta, teams, ours, pick }: { meta: Meta; teams: () => void; ours: Team[]; pick: (t: Team) => void }) {
  const maps = useMemo(() => Object.values(meta.maps).filter((m) => m.scene), [meta]);
  const cast = useMemo(() => CAST.map((id) => meta.agents[id]?.portrait).filter((p) => p !== undefined), [meta]);
  const [at, setAt] = useState(0);
  const [run, setRun] = useState(() => !still());
  useEffect(() => {
    if (!run || maps.length < 2) return;
    // Starts over whenever the map changes, so one that was picked by hand gets its full time.
    const timer = setTimeout(() => setAt((n) => n + 1), EVERY);
    return () => clearTimeout(timer);
  }, [run, maps, at]);
  const map = maps[at % maps.length];
  useEffect(() => paint(map?.hue ?? 240), [map]);
  // The one showing, the one fading out, and the next one, so it is loaded in time.
  const near = (i: number, n: number) => [0, 1, n - 1].includes((((i - at) % n) + n) % n);
  return (
    <main className="front self">
      <div className="scenes" aria-hidden="true">{maps.map((m, i) => near(i, maps.length) && <img key={m.name} src={m.scene} alt="" className={m === map ? "on" : undefined} />)}</div>
      <div className="cast" aria-hidden="true">{cast.map((src, i) => near(i, cast.length) && <img key={src} src={src} alt="" className={i === at % cast.length ? "on" : undefined} />)}</div>
      <div className="pitch">
        <h1>OppCipher</h1>
        <p>Find what a team keeps doing, see it on the map, and plan the answer.</p>
        <div className="starts">
          <button className="primary" onClick={teams}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="7" /><path d="M12 1v7M12 16v7M1 12h7M16 12h7" /></svg>
            Scout an opponent
          </button>
          {ours.length === 1 && <button onClick={() => pick(ours[0])}>Scout ourselves</button>}
          {ours.length > 1 && <div className="ourselves" role="group" aria-labelledby="ourselves"><span id="ourselves">Scout ourselves</span>{ours.map((t) => <button key={t.id} title={t.name} onClick={() => pick(t)}>{LEAGUES.find(([id]) => id === league(t))![1]}</button>)}</div>}
        </div>
        <dl>
          <div><dt>Rounds counted</dt><dd>{meta.totals.rounds.toLocaleString()}</dd></div>
          <div><dt>Maps played</dt><dd>{meta.totals.maps.toLocaleString()}</dd></div>
          <div><dt>Teams</dt><dd>{meta.teams.length.toLocaleString()}</dd></div>
        </dl>
      </div>
      {map && maps.length > 1 && <div className="showing">
        <div><b>{map.name}</b><button onClick={() => setRun(!run)}>{run ? "Pause" : "Play"}<span className="unseen"> the background</span></button></div>
        {/* The one showing, then those coming up. */}
        <ul aria-label="Background map">{Array.from({ length: Math.min(4, maps.length) }, (_, k) => {
          const m = maps[(at + k) % maps.length];
          return <li key={m.name}><button aria-current={!k || undefined} title={m.name} onClick={() => setAt(at + k)}>
            <img src={m.banner ?? m.scene} alt={m.name} />
            {!k && run && <i key={at} style={{ animationDuration: `${EVERY}ms` }} />}
          </button></li>;
        })}</ul>
      </div>}
    </main>
  );
}
