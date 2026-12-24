import { flushSync } from "react-dom";

/** The coach asked their system for less movement. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A picture that is on both pages, by the name styles.css gives it in the header. */
type Shared = "logo" | "scene";
let latest: ViewTransition | undefined;

/** Resolves once no page is moving. Answers from the server wait for it, because drawing them halfway makes the movement stutter. */
export const settled = async () => { while (latest) await latest.finished.catch(() => {}); };

/** Every step between pages goes through here. `from` is the picture that grows into the next page's header, and `land` finds the one the header's picture goes back to. */
function move(way: "back" | "on", change: () => void, as?: Shared, from?: HTMLElement | null, land?: () => HTMLElement | null) {
  const arrive = () => {
    flushSync(change);
    const place = land?.() ?? null;
    place?.scrollIntoView({ block: "nearest" });
    place?.focus({ preventScroll: true });
    return place;
  };
  if (still() || !document.startViewTransition) return void arrive();
  const root = document.documentElement;
  let place: HTMLElement | null = null, picture: HTMLElement | null | undefined;
  if (from && as) from.style.viewTransitionName = as;
  root.dataset.way = way;
  const step = latest = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = "";
    place = arrive();
    picture = place?.querySelector<HTMLElement>("img, svg");
    if (picture && as) picture.style.viewTransitionName = as;
  });
  // Pressing something else halfway cuts the movement short, which is fine.
  step.ready.catch(() => {});
  step.finished.catch(() => {}).then(() => {
    // Two pictures can't share a name, so this one gives it back before another is picked.
    if (picture) picture.style.viewTransitionName = "";
    if (latest === step) { latest = undefined; delete root.dataset.way; }
    place?.animate([{ boxShadow: "0 0 0 4px #fff" }, { boxShadow: "0 0 0 4px #fff0" }], { duration: 1100, easing: "ease-in" });
  });
}

/** The picture that was pressed grows into the next page's header. */
export const morph = (from: HTMLElement, as: Shared, change: () => void) => move("on", change, as, from.querySelector<HTMLElement>("img, svg"));

/** To another page. With `to`, the header's picture goes back to that team's tile or that map's card. */
export const travel = (way: "back" | "on", change: () => void, to?: { team?: string; map?: string }) =>
  move(way, change, to?.map ? "scene" : "logo", null, () => {
    const at = to?.map ? `[data-map="${CSS.escape(to.map)}"]` : to?.team && `[data-team="${CSS.escape(to.team)}"]`;
    return at ? document.querySelector<HTMLElement>(at) : null;
  });
