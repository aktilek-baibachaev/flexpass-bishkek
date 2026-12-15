// Кнопки сортировки списка: «Дешевле сейчас», «Меньше людей», «Ближе».
import { SORTS } from "./mapLogic.js";

export default function SortPills({ sort, onChange }) {
  return (
    <div className="filters" id="mapSort" aria-label="Сортировка">
      <div className="filter-row" role="group" aria-label="Сначала">
        <span className="filter-label">Сначала</span>
        {SORTS.map(([value, text]) => (
          <button key={value} className={sort === value ? "pill active" : "pill"}
            aria-pressed={sort === value} onClick={() => onChange(value)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
