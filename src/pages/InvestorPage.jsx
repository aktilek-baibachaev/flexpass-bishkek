// Страница «Инвесторам»: рынок, оценка его размера и цифры платформы.
// У каждой цифры — метка: «проверено» (открытый источник, ссылка рядом), «оценка» (допущение команды,
// формула показана) или «смоделировано» (демо-данные, не реальные клиенты). Реальную статистику не выдумываем.
// Сервер: /api/investor (из базы). Без сервера — снимок базы data/investor.json (python backend/manage.py export-static).
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import { useLoad } from "../hooks/useSiteData.js";
import { IS_SERVER, api } from "../lib/api.js";
import { loadJSON } from "../lib/data.js";
import { som, shortDate } from "../lib/format.js";

const KIND = {
  verified: ["проверено", "green"],
  estimated: ["оценка", "yellow"],
  synthetic: ["смоделировано", "grey"],
};
const loadInvestor = () => (IS_SERVER ? api("/api/investor") : loadJSON("investor.json"));

const num = (n, digits = 0) => Number(n).toLocaleString("ru-RU", { maximumFractionDigits: digits });
const mln = (n) => `${num(n / 1e6, 1)} млн сом`;
const pctText = (x) => `${num(x * 100, 1)}%`;
const fullDate = (iso) => (iso ? `${shortDate(iso)}.${iso.slice(0, 4)}` : "");

function Badge({ kind }) {
  const [text, color] = KIND[kind];
  return <span className={`badge ${color}`}>{text}</span>;
}

// Значение метрики: число с единицей или текст
function valueOf(m) {
  if (m.value_text) return m.value_text;
  if (m.value === null || m.value === undefined) return "—";
  if (m.unit === "доля") return pctText(m.value);
  if (m.unit === "сом") return som(m.value);
  return `${num(m.value, 2)}${m.unit ? ` ${m.unit}` : ""}`;
}

function MetricCard({ m }) {
  return (
    <div className="card metric-card">
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <span className="muted small">{m.label}</span><Badge kind={m.kind} />
      </div>
      <div className="value">{valueOf(m)}</div>
      {m.note && <div className="muted small">{m.note}</div>}
      <div className="small muted">
        {m.source_url ? <a href={m.source_url} target="_blank" rel="noopener noreferrer">{m.source}</a> : m.source}
        {m.as_of ? ` · на ${fullDate(m.as_of)}` : ""}
      </div>
    </div>
  );
}

