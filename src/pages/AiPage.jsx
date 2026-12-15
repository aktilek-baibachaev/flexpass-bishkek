// Страница «AI»: откуда данные, метрики модели и простых методов, прогноз и факт, важность признаков,
// проверка на открытых данных, симуляция условных клиентов и сценарий масштаба.
// id секций — как в старой версии (ai.html).
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import { useLoad } from "../hooks/useSiteData.js";
import { loadJSON } from "../lib/data.js";
import ModelSummary from "../components/ai/ModelSummary.jsx";
import DataSource from "../components/ai/DataSource.jsx";
import TestForecast from "../components/ai/TestForecast.jsx";
import FeatureImportance from "../components/ai/FeatureImportance.jsx";
import MetricsTable from "../components/ai/MetricsTable.jsx";
import PublicCheck from "../components/ai/PublicCheck.jsx";
import Simulation from "../components/ai/Simulation.jsx";
import ScaleScenario from "../components/ai/ScaleScenario.jsx";
import HowItWorks from "../components/ai/HowItWorks.jsx";
import Limits from "../components/ai/Limits.jsx";

// Главные файлы: без них страницы нет (вместо неё — понятная ошибка)
const loadMain = () => Promise.all(
  ["metrics.json", "test_week.json", "feature_importance.json", "gyms.json"].map((name) => loadJSON(name)));

// Необязательные файлы: нет файла — блок не показываем (null), в консоли предупреждение
const optional = (promise, warning) => promise.catch((err) => {
  console.warn(warning, err.message);
  return null;
});
// Проверка на реальных открытых данных (model/train_public.py)
const loadPublic = () => optional(
  Promise.all([loadJSON("metrics_public.json"), loadJSON("test_public.json")]),
  "Нет данных проверки на открытом датасете:");
// Симуляция условных клиентов (model/simulate_market.py)
const loadSim = () => optional(loadJSON("simulation.json"), "Нет данных симуляции:");

export default function AiPage() {
  const main = useLoad("ai", loadMain);
  const pub = useLoad("ai-public", loadPublic).data;   // [metrics_public, test_public] или null
  const sim = useLoad("ai-simulation", loadSim).data;  // simulation.json или null

  // Пока грузится — пустая страница; не загрузилось — ошибка
  if (!main.data) {
    return (
      <Layout active="ai" title="FlexPass — как работает AI">
        <main className="container">{main.error && <FatalError error={main.error} />}</main>
      </Layout>
    );
  }

  const [metrics, testWeek, importance, gymsFile] = main.data;
  const [pubMetrics, pubTest] = pub || [];
  return (
    <Layout banner={{ source: metrics.source }} active="ai" title="FlexPass — как работает AI">
      <main className="container">
        <ModelSummary m={metrics} pub={pubMetrics} />
        <DataSource m={metrics} />

        <div className="grid two section">
          <TestForecast gyms={gymsFile.gyms} testWeek={testWeek} />
          <FeatureImportance importance={importance} />
        </div>

        <MetricsTable m={metrics} />

        {/* Необязательные блоки: нет файла — секция скрыта (класс hidden), как в старой версии */}
        <section className={`card public-box section${pub ? "" : " hidden"}`} id="publicBox">
          {pub && <PublicCheck p={pubMetrics} t={pubTest} />}
        </section>
        <section className={`card sim-box section${sim ? "" : " hidden"}`} id="simBox">
          {sim && <Simulation s={sim} />}
        </section>
        <section className={`card scale-box section${sim?.scale ? "" : " hidden"}`} id="scaleBox" aria-labelledby="scaleTitle">
          {sim?.scale && <ScaleScenario sc={sim.scale} days={sim.days} />}
        </section>

        <HowItWorks />
        <Limits m={metrics} withSim={Boolean(sim)} />
      </main>
    </Layout>
  );
}
