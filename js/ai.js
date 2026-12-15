// Страница «AI»: откуда данные, метрики модели и простых методов, прогноз и факт, важность признаков.
import { loadJSON } from "./data.js";
import * as store from "./store.js";
import { esc, som, pct, setupPage, showFatal, chartAvailable, shortDate, COLORS, onThemeChange } from "./ui.js";

const FEATURE_RU = {
  hour: "час", day_of_week: "день недели", is_weekend: "выходной", gym_id: "зал",
  gym_type: "вид зала", gym_class: "класс зала", temperature: "температура",
  // короткие подписи, чтобы помещались на телефоне; «в тот же час» — в подписи под графиком
  precipitation: "осадки", lag_168: "неделю назад", lag_24: "вчера",
  mean_same_hour_4w: "среднее за 4 недели",
};

const $ = (id) => document.getElementById(id);
const pp = (v) => `${Number(v).toFixed(1).replace(".", ",")} п.п.`;  // 6 → «6,0 п.п.»
const period = (p) => `${shortDate(p[0])}–${shortDate(p[1])}.${p[1].slice(0, 4)}`;
const charts = {}; // графики страницы: при смене темы рисуем их заново

function renderKpis(m) {
  const better = Math.round((1 - m.mae_model_pp / m.mae_baseline_week_pp) * 100);
  const better4w = Math.round((1 - m.mae_model_pp / m.mae_baseline_4w_pp) * 100);
  $("kModel").textContent = pp(m.mae_model_pp);
  $("kModelSub").textContent = `≈ ${Math.round(m.mae_model_people)} чел. на зал в час`;
  $("kBase").textContent = pp(m.mae_baseline_week_pp);
  $("kBetter").textContent = `${better}%`;
  $("kBetterSub").textContent = `чем «неделю назад»; чем «среднее за 4 недели» — на ${better4w}%`;
  const real = m.source === "real";
  $("kSource").textContent = real ? "реальные" : "синтетические";
  $("kSource").className = `source-pill ${real ? "real" : "synthetic"}`;
  $("kSourceSub").textContent = `тест ${period(m.test_period)}`;
  $("headline").innerHTML = `Модель ошибается в среднем на <b>${pp(m.mae_model_pp)}</b> загрузки
    (≈ ${Math.round(m.mae_model_people)} чел. на зал), простой метод «как неделю назад» — на ${pp(m.mae_baseline_week_pp)}`;
}

function renderSource(m) {
  $("sourceBox").innerHTML = m.source === "real"
    ? `<h2>Откуда данные</h2><p>Посещения зала, тест ${period(m.test_period)}.</p>`
    : `<h2>Откуда данные</h2>
       <p class="muted">Мы сами сгенерировали 12 недель посещений 8 демо-залов по правилам (кривые по часам, вид зала, погода, шум).
       Погода — настоящая, Бишкек, Open-Meteo. Цифры выше — проверка, что конвейер работает, а не точность на реальных залах.</p>
       ${m.n_gyms_train > 8 ? `<p class="muted small">Модель учится на ${m.n_gyms_train} залах: 8 демо-залов и залы со страницы «Карта»
         (точки из OpenStreetMap, посещения — та же синтетика). Ошибка считается только на 8 демо-залах.</p>` : ""}`;
}

function renderMetrics(m) {
  const rows = [
    ["Модель (LightGBM)", m.mae_model_pp, m.mae_model_day_pp, true],
    ["Тот же час неделю назад", m.mae_baseline_week_pp, m.mae_baseline_week_day_pp],
    ["Среднее того же часа за 4 недели", m.mae_baseline_4w_pp, m.mae_baseline_4w_day_pp ?? "—"],
  ];
  $("metricsTable").innerHTML = `<thead><tr><th>Метод</th><th>MAE, все часы</th><th>MAE 11:00–17:00</th></tr></thead>
    <tbody>${rows.map(([name, all, day, best]) =>
      `<tr class="${best ? "best" : ""}"><td>${name}</td><td>${pp(all)}</td><td>${pp(day)}</td></tr>`).join("")}</tbody>`;
  $("metricsNote").innerHTML = `MAE — средняя ошибка в процентных пунктах загрузки: прогноз 40%, факт 45% → ошибка 5 п.п.
    Тест: ${period(m.test_period)}, ${m.n_test_hours.toLocaleString("ru-RU")} зало-часов, разбиение по времени (модель учится на прошлом, проверяется на будущем).
    Часов с ошибкой меньше 10 п.п.: ${Math.round(m.share_hours_err_lt_10pp * 100)}%.`;
}

