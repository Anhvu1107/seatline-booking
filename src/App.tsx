import type { Props } from "./main";

import { useState } from "react";
import {
  Tickets,
  ArrowRight,
  Armchair,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { seats, rows, price, best, taken, report } from "./domain";
export default function App({ state, send }: Props) {
  const [pick, set] = useState<string[]>(["F6", "F7"]);
  const [count, group] = useState(2);
  const unavailable = taken(state);
  const selected = pick.filter((id) => !unavailable.has(id));
  const options = best(state, count);
  return (
    <main className="stack">
      <header className="spread">
        <div className="brand">
          <Tickets />
          Seatline
        </div>
        <span className="kicker">Atlas cinema &nbsp; / &nbsp; Hall 04</span>
      </header>
      <div className="spread intro">
        <div>
          <small className="kicker">01 &nbsp; / &nbsp; Seat selection</small>
          <h1>Choose your seats</h1>
        </div>
        <div className="row">
          <select
            aria-label="Group size"
            value={count}
            onChange={(e) => group(+e.target.value)}
          >
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "person" : "people"}
              </option>
            ))}
          </select>
          <button disabled={!options.length} onClick={() => set(options)}>
            <Sparkles />
            {options.length ? "Best available" : "No adjacent seats"}
          </button>
        </div>
      </div>
      <div className="layout">
        <section className="panel hall">
          <div className="screen">SCREEN</div>
          {rows.map((r, i) => (
            <div className="seatrow" key={r}>
              <small>{r}</small>
              {seats.slice(i * 12, i * 12 + 12).map((id) => (
                <button
                  key={id}
                  aria-label={"Seat " + id + " $" + price(id)}
                  aria-pressed={selected.includes(id)}
                  className={"seat " + (price(id) > 12 ? "prime" : "")}
                  disabled={
                    unavailable.has(id) ||
                    (!selected.includes(id) && selected.length >= 6)
                  }
                  onClick={() =>
                    set(
                      selected.includes(id)
                        ? selected.filter((x) => x !== id)
                        : [...selected, id],
                    )
                  }
                >
                  {id.slice(1)}
                </button>
              ))}
              <small>{r}</small>
            </div>
          ))}
          <div className="legend row">
            {["Standard · $12", "Prime · $18", "Selected", "Booked"].map(
              (name, i) => (
                <small key={name}>
                  <i className={["", "prime", "green", "disabled"][i]} />
                  {name}
                </small>
              ),
            )}
          </div>
        </section>
        <aside className="panel stack ticket">
          <div className="poster">
            <span>ORBITAL</span>
            <small>A film by R. Sol</small>
          </div>
          <div>
            <h2>Orbital</h2>
            <small>Sci-fi &nbsp;•&nbsp; 2h 08m &nbsp;•&nbsp; Dolby Atmos</small>
          </div>
          <hr />
          <div className="spread">
            <small>Showtime</small>
            <b>Fri 18 Dec · 19:30</b>
          </div>
          <div className="spread">
            <small>Seats ({selected.length}/6)</small>
            <b>{selected.join(", ") || "Choose a seat"}</b>
          </div>
          <hr />
          <div className="spread">
            <b>Total</b>
            <h2>${selected.reduce((s, id) => s + price(id), 0)}.00</h2>
          </div>
          <button
            className="primary"
            disabled={!selected.length}
            onClick={async () => {
              if (await send({ type: "reserve", seats: selected })) set([]);
            }}
          >
            Reserve seats <ArrowRight />
          </button>
          <small className="row">
            <Armchair size={16} />
            {report(state).available} open seats · No payment
          </small>
        </aside>
      </div>
      {state.orders.map((o) => (
        <section key={o.id} className="panel spread">
          <b className="row">
            <CheckCircle2 />
            Confirmed · {o.id}
          </b>
          <span>
            {o.seats.join(", ")} · ${o.total}
          </span>
          <button onClick={() => send({ type: "cancel", id: o.id })}>
            Cancel booking
          </button>
        </section>
      ))}
    </main>
  );
}
