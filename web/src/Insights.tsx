import { useMemo, useState } from "react";
import { type Card, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { Evidence, More, pct, Pin, Row, SIDES, Status } from "./ui";

const FIRST = 5;

export default function Insights({ meta, route, go, send }: Screen) {
  const { tab: _, ...scope } = route;
  const { data, error, loading } = useApi<{ team: string; self: boolean; cards: Card[] }>("insights", scope);
  const [open, setOpen] = useState<string | null>();
  const [all, setAll] = useState(false);
  // The server ranks by how telling a habit is. Within the ones on screen, the most frequent comes first.
  const cards = useMemo(() => {
    const often = (list: Card[]) => [...list].sort((a, b) => (b.rate.pct ?? 0) - (a.rate.pct ?? 0));
    return [...often(data?.cards.slice(0, FIRST) ?? []), ...(all ? often(data?.cards.slice(FIRST) ?? []) : [])];
  }, [data, all]);
  const at = (c: Card): [number, number] => (c.spot ? [c.spot.u, c.spot.v] : c.at!);
  const avoid = useMemo(() => cards.map(at), [cards]);
  // undefined: nothing chosen yet, so start on the strongest habit. null: the coach closed them all.
  const picked = open === null ? -1 : Math.max(0, cards.findIndex((c) => c.id === open));
  const card = cards[picked] as Card | undefined;
  const side = SIDES[route.side].toLowerCase();
  const step = (by: number) => setOpen(cards[(picked + by + cards.length) % cards.length].id);
  const unit = (c: Card) => c.unit ?? "rounds";
  return (
    <div className="work">
      <MapStage map={meta.maps[route.map]} avoid={avoid} tagged={card?.zone} caption={card && <>
        <button onClick={() => step(-1)} aria-label="Previous habit">←</button>
        <p><b>{picked + 1}. {card.title}</b><br />{card.rate.k} of {card.rate.n} {unit(card)} ({pct(card.rate)}). {card.counter.text}</p>
        <button onClick={() => step(1)} aria-label="Next habit">→</button>
      </>}>
        {[...cards].map((c, i) => [c, i] as const).sort(([, a], [, b]) => Number(a === picked) - Number(b === picked)).map(([c, i]) => (
          <Pin key={c.id} u={at(c)[0]} v={at(c)[1]} img={c.spot?.img ?? (c.weapon ? undefined : null)} aim={c.spot?.aim} n={i + 1} hot={i === picked} dim={!!card && i !== picked} tag={i === picked ? c.zone : undefined}
            label={`${i + 1}. ${c.title}`} onClick={() => setOpen(c.id)} />
        ))}
      </MapStage>
      <section className={`panel ${loading ? "busy" : ""}`}>
        <h2>{data?.self ? `What we repeat on ${side}` : `What they repeat on ${side}`}</h2>
        {!cards.length ? <Status loading={loading} error={error} empty={<><p>Nothing repeats often enough on {side} in these matches.</p>{(route.since || route.event || route.patch || route.comp) && <button onClick={() => go({ since: "", until: "", event: "", patch: "", comp: "" })}>Use all matches</button>}</>} /> : <>
          <ol className="items">{cards.map((c, i) => (
            <Row key={c.id} open={i === picked} onToggle={() => setOpen(i === picked ? null : c.id)} lead={<em>{i + 1}</em>} title={c.title} note={`${c.rate.k} of ${c.rate.n} ${unit(c)}`} rate={c.rate}>
              <div className="counter"><h3>{data!.self ? "How to be less predictable" : "Suggested answer"}</h3><p>{c.counter.text}</p></div>
              <Evidence level={c.strength} />
              <More name="Show the numbers">
                <dl>
                  {c.league != null && <div><dt>All teams</dt><dd>{c.league}% with the same agent, map and side</dd></div>}
                  <div><dt>Seen on</dt><dd>{c.maps} {c.maps === 1 ? "map" : "maps"}</dd></div>
                  {c.spot && <div><dt>Who</dt><dd>{c.spot.players.slice(0, 3).map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>}
                  {c.spot && <div><dt>When</dt><dd>{c.spot.when.filter((w) => w.n).map((w) => `${w.id === "Setup" ? "Before the round" : w.id}: ${w.n}`).join(", ")}</dd></div>}
                  {c.forward?.n ? <div><dt>Forward, 0-20s</dt><dd>{c.forward.k} of {c.forward.n} rounds</dd></div> : null}
                  <div><dt>Behind the answer</dt><dd>{c.counter.evidence}</dd></div>
                </dl>
              </More>
              <div className="actions">
                <button className="primary" onClick={() => send(c.spot ?? { u: at(c)[0], v: at(c)[1] }, c.map, c.side, `${c.title}: ${c.rate.k}/${c.rate.n} ${unit(c)}. ${c.counter.text}`)}>Add to plan board</button>
              </div>
            </Row>
          ))}</ol>
          {!all && data!.cards.length > FIRST && <button onClick={() => setAll(true)}>Show {data!.cards.length - FIRST} more</button>}
        </>}
      </section>
    </div>
  );
}