function Scenarios({ data }) {
  const metric = (key) => data.metrics.find((m) => m.key === key);
  const usd = metric("usd_rate");
  const pop = metric("population_bishkek");
  const price = metric("monthly_price_median");
  const flex = metric("flexible_share");
  if (!data.scenarios.length) return null;
  return (
    <section className="section">
      <h2>Сколько стоит рынок абонементов Бишкека <Badge kind="estimated" /></h2>
      <p className="section-note">
        {`Формула: жители (${num(pop.value)}, проверено) × доля с абонементом (оценка) × медиана месячного абонемента (${som(price.value)}, проверено) × 12 месяцев. `}
        {flex && `Наш сегмент — те, кто ходит нерегулярно или хочет разные залы: ${pctText(flex.value)} рынка (оценка). `}
        Это оценка, не факт: доли проверим опросом.
      </p>
      <div className="table-wrap">
        <table className="metrics compact">
          <thead>
            <tr><th>Сценарий</th><th>Доля с абонементом</th><th>Людей</th><th>Рынок в год</th><th>Наш сегмент в год</th></tr>
          </thead>
          <tbody>
            {data.scenarios.map((s) => (
              <tr key={s.name}>
                <td>{s.name}</td><td>{pctText(s.penetration)}</td><td>{num(s.members)}</td>
                <td>{mln(s.market_year_som)}{usd ? ` ≈ $${num(s.market_year_som / usd.value / 1e6, 1)} млн` : ""}</td>
                <td>{s.flexible_year_som ? mln(s.flexible_year_som) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {usd && <p className="muted small" style={{ marginTop: 8 }}>{`Доллары — по курсу НБКР ${num(usd.value, 2)} сом на ${fullDate(usd.as_of)}.`}</p>}
    </section>
  );
}

function Platform({ p, realVisits }) {
  const rows = [
    ["Залов в демо", num(p.gyms)],
    ["Броней", num(p.bookings)],
    ["Визитов «пришёл»", num(p.visits)],
    ["Клиенты заплатили (GMV)", som(p.gmv_som)],
    ["Комиссия FlexPass", som(p.commission_som)],
    ["Выплаты залам", som(p.gym_payouts_som)],
    ["Средняя цена визита", som(p.avg_visit_price)],
    ["Визиты в 11:00–17:00", p.day_share === null ? "—" : pctText(p.day_share)],
    ["Неявки", p.no_show_rate === null ? "—" : pctText(p.no_show_rate)],
    ["Отмены", p.cancel_rate === null ? "—" : pctText(p.cancel_rate)],
  ];
  return (
    <section className="section">
      <h2>Платформа: последние 4 недели <Badge kind={p.kind === "synthetic" ? "synthetic" : "verified"} /></h2>
      <p className="section-note">
        {`${fullDate(p.period.from)} – ${fullDate(p.period.to)}. `}
        {p.kind === "synthetic"
          ? "Все брони — синтетическая история 8 демо-залов: спрос сгенерирован моделью с допущениями (backend/app/seed.py), цены — по формуле сервиса. Это не реальные клиенты."
          : "Есть реальные брони пилота вместе с синтетической историей демо-залов."}
        {` Реальных визитов с отметкой «пришёл»: ${num(realVisits)}.`}
      </p>
      <div className="table-wrap">
        <table className="metrics compact">
          <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td><b>{v}</b></td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

export default function InvestorPage() {
  const { data, error } = useLoad("investor", loadInvestor);
  const banner = { text: "Инвесторам: у каждой цифры метка — проверено, оценка или смоделировано" };
  if (error) {
    return <Layout banner={banner} active="investor" title="FlexPass — инвесторам"><main className="container"><FatalError error={error} /></main></Layout>;
  }
  const section = (name) => (data ? data.metrics.filter((m) => m.section === name) : []);
  return (
    <Layout banner={banner} active="investor" title="FlexPass — инвесторам">
      <main className="container">
        <h1 style={{ marginTop: 16 }}>Инвесторам</h1>
        {data && (
          <>
            <div className="card">
              <div className="row" style={{ flexWrap: "wrap", gap: 12 }}>
                {Object.entries(data.legend).map(([kind, text]) => (
                  <span key={kind} className="small"><Badge kind={kind} /> {text}</span>
                ))}
              </div>
              <p className="muted small" style={{ marginTop: 8 }}>
                {IS_SERVER ? `Данные из базы FlexPass на ${fullDate(data.as_of)}.` : `Снимок базы FlexPass на ${fullDate(data.as_of)} (без сервера сайт показывает сохранённую копию).`}
              </p>
            </div>

            <section className="section">
              <h2>Рынок</h2>
              <div className="metric-grid">{section("market").map((m) => <MetricCard key={m.key} m={m} />)}</div>
            </section>

            <Scenarios data={data} />

            <section className="section">
              <h2>Допущения</h2>
              <div className="metric-grid">{section("estimates").map((m) => <MetricCard key={m.key} m={m} />)}</div>
            </section>

            <Platform p={data.platform} realVisits={data.real_visits} />

            {section("simulation").length > 0 && (
              <section className="section">
                <h2>Симуляция модели</h2>
                <p className="section-note">Условные клиенты и залы: проверяем, что цена по загрузке переносит визиты в пустые часы. Подробно — на странице AI.</p>
                <div className="metric-grid">{section("simulation").map((m) => <MetricCard key={m.key} m={m} />)}</div>
              </section>
            )}
          </>
        )}
      </main>
    </Layout>
  );
}
