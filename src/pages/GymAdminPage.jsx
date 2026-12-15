// Страница «Зал» (дашборд): «сейчас в зале N», KPI, прогноз и факт, неделя по часам,
// брони и «Пришёл», цены и места, деньги, выплаты. Адрес: #/gym/g3 — зал g3.
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { HOURS, CLASS_NAMES, TYPE_NAMES } from "../lib/config.js";
import { loadSiteData } from "../lib/data.js";
import * as store from "../lib/store.js";
import { useLoad } from "../hooks/useSiteData.js";
import { useStore } from "../hooks/useStore.js";
import { useClock } from "../hooks/useClock.js";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import Heatmap from "../components/Heatmap.jsx";
import SideNav from "../components/admin/SideNav.jsx";
import PinBox from "../components/admin/PinBox.jsx";
import PeopleNow from "../components/admin/PeopleNow.jsx";
import Kpis from "../components/admin/Kpis.jsx";
import TodayChart from "../components/admin/TodayChart.jsx";
import Bookings from "../components/admin/Bookings.jsx";
import SettingsForm from "../components/admin/SettingsForm.jsx";
import Money from "../components/admin/Money.jsx";
import Payouts from "../components/admin/Payouts.jsx";
import { usePin } from "../components/admin/usePin.js";
import { moneyVisits } from "../components/admin/logic.js";

const TITLE = "FlexPass — кабинет зала"; // заголовок вкладки браузера

export default function GymAdminPage() {
  const { data: site, error } = useLoad("site", loadSiteData);
  const { id } = useParams();
  const navigate = useNavigate();
  const gym = site?.gyms.find((g) => g.id === id);

  // «/gym» без зала или неизвестный зал — открываем первый (без новой записи в истории)
  useEffect(() => {
    if (site && !gym && site.gyms.length) navigate(`/gym/${site.gyms[0].id}`, { replace: true });
  }, [site, gym, navigate]);

  if (error) {
    return (
      <Layout active="gym" title={TITLE}>
        <div className="dash"><main className="dash-main"><FatalError error={error} /></main></div>
      </Layout>
    );
  }
  if (!site || !gym) return <Layout active="gym" title={TITLE} />; // данные грузятся или меняем адрес

  return (
    <Layout banner={{ source: site.forecast.source, isDemoDay: site.isDemoDay, today: site.today }} active="gym" title={TITLE}>
      <div className="dash">
        {/* Зал запоминается в адресе; replace — как раньше, без новой записи в истории */}
        <SideNav gyms={site.gyms} gymId={gym.id} onSelect={(gymId) => navigate(`/gym/${gymId}`, { replace: true })} />
        {/* key: другой зал — все поля и сообщения начинаются заново */}
        <Dashboard key={gym.id} site={site} gym={gym} />
      </div>
    </Layout>
  );
}

// Всё про один зал
function Dashboard({ site, gym }) {
  useStore();               // перерисовать, когда меняются брони и «сейчас в зале» (и из других вкладок)
  const clock = useClock(); // раз в 30 секунд: «N мин назад», текущий час, «не пришёл»
  const pin = usePin(gym.id);

  const forecastOf = (day) => site.forecast.gyms[gym.id][day];
  const todayPreds = forecastOf(site.today).load_pred;
  const predNow = HOURS.includes(clock.hour) ? todayPreds[HOURS.indexOf(clock.hour)] : 0;
  const statusOf = (b) => store.statusOf(b, site.today, clock.hour); // с учётом «не пришёл»
  const settings = store.gymSettings(gym);

  // Деньги: визиты «Пришёл», неявки и поздние отмены — за сегодня и за этот месяц
  const visits = moneyVisits(gym.id, statusOf);
  const today = visits.filter((v) => v.date === clock.date);
  const month = visits.filter((v) => v.date.slice(0, 7) === clock.date.slice(0, 7));

  const info = `${gym.district} · ${CLASS_NAMES[gym.class]} · ${TYPE_NAMES[gym.type]} · вместимость ${gym.capacity}`
    + (gym.forecast_from ? ` · прогноз AI — по похожему залу «${gym.forecast_from.name}» (синтетические данные)` : "");

  return (
    <main className="dash-main">
      <div className="dash-title" id="secOverview">
        <div>
          <h1 id="gymName" style={{ fontSize: 32 }}>{gym.name}</h1>
          <div id="gymInfo" className="muted small">{info}</div>
        </div>
      </div>

      <PinBox pin={pin} />

      {/* Сервер: без кода доступа кабинет закрыт — брони с кодами, деньги и выплаты видит только зал */}
      {store.IS_SERVER && !pin.loggedIn ? (
        <section className="card">
          <h2>Кабинет зала закрыт</h2>
          <p className="muted small">
            Введите код доступа зала. После входа: брони и отметка «Пришёл», «сейчас в зале», прогноз загрузки на неделю,
            цены и места, деньги за месяц, выплаты по неделям и отчёт CSV.
          </p>
        </section>
      ) : <DashboardBody site={site} gym={gym} pin={pin} clock={clock} predNow={predNow} statusOf={statusOf}
        settings={settings} today={today} month={month} forecastOf={forecastOf} />}
    </main>
  );
}

// Кабинет после входа (в демо — сразу)
function DashboardBody({ site, gym, pin, clock, predNow, statusOf, settings, today, month, forecastOf }) {
  return (
    <>
      <section className="kpis">
        <PeopleNow gym={gym} clock={clock} predNow={predNow} pinRequired={pin.required} />
        <Kpis site={site} gym={gym} statusOf={statusOf} today={today} month={month} />
      </section>

      <div className="grid two">
        <TodayChart site={site} gym={gym} clock={clock} settings={settings} />
        <Bookings site={site} gym={gym} statusOf={statusOf} pinRequired={pin.required} />
      </div>

      <section className="card" id="secWeek">
        <h2>Неделя: где пустые часы</h2>
        <p className="muted small" style={{ marginBottom: 12 }}>
          Прогноз AI загрузки на 7 дней, %. Зелёный — свободно, жёлтый — средне, красный — много людей, серый — час закрыт вами. Пустые часы можно отдать нашим клиентам.
        </p>
        <Heatmap id="heatmap" days={site.forecast.days} hours={HOURS} predsOf={(day) => forecastOf(day).load_pred}
          closedHours={settings.closed_hours} closedText="закрыт вами" />
      </section>

      <div className="grid two">
        <SettingsForm gym={gym} pinRequired={pin.required} />
        <Money month={month} />
      </div>

      <Payouts site={site} gym={gym} statusOf={statusOf} />
    </>
  );
}
