// Подтверждение отмены брони (docs/SPEC.md §2.1 п.5): сколько вернётся на баланс.
// За 1 час до начала и раньше — 100%, позже, но до начала часа — 50% («поздняя отмена»).
// Окно может долго висеть открытым, поэтому время берём свежее, а при «Отменить бронь» проверяем условия ещё раз.
//   code — код брони или null — окно закрыто.
import { useState } from "react";
import Modal from "../Modal.jsx";
import * as store from "../../lib/store.js";
import { bishkekNow } from "../../lib/data.js";
import { LATE_CANCEL_REFUND, NO_SHOW_REFUND } from "../../lib/config.js";
import { som, hh } from "../../lib/format.js";
import { pctOf, FREE_TEXT, minutesUntil, cancelTermsOf } from "./logic.js";

// Бронь, сколько минут до её начала (по часам Бишкека прямо сейчас) и условия отмены
function checkNow(site, code) {
  const b = store.myBookings().find((x) => x.code === code);
  const left = b ? minutesUntil(site, bishkekNow(), b) : 0;
  return { b, left, terms: cancelTermsOf(b, left) };
}

function CancelBody({ page, code, onClose }) {
  const [, setVersion] = useState(0); // перерисовать окно с новыми условиями
  const [error, setError] = useState("");
  // Пересчитываем при каждой перерисовке (страница перерисовывается раз в 30 секунд и при изменениях броней)
  const { b, left, terms } = checkNow(page.site, code);
  const gym = b && page.gymById(b.gym_id);

  let text, note;
  if (!terms) {
    text = "Час брони уже начался — отменить нельзя.";
    note = "";
  } else if (store.IS_PILOT) {
    text = "В пилоте оплата на месте, денег мы не списывали — отмена без денег.";
    note = "Место освободится для других клиентов.";
  } else if (terms.late) {
    text = <>До начала {left} мин — это поздняя отмена. Вернётся <b>{som(terms.refund)}</b> из {som(b.price)} ({pctOf(LATE_CANCEL_REFUND)}).</>;
    note = `Остальные ${som(b.price - terms.refund)} получат зал и сервис: зал держал для вас место. `
      + (NO_SHOW_REFUND >= LATE_CANCEL_REFUND
        ? `При неявке вернётся столько же (${pctOf(NO_SHOW_REFUND)}), но отмена освобождает место для других.`
        : `Отменить всё равно выгоднее, чем не прийти: при неявке вернётся ${pctOf(NO_SHOW_REFUND)}.`);
  } else {
    text = <>Вернётся <b>{som(terms.refund)}</b> — вся цена брони.</>;
    note = `Бесплатно: до начала ${FREE_TEXT} или больше.`;
  }

  async function confirm() {
    setError("");
    const now = checkNow(page.site, code); // окно могло долго висеть открытым: проверяем условия ещё раз
    // Условия поменялись — показываем новый текст, пусть нажмёт ещё раз
    if (!now.terms || !terms || now.terms.refund !== terms.refund) {
      setVersion((v) => v + 1);
      return;
    }
    try {
      await store.cancel(now.b.code, now.left);
    } catch (err) {
      setError(err.message);
      return;
    }
    onClose();
  }

  return (
    <>
      <div className="modal-head">
        <h3>Отменить бронь?</h3>
        <button className="close" data-close="cancelModal" aria-label="Закрыть" onClick={onClose}>×</button>
      </div>
      <p id="cText">
        {b && <><b className="num">{b.code}</b> · {gym ? gym.name : b.gym_id}, {page.dayWord(b.date)} {hh(b.hour)}</>}
        <br />{text}
      </p>
      <p className="muted small" id="cNote" style={{ marginTop: 8 }}>{error || note}</p>
      <div className="modal-actions">
        <button className="btn ghost" data-close="cancelModal" onClick={onClose}>Не отменять</button>
        <button className="btn" id="cOk" disabled={!terms} onClick={confirm}>Отменить бронь</button>
      </div>
    </>
  );
}

export default function CancelModal({ page, code, onClose }) {
  return (
    <Modal open={Boolean(code)} onClose={onClose} className="modal sheet" id="cancelModal">
      <CancelBody page={page} code={code} onClose={onClose} />
    </Modal>
  );
}
