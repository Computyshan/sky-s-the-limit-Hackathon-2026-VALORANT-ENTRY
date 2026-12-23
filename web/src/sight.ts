import { useEffect, useState } from "react";

/** What can be seen from a spot on a map, read from Riot's own floor plan: gaps and thick white lines are walls, thin grey lines are boxes.
 * The plan has no heights, so boxes, windows and different floors aren't taken into account. */
type Walls = { size: number; shut: Uint8Array };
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

const RAYS = 2160;
/** The outline of everything in sight of (u, v), in map units from 0 to 1000. Null when that spot isn't on the floor. `reach` is the furthest it goes, from 0 to 1. */
export function inSight({ size, shut }: Walls, u: number, v: number, reach = 2): string | null {
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && !shut[(y | 0) * size + (x | 0)];
  let x0 = u * size, y0 = v * size;
  // Flashes are often put right against a wall, so start from the nearest bit of floor.
  if (!open(x0, y0)) {
    let near: [number, number] | undefined, best = 10;
    for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const d = Math.hypot(dx, dy); if (d < best && open(x0 + dx, y0 + dy)) { best = d; near = [x0 + dx, y0 + dy]; } }
    if (!near) return null;
    [x0, y0] = near;
  }
  const far = reach * size, edge: string[] = [];
  for (let i = 0; i < RAYS; i++) {
    const t = (i / RAYS) * 2 * Math.PI, dx = Math.cos(t) * 0.7, dy = Math.sin(t) * 0.7;
    let x = x0, y = y0;
    for (let gone = 0; gone < far && open(x + dx, y + dy); gone += 0.7) { x += dx; y += dy; }
    edge.push(`${((x / size) * 1000).toFixed(1)} ${((y / size) * 1000).toFixed(1)}`);
  }
  return `M${edge.join("L")}Z`;
}
