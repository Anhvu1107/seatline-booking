import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  Ticket as Brand,
  Plus,
  Minus,
  Armchair,
  Clock3,
  ReceiptText,
} from "lucide-react";
import "@fontsource-variable/space-grotesk";
import "./landing.css";
import { best, initial, seats, taken, price } from "./domain";

const params = new URLSearchParams(location.search);
const vi = params.has("lang")
  ? params.get("lang") === "vi"
  : document.referrer.split("?")[0].endsWith("/vi.html") ||
    navigator.language.startsWith("vi");
const t = (en: string, vn: string) => (vi ? vn : en);
document.documentElement.lang = t("en", "vi");
const source = "https://github.com/Anhvu1107/seatline-booking";
const guide = source + "#run-locally";
const publicPage = import.meta.env.MODE === "overview";
const enter = publicPage ? guide : "./app.html";
const flip = () => {
  const url = new URL(location.href);
  url.searchParams.set("lang", vi ? "en" : "vi");
  location.assign(url);
};
const product = "Seatline";
const openText = t("Choose seats", "Chọn ghế");
function Action() {
  return (
    <a className="action" data-open href={enter}>
      {publicPage ? t("Run locally", "Hướng dẫn chạy") : openText}
      <ArrowRight size={19} />
    </a>
  );
}
const mark = (
  <a href="#start" className="wordmark">
    <Brand size={28} strokeWidth={2.25} />
    {product}
  </a>
);
function Header() {
  return (
    <header id="start">
      <nav className="wrap" aria-label={t("Main", "Điều hướng")}>
        {mark}
        <div className="links">
          <a href="#features">{t("Box office", "Tiện ích")}</a>
          <button
            className="lang"
            onClick={flip}
            aria-label={t("Tiếng Việt", "English")}
          >
            {t("VI", "EN")}
          </button>
          <a className="sign" href={publicPage ? source : enter}>
            {publicPage ? t("Source", "Mã nguồn") : t("Sign in", "Đăng nhập")}
            <ArrowUpRight size={16} />
          </a>
        </div>
      </nav>
    </header>
  );
}
function Foot() {
  return (
    <footer className="wrap">
      {mark}
      <span>
        {t("Interactive preview · Sample data", "Xem thử · Dữ liệu mẫu")}
      </span>
      <a href={source}>
        GitHub <ArrowUpRight size={15} />
      </a>
    </footer>
  );
}
const reserved = taken(initial);
function Landing() {
  const [party, setParty] = useState(3);
  const group = best(initial, party);
  return (
    <>
      <Header />
      <main>
        <section className="wrap show">
          <div className="title">
            <div className="kicker">
              <i />
              {t("Cinema reservations", "Đặt vé rạp phim")}
            </div>
            <h1>
              {t("Good seats.", "Ghế liền nhau.")}
              <br />
              <em>{t("Together.", "Vui cùng nhau.")}</em>
            </h1>
            <p>
              {t(
                "Find a row that fits your whole group. Pick a showtime, see the total and keep your tickets in one place.",
                "Tìm dãy ghế liền nhau cho cả nhóm. Chọn suất chiếu, xem tổng tiền và lưu vé để mở lại bất cứ lúc nào.",
              )}
            </p>
            <Action />
          </div>
          <figure>
            <div className="meta">
              <span>01 / {t("AUDITORIUM", "PHÒNG CHIẾU")}</span>
              <b>19:30</b>
            </div>
            <div className="auditorium">
              <div className="screen">{t("SCREEN", "MÀN HÌNH")}</div>
              <div className="seats" aria-hidden="true">
                {seats.map((id) => (
                  <i
                    key={id}
                    className={
                      reserved.has(id)
                        ? "sold"
                        : group.includes(id)
                          ? "lit"
                          : ""
                    }
                  />
                ))}
              </div>
            </div>
            <figcaption>
              <div className="step">
                <button
                  onClick={() => setParty(party - 1)}
                  disabled={party === 1}
                  aria-label={t("Fewer seats", "Bớt ghế")}
                >
                  <Minus size={16} />
                </button>
                <b>{party}</b>
                <button
                  data-try
                  onClick={() => setParty(party + 1)}
                  disabled={party === 6}
                  aria-label={t("More seats", "Thêm ghế")}
                >
                  <Plus size={16} />
                </button>
              </div>
              <div>
                <small>{t("Suggested seats", "Ghế gợi ý")}</small>
                <strong data-result aria-live="polite">
                  {group.join(" · ") || t("No block", "Hết chỗ")}
                </strong>
              </div>
              <b className="price">
                ${group.reduce((n, id) => n + price(id), 0)}
              </b>
            </figcaption>
          </figure>
        </section>
        <section className="wrap stub" id="features">
          <div>
            <Armchair />
            <h2>{t("Sit side by side", "Ghế liền nhau")}</h2>
            <p>
              {t(
                "Find up to six seats together without crossing an aisle.",
                "Tìm tối đa sáu ghế cạnh nhau, không bị ngăn bởi lối đi.",
              )}
            </p>
          </div>
          <div>
            <Clock3 />
            <h2>{t("Three showtimes", "Ba suất chiếu")}</h2>
            <p>
              {t(
                "Compare availability at 16:30, 19:30 and 22:30.",
                "So sánh ghế trống lúc 16:30, 19:30 và 22:30.",
              )}
            </p>
          </div>
          <div>
            <ReceiptText />
            <h2>{t("Keep your ticket", "Quản lý vé")}</h2>
            <p>
              {t(
                "Download a receipt or cancel a reservation by booking ID.",
                "Tải biên nhận hoặc hủy vé theo mã đặt chỗ.",
              )}
            </p>
          </div>
          <i aria-hidden="true" />
        </section>
      </main>
      <Foot />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
