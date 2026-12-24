import { useCallback, useEffect, useState } from "react";
import { type Team, useApi } from "./api";

type Clip = { url: string; video: boolean; credit: string };

const PHOTO_MS = 6000;
const VIDEO_MS = 12000;

/** A slideshow of the team's own photos and clips, behind the banner. Nothing is drawn for a team without any. See broll/README.md. */
export default function Broll({ team }: { team: Team }) {
  const { data } = useApi<{ clips: Clip[] }>("broll", { team: team.id });
  const [step, setStep] = useState(0);
  const [broken, setBroken] = useState<string[]>([]);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const clips = (data?.clips ?? []).filter((c) => !broken.includes(c.url));
  const at = (n: number) => clips[n % clips.length];
  const current = clips.length ? at(step) : undefined;
  const several = clips.length > 1;
  const next = useCallback(() => setStep((s) => s + 1), []);

  useEffect(() => {
    if (!current || !several || paused) return;
    const timer = setTimeout(next, current.video ? VIDEO_MS : PHOTO_MS);
    return () => clearTimeout(timer);
  }, [step, current?.url, several, paused, next]);

  if (!current) return null;
  // The one before stays underneath, so the new one fades in over it.
  const shown = several && step ? [step - 1, step] : [step];
  return <>
    <div className={paused ? "broll paused" : "broll"} aria-hidden="true">
      {shown.map((n) => {
        const clip = at(n);
        const fail = () => setBroken((b) => [...b, clip.url]);
        return clip.video
          ? <video key={n} src={clip.url} muted playsInline loop={!several} onError={fail} onEnded={n === step ? next : undefined}
              ref={(v) => { if (!v) return; v.muted = true; if (paused) v.pause(); else v.play().catch(() => {}); }} />
          : <img key={n} src={clip.url} alt="" onError={fail} />;
      })}
    </div>
    <div className="brollbar">
      {current.credit && <span>{current.credit}</span>}
      <button onClick={() => setPaused(!paused)}>{paused ? "Play" : "Pause"}</button>
      {several && <button onClick={next}>Next</button>}
    </div>
  </>;
}