function renderLimits(m) {
  const items = [
    "На синтетике модель находит закономерности, которые мы сами заложили. Настоящее качество для Бишкека покажут реальные данные залов (нужно минимум 4 недели посещений).",
    `Эффект погоды задан нами, а не найден в реальности. ${m.weather_effect_note || ""}`,
    "Простое «среднее за 4 недели» на синтетике почти так же точно, как модель: у выдуманных залов ровный недельный ритм.",
    "На тесте модель знает вчерашний факт и фактическую погоду. Прогноз на завтра и дальше опирается на прогноз погоды и на наш же прогноз, поэтому ошибается больше.",
    "Когда зал не даёт историю: отметка администратора «сейчас в зале N», наши визиты по коду брони и ручной подсчёт командой — это наши собственные данные.",
  ];
  $("limits").innerHTML = items.map((t) => `<li>${esc(t)}</li>`).join("");
}

function drawTest(testWeek, gymId) {
  const canvas = $("testChart");
  if (!canvas || !chartAvailable(canvas)) return;
  const t = testWeek[gymId];
  const pctArr = (a) => a.map((v) => (v == null ? null : Math.round(v * 100)));
  charts.test?.destroy();
  charts.test = new Chart(canvas, {
    type: "line",
    data: {
      labels: t.timestamps.map((s) => `${s.slice(8, 10)}.${s.slice(5, 7)} ${s.slice(11, 13)}ч`),
      datasets: [
        { label: "Модель", data: pctArr(t.pred), borderColor: COLORS.accent, pointRadius: 0, borderWidth: 2.5, order: 0 },
        { label: "Факт", data: pctArr(t.actual), borderColor: COLORS.text, pointRadius: 0, borderWidth: 1.5, order: 1 },
        { label: "Неделю назад", data: pctArr(t.baseline_week), borderColor: COLORS.muted, pointRadius: 0, borderWidth: 1.2, borderDash: [5, 4], order: 2 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        // на оси только дни (подпись у 07:00), полное время — во всплывающей подсказке
        x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0,
          callback: (_v, i) => (t.timestamps[i].slice(11, 13) === "07" ? `${t.timestamps[i].slice(8, 10)}.${t.timestamps[i].slice(5, 7)}` : null) } },
        y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } },
      },
    },
  });
}

function drawImportance(importance) {
  const canvas = $("impChart");
  if (!canvas || !chartAvailable(canvas)) return;
  charts.importance?.destroy();
  charts.importance = new Chart(canvas, {
    type: "bar",
    data: {
      labels: importance.map((r) => FEATURE_RU[r.feature] || r.feature),
      datasets: [{ label: "Вклад, %", data: importance.map((r) => +(r.importance * 100).toFixed(1)),
        backgroundColor: COLORS.accent, borderRadius: 6 }],
    },
    options: {
      indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false } },
      scales: { x: { min: 0, ticks: { callback: (v) => `${v}%` } }, y: { grid: { display: false } } },
    },
  });
}

// Переключатель зала для графика — пилюли
function renderGymPick(gyms, testWeek, selected) {
  $("testGym").innerHTML = gyms.filter((g) => testWeek[g.id]).map((g) =>
    `<button class="pill ${g.id === selected ? "active" : ""}" data-gym="${g.id}">${esc(g.name)}</button>`).join("");
}

async function init() {
  let metrics, testWeek, importance, gymsFile;
  try {
    [metrics, testWeek, importance, gymsFile] = await Promise.all(
      ["metrics.json", "test_week.json", "feature_importance.json", "gyms.json"].map(loadJSON));
  } catch (err) {
    showFatal(err);
    return;
  }
  setupPage(metrics.source);
  renderKpis(metrics);
  renderSource(metrics);
  renderMetrics(metrics);
  renderLimits(metrics);

  let selected = gymsFile.gyms.find((g) => testWeek[g.id]).id;
  renderGymPick(gymsFile.gyms, testWeek, selected);
  $("testGym").addEventListener("click", (e) => {
    const b = e.target.closest("[data-gym]");
    if (!b) return;
    selected = b.dataset.gym;
    renderGymPick(gymsFile.gyms, testWeek, selected);
    drawTest(testWeek, selected);
  });
  drawTest(testWeek, selected);
  drawImportance(importance);
  onThemeChange(() => { drawTest(testWeek, selected); drawImportance(importance); });

  // Проверка на реальных открытых данных (model/train_public.py). Нет файлов — блок не показываем.
  try {
    const [pub, pubTest] = await Promise.all(["metrics_public.json", "test_public.json"].map(loadJSON));
    renderPublic(pub);
    drawPublic(pubTest);
    onThemeChange(() => drawPublic(pubTest));
    $("headline").insertAdjacentHTML("beforeend", `<br><span class="muted">На реальных открытых данных (спортзал в США) модель тоже точнее простых методов: ${num(pub.mae_model_people)} чел. против ${num(pub.mae_baseline_week_people)} — блок ниже.</span>`);
  } catch (err) {
    console.warn("Нет данных проверки на открытом датасете:", err.message);
  }

  // Симуляция условных клиентов (model/simulate_market.py). Нет файла — блок не показываем.
  try {
    const sim = await loadJSON("simulation.json");
    renderSimulation(sim);
    if (sim.scale) await renderScale(sim.scale, sim.days);
  } catch (err) {
    console.warn("Нет данных симуляции:", err.message);
  }
}

