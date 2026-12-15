// Над списком: «Сначала» (ближе / по названию), вид зала и поиск по названию или адресу.
import { SORTS } from "./mapLogic.js";

export default function SortPills({ sort, onSort, kinds, kind, onKind, query, onQuery }) {
  const pill = (active, text, onClick, key) => (
    <button key={key ?? text} className={active ? "pill active" : "pill"} aria-pressed={active} onClick={onClick}>{text}</button>
  );
  return (
    <div className="filters" id="mapSort">
      <div className="filter-row" role="group" aria-label="Сначала">
        <span className="filter-label">Сначала</span>
        {SORTS.map(([value, text]) => pill(sort === value, text, () => onSort(value), value))}
      </div>
      <div className="filter-row" role="group" aria-label="Вид зала">
        <span className="filter-label">Вид</span>
        {pill(!kind, "Все", () => onKind(""), "all")}
        {kinds.map((k) => pill(kind === k, k, () => onKind(kind === k ? "" : k), k))}
      </div>
      <input type="search" className="map-search" placeholder="Поиск: название или улица" aria-label="Поиск зала"
        value={query} onChange={(e) => onQuery(e.target.value)} />
    </div>
  );
}
