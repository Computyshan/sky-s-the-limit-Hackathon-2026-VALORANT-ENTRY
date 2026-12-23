/** How much ground each ability covers, in metres, so the plan board can draw it at the map's own scale.
 * Sizes are from the ability pages on the official wiki, https://wiki.playvalorant.com, read on 2026-12-24. Check them after a balance patch.
 * Not listed: drones, healing and movement, which have no set area, and Slow Orb and Contingency, whose size isn't given there. */
export type Area = (
  | { kind: "circle"; r: number; /** Full damage inside this. */ inner?: number }
  | { kind: "cone"; r: number; angle: number }
  /** A strip in the direction of the aim, that starts and ends this far from the icon. `min` is its shortest length if the coach can choose one. */
  | { kind: "box"; from: number; to: number; wide: number; min?: number }
  /** Four walls in a cross. */
  | { kind: "cross"; r: number }
  /** Everything in line of sight, up to `r` if there is a limit. `does` is what happens to whoever is caught. `up` is how high above the floor it usually is.
   * Recon shows all the time. Flashes reach too much of the map for that, so they only show while selected. */
  | { kind: "sight"; r?: number; does: "flashed" | "nearsighted" | "blinded" | "revealed"; up: number }
) & { /** Starts at the player. The match data records where the player stood, so only these are right for a habit without moving it. */ self?: boolean };

const circle = (r: number, inner?: number): Area => ({ kind: "circle", r, inner });
const box = (from: number, to: number, wide: number, min?: number): Area => ({ kind: "box", from, to, wide, min });
const self = (a: Area): Area => ({ ...a, self: true });
const FLASH: Area = { kind: "sight", does: "flashed", up: 2 };
const recon = (r: number, up: number): Area => ({ kind: "sight", r, does: "revealed", up });
/** Walls and wires, which are too thin to have a width worth measuring. */
const THIN = 0.5;

const AREAS: Record<string, Area> = {
  curveball: FLASH, flashpoint: FLASH, guidinglight: FLASH, flashdrive: FLASH, blindside: FLASH, flashbulb: FLASH, arcrose: FLASH, fakeout: FLASH,
  leer: { kind: "sight", does: "nearsighted", up: 2 }, dizzy: { kind: "sight", r: 45, does: "blinded", up: 2 },
  novapulse: circle(4.75), nebula: circle(4.75), gravitywell: circle(4.75), cosmicdivide: box(-150, 150, THIN),
  faultline: self(box(8, 64, 8, 8)), aftershock: box(0, 10, 6), rollingthunder: self(box(8, 40, 18)),
  stimbeacon: circle(6), incendiary: circle(4.5), skysmoke: circle(4.15), orbitalstrike: circle(9),
  rendezvous: self(circle(18)), trademark: self(circle(10)),
  ruse: circle(4), meddle: circle(4),
  cybercage: circle(3.72), trapwire: box(0, 15, THIN, 1),
  sonicsensor: box(0, 9, 8), barriermesh: { kind: "cross", r: 10 }, gravnet: circle(6.5), annihilation: self(box(0, 40, 6)),
  seize: circle(6.58), haunt: recon(30, 1), nightfall: self(box(0, 40, 20)),
  moshpit: circle(6.2, 5.5), thrash: circle(5),
  hightide: self(box(0, 60, THIN, 2)), stormsurge: circle(6), cove: circle(4.6), reckoning: self(box(8, 42, 21)),
  suspension: circle(7),
  undercut: self(box(0, 34.875, 6)), killcontract: self(box(0, 36, 15)),
  cloudburst: circle(3.35),
  fragment: circle(4, 1), zeropoint: circle(15), nullcmd: self(circle(42.5)),
  // The turret sees further, but beyond 35 m it does its lowest damage.
  nanoswarm: circle(4.5), alarmbot: self(circle(5.5)), turret: self({ kind: "cone", r: 35, angle: 100 }), lockdown: self(circle(32.5)),
  mpulse: circle(5.5), waveform: circle(4.72), bassquake: self({ kind: "cone", r: 40, angle: 60 }),
  relaybolt: circle(5), fastlane: self(box(-1.5, 45, 3.5)),
  paranoia: self(box(0, 25, 8.6)), darkcover: circle(4.1),
  blaze: self(box(0, 21, THIN, 1)), hothands: circle(4.5),
  blastpack: circle(5, 2), paintshells: circle(5.5, 2.5), boombot: circle(6, 2), showstopper: circle(7, 4),
  barrierorb: box(-0.75, 0.75, 10.4),
  trailblazer: circle(3.5), regrowth: self(circle(18)),
  shockbolt: circle(4, 1.5), reconbolt: recon(30, 2.5), huntersfury: self(box(1.5, 67.5, 3.52)),
  guidedsalvo: circle(4.5, 2.5), specialdelivery: circle(5.25, 1.25), armageddon: box(0, 32, 12), stealthdrone: recon(16, 2),
  interceptor: self(circle(18)), crosscut: circle(30), chokehold: circle(6.58),
  poisoncloud: circle(4.5), toxicscreen: self(box(0, 60, THIN, 2)), snakebite: circle(4.5), viperspit: circle(9),
  shear: box(0, 12, 1, 1), razorvine: circle(6.25), steelgarden: self(circle(28)),
  saturate: circle(6), convergentpaths: self(box(3, 39, 13.5)),
};
const slug = (id: string) => id.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Takes the ids of the match data ("nebula-dissipate") as well as our own ("nebula"). */
export const areaOf = (ability?: string): Area | undefined => { const id = slug(ability ?? ""); return AREAS[id === "nebuladissipate" ? "nebula" : id]; };
/** Whether turning it changes what it covers. */
export const turns = (a?: Area) => !!a && a.kind !== "circle" && a.kind !== "sight";
/** Whether it only shows while it is selected. */
export const brief = (a: Area) => a.kind === "sight" && a.does !== "revealed";
/** Used twice a round or more, and without an area to adjust, so the next one is most likely the same again. From the same wiki pages. */
const REPEATS = new Set(["devour", "dismiss", "gatecrash", "prowler", "shroudedstep", "sloworb"]);
export const repeats = (ability: string) => REPEATS.has(slug(ability));
/** Our own ids have no dashes, the match data's do. Used for plans saved before habits were marked. */
export const isHabit = (ability: string) => ability !== slug(ability);

const m = (n: number) => `${+n.toFixed(1)} m`;
export function sizeOf(a: Area, len?: number) {
  if (a.kind === "circle") return `${+a.r.toFixed(2)} m radius`;
  if (a.kind === "cone") return `${a.angle}° cone, ${m(a.r)} long`;
  if (a.kind === "cross") return `Four walls, ${m(a.r)} each`;
  if (a.kind === "sight") return a.r ? `line of sight, up to ${m(a.r)}` : "line of sight";
  if (a.to - a.from > 200) return "Crosses the whole map";
  const long = len ?? a.to - a.from;
  return a.wide <= 1 ? `${m(long)} long` : a.from < 0 && a.wide > long ? `${m(a.wide)} wide` : `${m(long)} long, ${m(a.wide)} wide`;
}