// ---------- Сценарий масштаба (docs/SCALE.md E) ----------

// 4 337 000 → «4,3 млн сом»
const millions = (n) => `${(n / 1e6).toFixed(1).replace(".", ",")} млн сом`;

// «Сейчас»: в пилоте — залы и реальные визиты из Google Таблицы, в демо — честно «пилот не подключён»
async function nowHtml() {
  if (!store.IS_PILOT) {
    return `<p>Этот сайт работает в демо-режиме: пилот к нему не подключён, реальных визитов здесь нет.
      Залы в пилот подключаем только после письменного согласия.</p>`;
  }
  try {
    await store.start();
  } catch (err) {
    return `<p>Нет связи с таблицей пилота: ${esc(err.message)}</p>`;
  }
  const visits = store.pilotArrivedTotal();
  return `<div class="kpis even">
      <div class="kpi"><div class="label">Залов в пилоте</div><div class="value">${store.pilotGyms().length}</div>
        <div class="muted small">с письменным согласием</div></div>
      <div class="kpi"><div class="label">Реальных визитов</div><div class="value">${visits === null ? "—" : thousands(visits)}</div>
        <div class="muted small">${visits === null ? "обновите Apps Script (pilot/README.md)" : "с отметкой «Пришёл»"}</div></div>
    </div>`;
}

async function renderScale(sc, days) {
  $("scaleBox").innerHTML = `
    <div class="section-head"><h2 id="scaleTitle">Сценарий масштаба</h2><span class="source-pill synthetic">симуляция</span></div>
    <p class="scale-warn">Сценарий масштаба — симуляция, не реальные данные</p>
    <p class="muted">Что было бы, если бы все ${sc.n_gyms} залов с карты (столько нашлось в OpenStreetMap) работали с нами
      и ${thousands(sc.n_clients)} условных клиентов платили нашу цену по загрузке. Цифры — из блока «Симуляция» выше:
      ${days} дней пересчитаны на неделю и на месяц (30 дней).</p>
    <h3 style="margin:16px 0 12px">Сценарий: ${sc.n_gyms} залов · ${thousands(sc.n_clients)} условных клиентов</h3>
    <div class="kpis five">
      <div class="kpi"><div class="label">Визитов в неделю</div><div class="value">${thousands(sc.visits_per_week)}</div>
        <div class="muted small">условных</div></div>
      <div class="kpi"><div class="label">В пустые часы</div><div class="value lime">${pct(sc.share_empty_hours)}</div>
        <div class="muted small">визитов в час, когда зал заполнен меньше чем на 40%</div></div>
      <div class="kpi"><div class="label">Выручка залов</div><div class="value">${millions(sc.gym_revenue_per_month)}</div>
        <div class="muted small">в месяц, после нашей комиссии</div></div>
      <div class="kpi"><div class="label">Наша комиссия</div><div class="value">${millions(sc.commission_per_month)}</div>
        <div class="muted small">в месяц, 20% от цены визита</div></div>
      <div class="kpi"><div class="label">Средняя цена визита</div><div class="value">${som(sc.avg_price)}</div>
        <div class="muted small">цена по загрузке</div></div>
    </div>
    <div class="scale-now">
      <h3>Сейчас</h3>
      ${await nowHtml()}
    </div>`;
  $("scaleBox").classList.remove("hidden");
}

// ---------- Проверка на реальных открытых данных ----------

const num = (v) => Number(v).toFixed(1).replace(".", ",");

