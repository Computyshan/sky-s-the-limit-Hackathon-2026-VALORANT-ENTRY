import { useMemo, useState } from "react";
import { type Card, type Habits, type Strength, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { Lasts, More, pct, Pin, Row, SIDES, Status } from "./ui";

const FIRST = 5;

export default function Insights({ meta, route, go, send }: Screen) {
  const { tab: _, habit, maps: __, ...scope } = route;
  const { data, error, loading } = useApi<Habits>("insights", scope);
  const [open, setOpen] = useState<string | null | undefined>(habit || undefined);
  const [all, setAll] = useState(false);
  const cards = useMemo(() => {
    const list = data?.cards ?? [];
    // Coming from the match summary, the chosen habit may be further down the list.
    return list.slice(0, all || list.findIndex((c) => c.id === habit) >= FIRST ? undefined : FIRST);
  }, [data, all, habit]);
  const at = (c: Card): [number, number] => (c.spot ? [c.spot.u, c.spot.v] : c.at!);
  const avoid = useMemo(() => cards.map(at), [cards]);
  // undefined: nothing chosen yet, so start on the clearest habit. null: the coach closed them all.
  const picked = open === null ? -1 : Math.max(0, cards.findIndex((c) => c.id === open));
  const card = cards[picked] as Card | undefined;
  const side = SIDES[route.side].toLowerCase();
  const step = (by: number) => setOpen(cards[(picked + by + cards.length) % cards.length].id);
  const narrowed = route.since || route.until || route.event || route.patch || route.comp;
  return (
    <div className="work">
      <MapStage map={meta.maps[route.map]} avoid={avoid} tagged={card?.zone} caption={card && <>
        <button onClick={() => step(-1)} aria-label="Previous habit">←</button>
        <p><b>{picked + 1}. {card.title}</b><br />{pct(card.rate)} of rounds, other teams {card.others}%. {card.answer}</p>
        <button onClick={() => step(1)} aria-label="Next habit">→</button>
      </>}>
        {card?.pins.slice(1).map((s) => <Pin key={s.name} u={s.u} v={s.v} img={s.img} aim={s.aim} tag={s.name} size={13} />)}
        {cards.map((c, i) => [c, i] as const).sort(([, a], [, b]) => Number(a === picked) - Number(b === picked)).map(([c, i]) => (
          <Pin key={c.id} u={at(c)[0]} v={at(c)[1]} img={c.spot?.img ?? c.pins[0]?.img} aim={c.spot?.aim} n={i + 1} hot={i === picked} dim={!!card && i !== picked} tag={i === picked ? c.pins[0]?.name ?? c.zone : undefined}
            label={`${i + 1}. ${c.title}`} onClick={() => setOpen(c.id)} />
        ))}
      </MapStage>
      <section className={`panel ${loading ? "busy" : ""}`}>
        <h2>What sets {data?.self ? "us" : "them"} apart on {side}</h2>
        {!cards.length ? <Status loading={loading} error={error} empty={<><p>Nothing stands out. In these matches {data?.self ? "we" : "they"} play {side} here much like other teams do.</p>{narrowed && <button onClick={() => go({ since: "", until: "", event: "", patch: "", comp: "" })}>Use all matches</button>}</>} /> : <>
          <p className="note tight">What {data?.self ? "we" : "they"} do more than other teams, biggest difference first.</p>
          <ol className="items">{cards.map((c, i) => (
            <Row key={c.id} open={i === picked} onToggle={() => setOpen(i === picked ? null : c.id)} lead={<em>{i + 1}</em>} title={c.title} rate={c.rate} against={`others ${c.others}%`}>
              <div className="counter"><h3>{data!.self ? "How to be less predictable" : "Suggested answer"}</h3><p>{c.answer}</p></div>
              <Lasting level={c.level} test={data!.lasting[c.level]} />
              <More name="Show the numbers">
                <dl>
                  <div><dt>Counted</dt><dd>{c.rate.k} of {c.rate.n} {c.unit}</dd></div>
                  <div><dt>Seen on</dt><dd>{c.maps} of {c.of} maps</dd></div>
                  <div><dt>Next match</dt><dd>Expect it in about {c.expect}% of rounds. Small samples run high, so this is pulled toward other teams.</dd></div>
                  {c.spot && <div><dt>Who</dt><dd>{c.spot.players.slice(0, 3).map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>}
                  {c.notes.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
                </dl>
              </More>
              <div className="actions">
                <button className="primary" onClick={() => send(c.spot ?? { u: at(c)[0], v: at(c)[1] }, c.map, c.side, `${c.title}: ${c.rate.k}/${c.rate.n} ${c.unit}, other teams ${c.others}%. ${c.answer}`)}>Add to plan board</button>
              </div>
            </Row>
          ))}</ol>
          {cards.length < data!.cards.length && <button onClick={() => setAll(true)}>Show {data!.cards.length - FIRST} more</button>}
        </>}
      </section>
    </div>
  );
}

/** How often habits this clear were still there in later matches, from pipeline/backtest.py. */
function Lasting({ level, test }: { level: Strength; test?: { n: number; lasted: number } }) {
  return (
    <p className="lasting">
      <Lasts level={level} />
      {test && <small>We checked {test.n.toLocaleString()} habits this clear against later matches. {Math.round(test.lasted * 100)}% were still there.</small>}
    </p>
  );
}
