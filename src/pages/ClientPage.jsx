// Страница «Клиент», устроена как мобильный банк. Вкладки «Залы» (/), «Визиты» (/visits), «Профиль» (/profile)
// и экран «Статистика» (/stats) — это одна страница, view говорит, какие блоки показать. «Карта» — страница /map.
// Перерисовка: раз в 30 секунд (время идёт: «N мин назад», текущий час) и при любом изменении броней,
// баланса, «сейчас в зале» — в том числе из вкладки «Зал».
import { useEffect, useState } from "react";
import Layout from "../components/Layout.jsx";
import FatalError from "../components/FatalError.jsx";
import Wallet from "../components/client/Wallet.jsx";
import Advice from "../components/client/Advice.jsx";
import Filters from "../components/client/Filters.jsx";
import GymList from "../components/client/GymList.jsx";
import Visits from "../components/client/Visits.jsx";
import Stats from "../components/client/Stats.jsx";
import Tariffs from "../components/client/Tariffs.jsx";
import HowToEnter from "../components/client/HowToEnter.jsx";
import GymModal from "../components/client/GymModal.jsx";
import TicketModal from "../components/client/TicketModal.jsx";
import CancelModal from "../components/client/CancelModal.jsx";
import { clientLogic } from "../components/client/logic.js";
import { useLoad } from "../hooks/useSiteData.js";
import { useClock } from "../hooks/useClock.js";
import { useStore } from "../hooks/useStore.js";
import { loadSiteData } from "../lib/data.js";
import { HOURS } from "../lib/config.js";

const START_FILTERS = { district: "", class: "", type: "", sort: "cheap" };

export default function ClientPage({ view }) {
  const { data: site, error } = useLoad("site", loadSiteData);
  const clock = useClock();   // дата, час и минута в Бишкеке, обновляются раз в 30 секунд
  const store = useStore();   // перерисовать страницу, когда меняются брони, баланс, «сейчас в зале»
  const [filters, setFilters] = useState(START_FILTERS);
  const [gymTarget, setGymTarget] = useState(null);   // окно зала: { gymId, day, hour } или null
  const [ticket, setTicket] = useState(null);         // билет с QR: бронь или null
  const [cancelCode, setCancelCode] = useState(null); // окно отмены: код брони или null

  // Другая вкладка — начинаем сверху
  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  if (error) {
    return <Layout active="client" tabs><main className="container"><FatalError error={error} /></main></Layout>;
  }
  if (!site) return <Layout active="client" tabs><main className="container" /></Layout>; // данные ещё грузятся

  const page = clientLogic(site, clock);
  const shown = (...views) => views.includes(view); // виден ли блок на этой вкладке

  // Открыть окно зала. Без дня — сегодня, а если сегодня часов уже не осталось — завтра.
  function openGym(gymId, day = null, hour = null) {
    const startDay = day || (HOURS.some((h) => h >= clock.hour) || !site.tomorrow ? site.today : site.tomorrow);
    setGymTarget({ gymId, day: startDay, hour });
  }

  return (
    <Layout banner={{ source: site.forecast.source, isDemoDay: site.isDemoDay, today: site.today }} active="client" tabs>
      <main className="container">
        {shown("gyms", "profile") && <Wallet page={page} />}
        {shown("gyms") && (
          <>
            <Advice page={page} filters={filters} onOpen={openGym} />
            <Filters gyms={site.gyms} filters={filters} onChange={setFilters} />
            <GymList page={page} filters={filters} onOpen={openGym} />
          </>
        )}
        {shown("visits") && <Visits page={page} onQr={setTicket} onCancel={setCancelCode} />}
        {shown("stats") && <Stats page={page} onOpen={openGym} />}
        {/* В пилоте тарифов нет: оплата на месте */}
        {shown("profile") && !store.IS_PILOT && <Tariffs page={page} />}
        {shown("profile") && <HowToEnter />}
      </main>

      <GymModal page={page} target={gymTarget} onClose={() => setGymTarget(null)}
        onBooked={(booking) => { setGymTarget(null); setTicket(booking); }} />
      <TicketModal page={page} booking={ticket} onClose={() => setTicket(null)} />
      <CancelModal page={page} code={cancelCode} onClose={() => setCancelCode(null)} />
    </Layout>
  );
}
