// Понятная ошибка вместо пустой страницы (нет связи, не загрузился JSON, не отвечает пилот).
import * as store from "../lib/store.js";

export default function FatalError({ error }) {
  console.warn(error);
  return (
    <div className="card error-box">
      <b>Не удалось загрузить данные.</b><br />{error.message}<br />
      {store.IS_SERVER
        ? <>Серверный режим: бэкенд FlexPass не отвечает ({store.API_BASE}). Проверьте, что он запущен (<code>start-backend.ps1</code>) и туннель работает, потом обновите страницу. Вернуться в демо: добавьте к адресу <code>?api=off</code>.</>
        : store.IS_PILOT
          ? <>Пилотный режим: проверьте интернет и адрес Apps Script в <code>src/lib/config.js</code> (PILOT_API_URL), потом обновите страницу.</>
          : <>Запустите сайт командой <code>npm run dev</code> и откройте адрес, который она покажет.</>}
    </div>
  );
}