function renderPublic(p) {
  const better = Math.round((1 - p.mae_model_people / p.mae_baseline_week_people) * 100);
  const cell = (f, key) => `${num(f[`mae_${key}_people`])} чел. · ${pp(f[`mae_${key}_pp`])}`;
  const row = (name, f) => `<tr><td>${name}<div class="muted small">${period(f.test_period)}, ${f.n_test_hours} ч.</div></td>
    <td class="ok">${cell(f, "model")}</td><td>${cell(f, "baseline_week")}</td><td>${cell(f, "baseline_4w")}</td></tr>`;
  const box = $("publicBox");
  box.innerHTML = `
    <div class="section-head"><h2>Проверка на реальных данных</h2><span class="source-pill real">реальные · открытые</span></div>
    <p><b>Это не Бишкек: открытые данные студенческого спортзала в США.</b> Проверяем, что метод работает на настоящем поведении людей. Для Бишкека нужны данные залов — пилот.</p>
    <div class="kpis even" style="margin:16px 0">
      <div class="kpi"><div class="label">Ошибка модели</div><div class="value lime">${num(p.mae_model_people)} чел.</div><div class="muted small">${pp(p.mae_model_pp)} от «полного зала»</div></div>
      <div class="kpi"><div class="label">«Неделю назад»</div><div class="value">${num(p.mae_baseline_week_people)} чел.</div><div class="muted small">${pp(p.mae_baseline_week_pp)}</div></div>
      <div class="kpi"><div class="label">«Среднее за 4 недели»</div><div class="value">${num(p.mae_baseline_4w_people)} чел.</div><div class="muted small">${pp(p.mae_baseline_4w_pp)}</div></div>
      <div class="kpi"><div class="label">Модель точнее на</div><div class="value">${better}%</div><div class="muted small">чем «неделю назад»</div></div>
    </div>
    <div class="table-wrap"><table class="metrics">
      <thead><tr><th>Окно теста (4 недели)</th><th>Модель</th><th>Неделю назад</th><th>Среднее за 4 недели</th></tr></thead>
      <tbody>${row("Последние 4 недели данных: конец семестра и каникулы", p)}${row("Обычный семестр (дополнительная проверка)", p.extra_check)}</tbody>
    </table></div>
    <h3 style="margin:24px 0 8px">Последняя неделя теста: прогноз и факт, людей в зале</h3>
    <div class="chart-box tall"><canvas id="publicChart"></canvas></div>
    <div class="legend">
      <span><i class="sw-accent"></i>прогноз модели</span>
      <span><i class="sw-text"></i>факт</span>
      <span><i class="sw-muted"></i>«неделю назад» (пунктир)</span>
    </div>
    <p class="muted small" style="margin-top:12px">Датасет: <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.dataset)}, OpenML ${p.openml_id}</a>,
      лицензия: ${esc(p.license)}. Число людей примерно каждые 10 минут → среднее за час, часы 06–23.
      Данные до ${shortDate(p.data_last_day)}.${p.data_last_day.slice(0, 4)} (дальше сбор прерывался).
      Разбиение по времени: обучение ${period(p.train_period)}, валидация ${period(p.val_period)}, тест ${period(p.test_period)}.
      П.п. — от самого загруженного часа за год (${Math.round(p.max_people_year)} чел.). Метод и признаки те же, что у нас.</p>`;
  box.classList.remove("hidden");
}

function drawPublic(t) {
  const canvas = $("publicChart");
  if (!canvas || !chartAvailable(canvas)) return;
  charts.public?.destroy();
  charts.public = new Chart(canvas, {
    type: "line",
    data: {
      labels: t.timestamps.map((s) => `${s.slice(8, 10)}.${s.slice(5, 7)} ${s.slice(11, 13)}ч`),
      datasets: [
        { label: "Модель", data: t.pred, borderColor: COLORS.accent, pointRadius: 0, borderWidth: 2.5, order: 0 },
        { label: "Факт", data: t.actual, borderColor: COLORS.text, pointRadius: 0, borderWidth: 1.5, order: 1 },
        { label: "Неделю назад", data: t.baseline_week, borderColor: COLORS.muted, pointRadius: 0, borderWidth: 1.2, borderDash: [5, 4], order: 2 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0,
          callback: (_v, i) => (t.timestamps[i].slice(11, 13) === "12" ? `${t.timestamps[i].slice(8, 10)}.${t.timestamps[i].slice(5, 7)}` : null) } },
        y: { min: 0, title: { display: true, text: "людей" } },
      },
    },
  });
}

// ---------- Симуляция условных клиентов ----------

const thousands = (n) => Math.round(n).toLocaleString("ru-RU");
const percentChange = (v) => `${v < 0 ? "−" : "+"}${Math.abs(Math.round(v * 100))}%`;

