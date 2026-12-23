import { createContext, useContext } from "react";
import { flushSync } from "react-dom";
import { still } from "./ui";

/** The two ways out of any screen. Set in App.tsx. */
export const Ways = createContext<{ home: () => void; teams: () => void }>({ home: () => {}, teams: () => {} });

/** Home on every screen, and all teams once a team is picked. */
export function Exits({ teams = true }: { teams?: boolean }) {
  const ways = useContext(Ways);
  return (
    <div className="exits">
      <button onClick={ways.home} aria-label="Home" title="Home"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6" /></svg></button>
      {teams && <button onClick={ways.teams} aria-label="All teams" title="All teams"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg><span>All teams</span></button>}
    </div>
  );
}

/** The team's tile on the team page. */
const tileOf = (team?: string) => (team ? document.querySelector<HTMLElement>(`[data-team="${CSS.escape(team)}"]`) : null);

/** Slides to another page. With `team`, that team's logo flies from the header back into its tile, which then lights up for a moment.
 * `plain` is for when the browser already animated the step itself, as phones do on a swipe back. */
export function travel(way: "back" | "on", change: () => void, team?: string, plain = still()) {
  const land = () => {
    flushSync(change);
    const tile = tileOf(team);
    tile?.scrollIntoView({ block: "center" });
    tile?.focus({ preventScroll: true });
    return tile;
  };
  if (plain || !document.startViewTransition) return void land();
  const root = document.documentElement;
  let logo: HTMLElement | null | undefined;
  root.dataset.way = way;
  const move = document.startViewTransition(() => {
    const tile = land();
    logo = tile?.querySelector<HTMLElement>(".logo");
    if (logo) logo.style.viewTransitionName = "logo";
    tile?.animate([{ boxShadow: "0 0 0 4px #fff" }, { boxShadow: "0 0 0 4px #fff", offset: 0.5 }, { boxShadow: "0 0 0 4px #fff0" }], { duration: 1800, easing: "ease-out" });
  });
  latest = move;
  move.ready.catch(() => {});
  // Two pictures can't share a name, so the tile gives it back before another team is picked.
  move.finished.finally(() => { if (logo) logo.style.viewTransitionName = ""; if (latest === move) delete root.dataset.way; });
}
let latest: ViewTransition | undefined;
