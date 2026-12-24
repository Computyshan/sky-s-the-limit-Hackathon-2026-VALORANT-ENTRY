import { createContext, useContext } from "react";

/** The ways out of a screen. Set in App.tsx. */
export const Ways = createContext<Record<"home" | "teams" | "maps", () => void>>({ home: () => {}, teams: () => {}, maps: () => {} });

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
