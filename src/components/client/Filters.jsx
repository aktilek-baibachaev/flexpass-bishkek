// Фильтры-пилюли над списком залов: район, класс, вид и сортировка.
// filters — { district, class, type, sort }; onChange(новые фильтры).
import { CLASS_NAMES, TYPE_NAMES, TYPE_FILTER } from "../../lib/config.js";

// Ряды пилюль: [значение, подпись]; "" — «Все»
function filterRows(gyms) {
  const districts = [...new Set(gyms.map((g) => g.district))].sort();
  return [
    { key: "district", label: "Район", options: [["", "Все"], ...districts.map((d) => [d, d])] },
    { key: "class", label: "Класс", options: [["", "Все"], ...Object.entries(CLASS_NAMES)] },
    { key: "type", label: "Вид", options: [["", "Все"], ...Object.keys(TYPE_FILTER).map((t) => [t, TYPE_NAMES[t]])] },
    { key: "sort", label: "Сначала", options: [["cheap", "Дешевле сейчас"], ["empty", "Меньше людей"]] },
  ];
}

export default function Filters({ gyms, filters, onChange }) {
  return (
    <section className="filters" id="filters" aria-label="Фильтры">
      {filterRows(gyms).map((row) => (
        <div className="filter-row" role="group" aria-label={row.label} key={row.key}>
          <span className="filter-label">{row.label}</span>
          {row.options.map(([value, text]) => {
            const on = filters[row.key] === value;
            return (
              <button key={value} className={on ? "pill active" : "pill"} data-fkey={row.key} data-fval={value}
                aria-pressed={on} onClick={() => onChange({ ...filters, [row.key]: value })}>{text}</button>
            );
          })}
        </div>
      ))}
    </section>
  );
}
