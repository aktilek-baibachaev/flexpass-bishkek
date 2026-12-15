// «Как это работает»: 4 шага от данных до цены визита
const STEPS = [
  ["Посещения и погода", "История загрузки зала по часам и погода Бишкека (Open-Meteo)."],
  ["Прогноз на каждый час", "LightGBM учится на часе, дне недели, прошлых неделях и погоде."],
  ["Цена по правилу", "Пусто (≤ 30%) — минимальная цена зала, час пик (≥ 85%) — максимальная, ≥ 95% — продажа закрыта."],
  ["Выбор", "Клиент выбирает дешёвый час, зал заполняет пустые часы."],
];

export default function HowItWorks() {
  return (
    <section className="section">
      <h2>Как это работает</h2>
      <div className="steps" style={{ marginTop: 16 }}>
        {STEPS.map(([title, text], i) => (
          <div key={title} className="card step-card">
            <div className="n">{i + 1}</div>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