// Таблица по группам условных клиентов: слева разовая цена, справа наша цена по загрузке
function groupsHtml(s) {
  if (!s.groups) return "";
  const rows = s.groups.map((g, i) => {
    const f = s.fixed.by_group[i], d = s.dynamic.by_group[i];
    return `<tr><td>${esc(g.name)}</td><td class="num">${thousands(g.n_clients)}</td>
      <td class="num">${thousands(f.visits)} → <b>${thousands(d.visits)}</b></td>
      <td class="num">${pct(f.share_day_11_17)} → <b>${pct(d.share_day_11_17)}</b></td></tr>`;
  }).join("");
  return `<h3 style="margin-top:16px">Кто эти условные клиенты</h3>
    <div class="table-wrap"><table class="metrics compact">
      <thead><tr><th>Группа</th><th>Людей</th><th>Визитов</th><th>Днём 11–17</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="muted small">Слева — разовая цена, справа — наша цена по загрузке. Группы и их привычки — наши предположения.</p>`;
}

function renderSimulation(s) {
  const f = s.fixed;    // разовый визит по одной цене весь день (как сегодня)
  const d = s.dynamic;  // наша цена по загрузке
  const peakDiff = Math.round((d.mean_load_peak_18_21 - f.mean_load_peak_18_21) * 100);
  const peakText = Math.abs(peakDiff) < 2
    ? `Час пик почти не меняется (${pct(d.mean_load_peak_18_21)} против ${pct(f.mean_load_peak_18_21)}): наших клиентов мало по сравнению с обычными посетителями зала.`
    : `Средняя загрузка 18:00–21:00 ${peakDiff < 0 ? "ниже" : "выше"} на ${Math.abs(peakDiff)} п.п.`;
  const middle = s.extra_vs_middle_share;
  $("simBox").innerHTML = `
    <div class="section-head"><h2>Симуляция</h2><span class="source-pill synthetic">условные клиенты</span></div>
    <p><b>Условные клиенты, параметры — наши предположения, уточняем по интервью.</b>
      ${thousands(s.n_clients)} условных клиентов, ${s.days} дней, ${s.n_gyms} залов со страницы «Карта».
      Одни и те же люди в двух сценариях: разовый визит по одной цене весь день (как сегодня) и наша цена по загрузке.</p>
    <div class="kpis even" style="margin:16px 0">
      <div class="kpi"><div class="label">Визиты 11:00–17:00</div><div class="value lime">${pct(d.share_day_11_17)}</div>
        <div class="muted small">всех визитов; при разовой цене ${pct(f.share_day_11_17)}</div></div>
      <div class="kpi"><div class="label">Загрузка 18:00–21:00</div><div class="value">${pct(d.mean_load_peak_18_21)}</div>
        <div class="muted small">в среднем; при разовой цене ${pct(f.mean_load_peak_18_21)}</div></div>
      <div class="kpi"><div class="label">Средняя цена визита</div><div class="value">${som(d.avg_price)}</div>
        <div class="muted small">при разовой цене ${som(f.avg_price)}</div></div>
      <div class="kpi"><div class="label">Выручка залов</div><div class="value">${percentChange(s.extra_gym_revenue_share)}</div>
        <div class="muted small">${s.extra_gym_revenue < 0 ? "−" : "+"}${som(Math.abs(s.extra_gym_revenue))} за ${s.days} дней, после нашей комиссии</div></div>
    </div>
    <p>Визитов ${d.visits >= f.visits ? "больше" : "меньше"} на ${Math.abs(Math.round((d.visits / f.visits - 1) * 100))}%
      (${thousands(d.visits)} против ${thousands(f.visits)}): в пустые часы цена ниже, и приходят те, кто не платит за разовый визит.
      ${peakText}
      Если сравнивать не с разовой ценой, а с одной ценой посередине между минимальной и максимальной,
      выручка залов ${middle < 0 ? "ниже" : "выше"} на ${Math.abs(Math.round(middle * 100))}%: результат зависит от предположений.</p>
    ${groupsHtml(s)}
    <details class="muted small" style="margin-top:12px"><summary>Какие предположения</summary>
      <ul>${s.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
      <p>Скрипт model/simulate_market.py, seed ${s.seed}. Это не пользователи и не данные.</p>
    </details>`;
  $("simBox").classList.remove("hidden");
  $("limits").insertAdjacentHTML("beforeend",
    "<li>Симуляция — условные клиенты с нашими предположениями: она показывает, как работает механика цены, а не прогноз рынка.</li>");
}

init();
