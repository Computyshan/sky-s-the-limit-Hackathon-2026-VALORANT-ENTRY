import { useEffect, useState } from "react";

/** What can be seen from a spot on a map. Walls come from Riot's own floor plan, where gaps and thick white lines are walls and thin grey lines are boxes.
 * How high the floor is comes from pipeline/heights.py. Walls count as endlessly high, and a box only counts if players stood on it. */
export type Walls = { size: number; shut: Uint8Array };
/** Floors in decimetres above the lowest one, in square cells of `cell` wide (0 to 1). `high` is a second storey. */
export type Heights = { size: number; cell: number; /** The share that was measured. */ known: number; low: number[]; high: number[] };
const NONE = -999;
/** Below this there are too many guesses in it, so the map counts as flat. */
export const enough = (h?: Heights): h is Heights => !!h && h.known >= 0.5;
const plans = new Map<string, Promise<Walls>>();

async function read(src: string): Promise<Walls> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const size = img.naturalWidth, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, size, size);
  const { data } = g.getImageData(0, 0, size, size), shut = new Uint8Array(size * size);
  for (let i = 0; i < shut.length; i++) {
    const [r, green, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
    // The last one is the green line that joins Bind's teleporters, which isn't floor.
    shut[i] = Number(a < 128 || Math.min(r, green, b) > 232 || green - r > 40);
  }
  return { size, shut };
}
/** Undefined until the plan has loaded. It's only read when `wanted`, and once for each map. */
export function useWalls(src: string, wanted: boolean) {
  const [got, set] = useState<{ src: string; walls: Walls }>();
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    if (!plans.has(src)) plans.set(src, read(src));
    plans.get(src)!.then((walls) => { if (here) set({ src, walls }); }, () => plans.delete(src));
    return () => { here = false; };
  }, [src, wanted]);
  return got?.src === src ? got.walls : undefined;
}

const PIXELS = 500;
/** How high the head of someone standing is, in metres. */
const HEAD = 1.5;
type Spot = { x: number; y: number; /** Metres above the lowest floor. */ low: number; high?: number };

/** The floor under (u, v). Null when there is none. */
export function floorAt({ size, shut }: Walls, heights: Heights | undefined, u: number, v: number): Spot | null {
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && !shut[(y | 0) * size + (x | 0)];
  let x = u * size, y = v * size;
  // Things are often put right against a wall, so take the nearest bit of floor.
  if (!open(x, y)) {
    let near: [number, number] | undefined, best = 10;
    for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const d = Math.hypot(dx, dy); if (d < best && open(x + dx, y + dy)) { best = d; near = [x + dx, y + dy]; } }
    if (!near) return null;
    [x, y] = near;
  }
  const at = enough(heights) ? Math.floor(y / size / heights.cell) * heights.size + Math.floor(x / size / heights.cell) : 0;
  const low = enough(heights) ? heights.low[at] : NONE, high = enough(heights) ? heights.high[at] : NONE;
  return { x, y, low: low === NONE ? 0 : low / 10, high: high === NONE ? undefined : high / 10 };
}

/** A picture of who can be seen from `spot`, `z` metres up and at most `reach` metres away. Bright is in sight, half bright means only one of two storeys is.
 * Dark is close enough and not behind a wall, but too high or too low. */
