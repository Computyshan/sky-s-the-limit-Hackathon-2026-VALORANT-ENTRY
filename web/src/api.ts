import { useEffect, useState } from "react";
import { settled } from "./move";

export type Rate = { k: number; n: number; pct: number | null };
export type Strength = "strong" | "fair" | "thin";
export type Count = { id: string; n: number };
export type Look = { name: string; img: string | null };
export type Agent = { name: string; role: string; img: string; portrait?: string; abilities: Record<string, Look> };
/** `scene` is the map's painting, `floor` its plan in the map's own colour, and `hue` that colour. All three come from pipeline/assets.py. */
export type GameMap = { name: string; img: string; banner?: string; scene?: string; floor?: string; hue?: number; /** How much of the map one metre covers. */ xm: number; zones: { name: string; uv: [number, number] }[] };
export type Team = { id: string; name: string; maps: number; last: string; circuit: string; logo?: string | null };
export type Meta = {
  teams: Team[]; maps: Record<string, GameMap>; agents: Record<string, Agent>; classes: Record<string, string>; totals: { maps: number; rounds: number };
};
export type Heat = { cells: [number, number, number][]; max: number; size: number };
/** `exact` is false when the position is only where the player stood: the utility itself ended up somewhere the data doesn't record. */
export type Spot = {
  id: string; agent: string; ability: string; name: string; img: string | null; cls: string; exact: boolean; zone: string; x: number; y: number; u: number; v: number; aim: number | null;
  /** Only for a wall whose place is known: each different way it was aimed, the usual one first. `line` is the typical one, from u, v to u, v, and `throws` are all of them. */ wall?: { setups: { line: [number, number, number, number]; n: number; toward: string; throws: [number, number, number, number][] }[]; of: number } | null;
  used: Rate; strength: Strength; maps: number; players: { name: string; n: number }[]; when: Count[]; won: Rate; wonWithout: Rate;
};
export type Utility = {
  rounds: number; maps: number; casts: number; heat: Heat;
  abilities: (Look & { agent: string; ability: string; cls: string; exact: boolean; used: Rate; places: Spot[] })[];
  plants: { points: [number, number, boolean][]; sites: (Rate & { site: string; won: Rate })[] };
};
export type Operator = {
  rounds: number; held: Rate; bought: Rate; eco: number | null; won: Rate; wonWithout: Rate; firstKill: Rate; kills: number;
  players: (Rate & { id: string; kills: number })[]; agents: (Rate & { id: string })[];
  byMap: (Rate & { id: string; holders: Count[] })[]; byEvent: (Rate & { id: string; holders: Count[] })[];
  windows?: { id: string; n: number; zones: (Rate & { zone: string })[]; forward: Rate }[]; heat?: Record<string, Heat>;
  shots?: [number, number, number, number, number, string][];
};
export type Report = {
  team: string; name: string; games: number; rounds: number; facts: (Rate & { label: string })[];
  maps: { map: string; played: number; won: Rate; attack: Rate; defense: Rate; pistol: Rate; last: string; comps: { agents: string[]; n: number }[] }[];
  players: { name: string; maps: number; agents: Count[]; kd: number; kpr: number; dpr: number; fk: Rate }[];
};
/** From pipeline/backtest.py: how much of this was still true in later matches. */
export type Lasting = Partial<Record<Strength, { n: number; lasted: number }>> & { lineup?: { n: number; same: number; agents: number } };
/** `rate` is what we counted, `others` is every other team, `expect` is the best guess for the next matches. */
export type Card = {
  id: string; kind: "utility" | "anchor" | "operator"; map: string; side: string; title: string; zone: string; rate: Rate; unit: string; others: number; expect: number; level: Strength;
  maps: number; of: number; spot: Spot | null; at?: [number, number]; weapon?: string; answer: string; notes: [string, string][]; pins: Pick<Spot, "u" | "v" | "img" | "name" | "aim" | "exact">[];
};
export type Habits = { team: string; self: boolean; cards: Card[]; lasting: Lasting };
/** Match day on one page. Habits here are only the clear ones, at most two a side. */
export type SummaryMap = {
  map: string; played: number; enough: boolean; current: boolean; defender: Card[]; attacker: Card[];
  lineup: { players: { name: string; agent: string }[]; n: number; last: string };
};
export type Summary = { team: string; self: boolean; games: number; from: string | null; to: string | null; maps: SummaryMap[]; lasting: Lasting };
export type Options = Record<"maps" | "events" | "patches" | "comps" | "players" | "agents", Count[]>;

/** Answers don't change while the server runs, so going back to a view is instant. */
const kept = new Map<string, unknown>();
const KEEP = 120;

export function useApi<T>(path: string, params: Record<string, string | undefined> | null) {
  const query = params && new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  const url = query === null ? null : `/api/${path}?${query}`;
  // One team's numbers are never shown under another team, map or side while the new ones load.
  const about = params ? `${params.team}|${params.map}|${params.side}` : "";
  const [state, set] = useState<{ url: string | null; about?: string; data?: T; error?: string }>({ url: null });
  const [tries, retry] = useState(0);
  useEffect(() => {
    if (!url) return;
    if (kept.has(url)) return set({ url, about, data: kept.get(url) as T });
    const stop = new AbortController();
    fetch(url, { signal: stop.signal })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => null))?.detail ?? "Something went wrong on the server. Look for the error where it runs"))))
      .then(async (data: T) => {
        await settled();
        kept.set(url, data);
        if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
        if (stop.signal.aborted) return;
        set({ url, about, data });
      })
      .catch((e) => stop.signal.aborted || set({ url, about, error: e instanceof TypeError ? "The server didn't answer. Check that it's running" : e.message }));
    return () => stop.abort();
  }, [url, tries]);
  const hit = url ? (kept.get(url) as T | undefined) : undefined;
  return {
    // Keep showing the previous answer (dimmed) while a filter change loads.
    data: hit ?? (state.about === about ? state.data : undefined),
    error: !hit && state.url === url ? state.error : undefined, loading: !!url && !hit && state.url !== url,
    retry: () => { set({ url: null }); retry((n) => n + 1); },
  };
}
