import type { GameMap } from "./api";
import type { Walls } from "./sight";

type Line = [number, number, number, number];
/** Open ground in line with a wall: past its far end, or behind where it starts. `line` is that ground, from the wall outward. */
export type Gap = { end: "far" | "near"; metres: number; zone: string; line: Line };

/** Full length of Viper's wall, the same number server/abilities.py has. */
const LONG = 60;
const STEP = 0.25;
/** Narrower than this and nobody fits through. */
const FITS = 1;

const nearest = (map: GameMap, u: number, v: number) => map.zones.reduce((a, b) => (Math.hypot(a.uv[0] - u, a.uv[1] - v) <= Math.hypot(b.uv[0] - u, b.uv[1] - v) ? a : b)).name;

/** Steps along a wall in metres. Below 0 is behind its start, and past LONG is beyond its end. */
function along({ size, shut }: Walls, [u, v, x, y]: Line) {
  const at = (m: number) => [u + ((x - u) * m) / LONG, v + ((y - v) * m) / LONG] as const;
  const open = (m: number) => { const [a, b] = at(m), i = Math.floor(a * size), j = Math.floor(b * size); return i >= 0 && j >= 0 && i < size && j < size && !shut[j * size + i]; };
  return { at, open };
}

/** Where players can get or see past a wall, going by the floor plan. It has no heights, so looking over the top isn't in here. */
export function gapsOf(walls: Walls, map: GameMap, line: Line): Gap[] {
  const { at, open } = along(walls, line);
  return (["far", "near"] as const).flatMap((end) => {
    const from = end === "far" ? LONG : 0, way = end === "far" ? 1 : -1;
    let metres = 0;
    while (metres < LONG && open(from + way * (metres + STEP))) metres += STEP;
    if (metres < FITS || !open(from)) return [];
    const a = at(from), b = at(from + way * metres), mid = at(from + (way * metres) / 2);
    return [{ end, metres, zone: nearest(map, ...mid), line: [...a, ...b] as Line }];
  });
}

/** The places a wall runs through, in order. Only ones it crosses for a few metres, or every corner it touches would be named. */
export function crosses(walls: Walls, map: GameMap, line: Line): string[] {
  const { at, open } = along(walls, line), length = new Map<string, number>();
  for (let m = 0; m <= LONG; m += STEP) if (open(m)) { const zone = nearest(map, ...at(m)); length.set(zone, (length.get(zone) ?? 0) + STEP); }
  return [...length].filter(([, m]) => m >= 3).map(([zone]) => zone);
}

/** The outline around most throws of one setup, leaving out the fifth that strayed furthest. Undefined when they hardly differ. */
export function spread(line: Line, throws: Line[]): [number, number][] | undefined {
  const off = (t: Line) => Math.hypot(t[2] - line[2], t[3] - line[3]);
  const most = [...throws].sort((a, b) => off(a) - off(b)).slice(0, Math.ceil(throws.length * 0.8));
  const points = most.flatMap((t): [number, number][] => [[t[0], t[1]], [t[2], t[3]]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (most.length < 3 || off(most[most.length - 1]) < 0.005) return undefined;
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half([...points].reverse())];
}
