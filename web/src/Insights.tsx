import { useState } from "react";
import type { Scope, Send } from "./App";
import { type Card, type Meta, useApi } from "./api";
import { Evidence, MapView, SIDES, Status } from "./ui";

export default function Insights({ meta, scope, send, open }: { meta: Meta; scope: Scope; send: Send; open: (p: Partial<Scope>, tab: string) => void }) {
  const { data, error, loading } = useApi<{ team: string; self: boolean; cards: Card[] }>("insights", scope);
  const [picked, pick] = useState<string>();
  const cards = data?.cards ?? [];
  const card = cards.find((c) => c.id === picked) ?? cards[0];
  if (!card) return <Status loading={loading} error={error} empty="No habit shows up often enough with these filters. Try more maps, both sides or a longer period." />;
  const at = card.spot ? [card.spot.u, card.spot.v] : card.at!;
  const where = (c: Card) => `${meta.maps[c.map].name}, ${SIDES[c.side].toLowerCase()}`;
  const claim = `${card.title}: ${card.rate.k}/${card.rate.n} ${card.unit ?? "rounds"}`;
  return (
    <div className={`split ${loading ? "busy" : ""}`}>
      <ol className="cards">
        {cards.map((c) => (
          <li key={c.id}>
            <button aria-pressed={c === card} onClick={() => pick(c.id)}>
              <strong className="big">{c.rate.pct}%</strong>
              <span><b>{c.title}</b><small>{where(c)}</small><small>{c.rate.k} of {c.rate.n} {c.unit ?? "rounds"}{c.league != null && `, all teams ${c.league}%`}</small></span>
            </button>
          </li>
        ))}
      </ol>
      <article className="detail">
        <MapView map={meta.maps[card.map]}>
          <circle className="pulse" cx={at[0] * 1000} cy={at[1] * 1000} r="44" />
          <Pin u={at[0]} v={at[1]} img={card.spot?.img} aim={card.spot?.aim} hot />
        </MapView>
        <div>
          <h2>{card.title}</h2>
          <p className="where">{where(card)}</p>
          <Evidence level={card.strength} />
          <dl>
            <div><dt>How often</dt><dd>{card.rate.k} of {card.rate.n} {card.unit ?? "rounds"} ({card.rate.pct}%), over {card.maps} maps</dd></div>
            {card.league != null && <div><dt>All teams</dt><dd>{card.league}% with the same agent, map and side</dd></div>}
            {card.spot && <div><dt>Who</dt><dd>{card.spot.players.slice(0, 3).map((p) => `${p.name} (${p.n})`).join(", ")}</dd></div>}
            {card.spot && <div><dt>When</dt><dd>{card.spot.when.filter((w) => w.n).map((w) => `${w.id === "Setup" ? "Before the round" : w.id}: ${w.n}`).join(", ")}</dd></div>}
            {card.forward?.n ? <div><dt>Stance, 0-20s</dt><dd>Forward in {card.forward.k} of {card.forward.n} rounds</dd></div> : null}
          </dl>
          <section className="counter">
            <h3>{data!.self ? "How to be less predictable" : "Suggested answer"}</h3>
            <p>{card.counter.text}</p>
            <p className="proof">{card.counter.evidence}</p>
          </section>
          <div className="actions">
            <button className="primary" onClick={() => send(card.spot ?? { u: at[0], v: at[1] }, card.map, card.side, `${claim}. ${card.counter.text}`)}>Plan on the board</button>
            <button onClick={() => open({ map: card.map, side: card.side }, card.kind === "operator" ? "operator" : "utility")}>See all {card.kind === "operator" ? "Operator holds" : "utility"} here</button>
          </div>
        </div>
      </article>
    </div>
  );
}

export function Pin({ u, v, img, aim, hot, r = 20 }: { u: number; v: number; img?: string | null; aim?: number | null; hot?: boolean; r?: number }) {
  return (
    <g transform={`translate(${u * 1000} ${v * 1000})`} className={hot ? "pin hot" : "pin"}>
      {aim != null && <path d={`M${r + 2} -8 L${r + 20} 0 L${r + 2} 8 Z`} transform={`rotate(${aim})`} />}
      <circle r={r} />
      {img ? <image href={img} x={-r * 0.7} y={-r * 0.7} width={r * 1.4} height={r * 1.4} /> : <circle className="dot" r={r / 3} />}
    </g>
  );
}
