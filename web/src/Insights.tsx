import { useMemo, useState } from "react";
import { type Card, type Habits, type Strength, type Team, useApi } from "./api";
import MapStage from "./MapStage";
import type { Screen } from "./Scout";
import { AddToPlan, Lasts, More, NotExact, pct, Pin, Row, SIDES, Status, Wall } from "./ui";

const FIRST = 5;

export default function Insights({ meta, route, go, scope, send, us }: Screen & { us?: Team }) {
  const { habit } = route;
  const { data, error, loading, retry } = useApi<Habits>("insights", { ...scope, us: us?.id });
  const [lit, light] = useState<string>();
  const [all, setAll] = useState(false);
  const cards = useMemo(() => {
    const list = data?.cards ?? [];
    // Coming from the match summary, the chosen habit may be further down the list.
    return list.slice(0, all || list.findIndex((c) => c.id === habit) >= FIRST ? undefined : FIRST);
  }, [data, all, habit]);
  const at = (c: Card): [number, number] => (c.spot ? [c.spot.u, c.spot.v] : c.at!);
  const avoid = useMemo(() => cards.map(at), [cards]);
  // Nothing in the address yet: start on the clearest habit. "none": the coach closed them all.
  const open = (id: string) => go({ habit: id });
  const picked = habit === "none" ? -1 : Math.max(0, cards.findIndex((c) => c.id === habit));
  const card = cards[picked] as Card | undefined;
  const loose = (c: Card) => (c.spot ?? c.pins[0])?.exact === false;
  const tag = (c: Card, text: string) => (c.spot && loose(c) ? `Cast from ${text}` : text);
  const raised = cards.find((c) => c.id === lit);
  const pin = (key: string, c: Card, props: object) => <Pin key={key} u={at(c)[0]} v={at(c)[1]} img={c.spot?.img ?? c.pins[0]?.img} aim={c.spot?.wall ? null : c.spot?.aim} loose={loose(c)} by={c.spot ? meta.agents[c.spot.agent]?.img : undefined} n={cards.indexOf(c) + 1} {...props} />;
  const side = SIDES[route.side].toLowerCase();
  const step = (by: number) => open(cards[(picked + by + cards.length) % cards.length].id);
  const narrowed = route.since || route.until || route.event || route.patch || route.comp;
  return (
    <div className="work">
      <MapStage map={meta.maps[route.map]} avoid={avoid} tagged={[card?.zone, raised?.zone]} focus={data && (card ? at(card) : null)} toolbar={<NotExact of={[...cards.flatMap((c) => c.spot ?? c.pins[0] ?? []), ...(card?.pins.slice(1) ?? [])]} />} caption={card && <>
        <button onClick={() => step(-1)} aria-label="Previous habit">←</button>
        <p><b>{picked + 1}. {card.title}</b><br />{pct(card.rate)} of rounds, other teams {card.others}%. {card.answer}</p>
        <button onClick={() => step(1)} aria-label="Next habit">→</button>
      </>}>
        <Wall of={card?.spot} every />
        {raised !== card && <Wall of={raised?.spot} />}
        {card?.pins.slice(1).map((s) => <Pin key={s.name} u={s.u} v={s.v} img={s.img} aim={s.aim} loose={!s.exact} tag={s.name} size={13} />)}
        {cards.map((c, i) => pin(c.id, c, { dim: !!card && c !== card, label: `${i + 1}. ${c.title}`, onClick: () => open(c.id), onHover: (on: boolean) => light(on ? c.id : undefined) }))}
        {card && pin("open", card, { hot: true, tag: card.pins[0]?.name ?? tag(card, card.zone) })}
        {raised && raised !== card && pin("lit", raised, { lit: true, tag: tag(raised, `${raised.zone} ${pct(raised.rate)}`) })}
      </MapStage>
      <section className={`panel ${loading ? "busy" : ""}`}>
        <h2>What sets {data?.self ? "us" : "them"} apart on {side}</h2>
        {!cards.length ? <Status loading={loading} error={error} retry={retry} empty={<><p>Nothing stands out. In these matches {data?.self ? "we" : "they"} play {side} here much like other teams do.</p>{narrowed && <button onClick={() => go({ since: "", until: "", event: "", patch: "", comp: "" })}>Use all matches</button>}</>} /> : <>
          <p className="note tight">What {data?.self ? "we" : "they"} do more than other teams, biggest difference first.</p>
          <ol className="items">{cards.map((c, i) => (
            <Row key={c.id} open={i === picked} lit={c.id === lit} onHover={(on) => light(on ? c.id : undefined)} onToggle={() => open(i === picked ? "none" : c.id)} lead={<em>{i + 1}</em>} title={c.title} rate={c.rate} others={c.others} art={c.spot ? meta.agents[c.spot.agent]?.portrait : undefined}>
              <div className="counter"><h3>{data!.self ? "How to be less predictable" : "Suggested answer"}</h3><p>{c.answer}</p></div>
              {loose(c) && <p className="notexact"><b>Not the actual location.</b> The map shows where the player stood. The match data doesn't record where this ends up.</p>}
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
              <AddToPlan onClick={() => send(c.spot ?? { u: at(c)[0], v: at(c)[1] }, `${c.title}: ${c.rate.k}/${c.rate.n} ${c.unit}, other teams ${c.others}%. ${c.answer}`)} />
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
