// Маршруты. HashRouter: адреса вида …/flexpass-bishkek/#/gym/g1 — GitHub Pages не отдаёт 404 при обновлении страницы.
// «/», «/visits», «/profile», «/stats» — вкладки страницы «Клиент» (одна страница, разные экраны).
import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import ClientPage from "./pages/ClientPage.jsx";
import MapPage from "./pages/MapPage.jsx";
import GymAdminPage from "./pages/GymAdminPage.jsx";
import AiPage from "./pages/AiPage.jsx";
import InvestorPage from "./pages/InvestorPage.jsx";

function AppRoutes() {
  const { pathname } = useLocation();
  return (
    // Перешли на другую страницу — сообщение об ошибке прошлой страницы исчезает
    <ErrorBoundary resetKey={pathname}>
      <Routes>
        <Route path="/" element={<ClientPage view="gyms" />} />
        <Route path="/visits" element={<ClientPage view="visits" />} />
        <Route path="/profile" element={<ClientPage view="profile" />} />
        <Route path="/stats" element={<ClientPage view="stats" />} />
        <Route path="/map" element={<MapPage />} />
        <Route path="/gym" element={<GymAdminPage />} />
        <Route path="/gym/:id" element={<GymAdminPage />} />
        <Route path="/ai" element={<AiPage />} />
        <Route path="/investor" element={<InvestorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    // future — включаем поведение React Router 7 заранее (и без предупреждений в консоли)
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppRoutes />
    </HashRouter>
  );
}