export function scan({ size, shut }: Walls, heights: Heights | undefined, spot: Spot, z: number, reach: number, metre: number, [red, green, blue]: [number, number, number]): string {
  const h = enough(heights) ? heights : undefined, found = new Uint8Array(PIXELS * PIXELS);
  const per = 1 / size / metre, scale = PIXELS / size;
  // Enough rays to touch every pixel at the far end, or 80 m away for what has no limit.
  const rays = Math.ceil(2 * Math.PI * Math.min(PIXELS * 0.55, (reach / per) * scale) * 1.3);
  for (let i = 0; i < rays; i++) {
    const t = (i / rays) * 2 * Math.PI, dx = Math.cos(t), dy = Math.sin(t);
    let { x, y } = spot, low = spot.low, high = spot.high;
    // Everything below this slope is hidden by the ground so far, and every range in `slabs` by a storey in between.
    let ground = -Infinity;
    const slabs: [number, number][] = [];
    if (high !== undefined) slabs.push(high > z ? [Infinity, Infinity] : [-Infinity, -Infinity]);
    let slab = high;
    for (let d = per; d <= reach; d += per) {
      x += dx; y += dy;
      if (x < 0 || y < 0 || x >= size || y >= size || shut[(y | 0) * size + (x | 0)]) break;
      if (h) {
        const at = ((y / size / h.cell) | 0) * h.size + ((x / size / h.cell) | 0);
        if (h.low[at] !== NONE) { low = h.low[at] / 10; high = h.high[at] === NONE ? undefined : h.high[at] / 10; }
      }
      let n = 0;
      for (const floor of high === undefined ? [low] : [low, high]) {
        const up = floor + HEAD - z, m = up / d;
        if (m > ground && d * d + up * up <= reach * reach && !slabs.some(([from, to]) => m >= from && m <= to)) n++;
      }
      const p = ((y * scale) | 0) * PIXELS + ((x * scale) | 0), got = n === 0 ? 1 : n === 1 && high !== undefined ? 2 : 3;
      if (got > found[p]) found[p] = got;
      if (!h) continue;
      // A little less than measured, because heights are a few centimetres off.
      ground = Math.max(ground, (low - 0.2 - z) / d);
      if (high !== undefined) {
        const top = (high - z) / d, under = (high - 0.3 - z) / d, last = slabs.at(-1);
        // The same storey going on hides everything between here and where its edge was.
        if (last && slab !== undefined && Math.abs(slab - high) <= 1) { last[0] = Math.min(last[0], under); last[1] = Math.max(last[1], top); }
        else slabs.push([under, top]);
      }
      slab = high;
    }
  }
  const tones = [null, h ? [0, 0, 0, 95] : null, [red, green, blue, 62], [red, green, blue, 110]];
  return paint(PIXELS, (p) => tones[found[p]]);
}

/** The whole map from dark for low to light for high, with a line along every drop that is too big to step over. */
export function relief({ size, shut }: Walls, h: Heights): { src: string; top: number } {
  const wide = 700, at = (p: number) => Math.floor(((p / wide) | 0) / wide / h.cell) * h.size + Math.floor((p % wide) / wide / h.cell);
  const floor = (c: number) => (h.high[c] !== undefined && h.high[c] !== NONE ? h.high[c] : h.low[c]);
  const all = h.low.map((_, c) => floor(c)).filter((x) => x !== NONE).sort((a, b) => a - b), top = all[Math.floor(all.length * 0.99)] ?? 1;
  const src = paint(wide, (p) => {
    const x = ((p % wide) + 0.5) / wide, y = (((p / wide) | 0) + 0.5) / wide, c = at(p), f = floor(c);
    if (shut[((y * size) | 0) * size + ((x * size) | 0)] || f === NONE || f === undefined) return null;
    const drop = [c - 1, c + 1, c - h.size, c + h.size].some((n) => floor(n) !== undefined && floor(n) !== NONE && f - floor(n) >= 10);
    const tone = 25 + 215 * Math.max(0, Math.min(1, f / top));
    return drop ? [255, 200, 70, 230] : [tone, tone, tone, 200];
  });
  return { src, top: top / 10 };
}

function paint(size: number, colour: (pixel: number) => number[] | null) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  // Kept in memory, because it's read back right away.
  const g = canvas.getContext("2d", { willReadFrequently: true })!, image = g.createImageData(size, size), { data } = image;
  for (let p = 0; p < size * size; p++) { const c = colour(p); if (c) { data[p * 4] = c[0]; data[p * 4 + 1] = c[1]; data[p * 4 + 2] = c[2]; data[p * 4 + 3] = c[3]; } }
  g.putImageData(image, 0, 0);
  return canvas.toDataURL();
}
