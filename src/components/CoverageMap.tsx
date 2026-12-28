"use client";

import { useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { MAP_WIDTH, MAP_HEIGHT, MEXICO_OUTLINE, MEXICO_STATE_LINES, projectMexico } from "@/lib/mexico-map";

export type CoverageReport = {
  employee_id: string;
  profiles: { name: string } | null;
  stores: {
    id: string;
    name: string;
    chain_name: string | null;
    brand_name: string | null;
    latitude: number | string | null;
    longitude: number | string | null;
  } | null;
};

const CHAIN_COLORS: Record<string, string> = {
  SEARS: "#DC2436",
  LIVERPOOL: "#D12686",
  "MUEBLERIAS VILLARREAL": "#1766B5",
  SUBURBIA: "#753FB0",
  TELEBODEGA: "#ED8B20",
  CHAPUR: "#008A8A",
  "MUEBLERIAS VALDEZ BALUARTE": "#438317",
  ATLAS: "#C5A017",
  "LA COLCHONERIA MX": "#303746",
};

const EXTRA_COLORS = ["#555D94", "#B45D38", "#487C80", "#80505E", "#456A46", "#7A6D39"];

function chainKey(value: string | null) {
  return (value?.trim() || "Sin cadena").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

function chainColor(chain: string) {
  if (CHAIN_COLORS[chain]) return CHAIN_COLORS[chain];
  if (chain === "SIN CADENA") return "#737373";
  let hash = 0;
  for (const ch of chain) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return EXTRA_COLORS[hash % EXTRA_COLORS.length];
}

type StorePoint = {
  id: string;
  name: string;
  chain: string;
  brand: string;
  x: number;
  y: number;
  promoters: Map<string, string>;
};

export function collectCoverage(reports: CoverageReport[]) {
  const points = new Map<string, StorePoint>();
  const invalid = new Set<string>();

  for (const report of reports) {
    const store = report.stores;
    if (!store?.id) continue;
    if (store.latitude === null || store.longitude === null ||
      String(store.latitude).trim() === "" || String(store.longitude).trim() === "") {
      invalid.add(store.id);
      continue;
    }
    const latitude = Number(store.latitude);
    const longitude = Number(store.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < 14 || latitude > 33 || longitude < -118.5 || longitude > -86) {
      invalid.add(store.id);
      continue;
    }
    let point = points.get(store.id);
    if (!point) {
      point = {
        id: store.id, name: store.name, chain: chainKey(store.chain_name),
        brand: store.brand_name || "", ...projectMexico(latitude, longitude),
        promoters: new Map(),
      };
      points.set(store.id, point);
    }
    point.promoters.set(report.employee_id, report.profiles?.name?.trim() || "Promotor");
  }
  return { points: Array.from(points.values()).sort((a, b) => a.name.localeCompare(b.name, "es")), invalidCount: invalid.size };
}

const DEFAULT_VIEW = { x: 0, y: 0, zoom: 1 };
type View = typeof DEFAULT_VIEW;
function clampView(v: View): View {
  const zoom = Math.min(48, Math.max(1, v.zoom));
  return {
    zoom,
    x: Math.max(0, Math.min(MAP_WIDTH - MAP_WIDTH / zoom, v.x)),
    y: Math.max(0, Math.min(MAP_HEIGHT - MAP_HEIGHT / zoom, v.y)),
  };
}

const CITIES = [
  ["Tijuana", 32.49, -117.03, 12, 13],
  ["Hermosillo", 29.08, -110.96, 10, -10],
  ["Los Mochis", 25.80, -108.99, -9, -7],
  ["Culiacán", 24.80, -107.40, 10, 2],
  ["Durango", 24.03, -104.66, 9, -10],
  ["Monterrey", 25.68, -100.31, 10, -10],
  ["San Luis Potosí", 22.14, -101.00, 8, -11],
  ["Guadalajara", 20.67, -103.38, -10, 17],
  ["Querétaro", 20.60, -100.39, 10, -10],
  ["Valle de México", 19.47, -99.16, -9, 16],
  ["Puebla", 19.06, -98.21, 10, 12],
  ["Acapulco", 16.86, -99.90, -10, 14],
  ["Oaxaca", 17.04, -96.72, 10, 14],
  ["Villahermosa", 18.00, -92.95, 10, 16],
  ["Mérida", 20.97, -89.62, -10, -12],
  ["Cancún", 21.15, -86.85, -10, -12],
] as const;

export default function CoverageMap({
  reports, loading, error, accountName, operationDate,
}: {
  reports: CoverageReport[];
  loading: boolean;
  error: boolean;
  accountName: string;
  operationDate: string;
}) {
  const { points, invalidCount } = useMemo(() => collectCoverage(reports), [reports]);
  const [chain, setChain] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ clientX: number; clientY: number; view: View; factor: number; pointerId: number } | null>(null);
  const clipId = useId();
  const chainCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of points) counts.set(p.chain, (counts.get(p.chain) || 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [points]);
  const visiblePoints = useMemo(() => {
    const normalized = query.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return points.filter(p => (!chain || p.chain === chain) && (!normalized ||
      [p.name, p.chain, p.brand].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(normalized)));
  }, [points, chain, query]);
  const promoters = useMemo(() => new Set(visiblePoints.flatMap(p => [...p.promoters.keys()])).size, [visiblePoints]);
  const selected = visiblePoints.find(p => p.id === selectedId);

  function zoomBy(factor: number) {
    setView(current => {
      const zoom = Math.min(48, Math.max(1, current.zoom * factor));
      return clampView({ zoom, x: current.x + MAP_WIDTH / current.zoom / 2 - MAP_WIDTH / zoom / 2, y: current.y + MAP_HEIGHT / current.zoom / 2 - MAP_HEIGHT / zoom / 2 });
    });
  }

  function selectStore(point: StorePoint, focus: boolean) {
    setSelectedId(point.id);
    if (focus) {
      const zoom = Math.max(view.zoom, 24);
      setView(clampView({ zoom, x: point.x - MAP_WIDTH / zoom / 2, y: point.y - MAP_HEIGHT / zoom / 2 }));
    }
  }

  function changeChain(value: string) {
    setChain(value);
    setSelectedId("");
    setView(DEFAULT_VIEW);
  }

  function beginDrag(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || view.zoom === 1) return;
    const bounds = e.currentTarget.getBoundingClientRect();
    const factor = MAP_WIDTH / view.zoom / bounds.width;
    drag.current = { clientX: e.clientX, clientY: e.clientY, view, factor, pointerId: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function moveDrag(e: PointerEvent<SVGSVGElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== e.pointerId) return;
    setView(clampView({ ...start.view, x: start.view.x - (e.clientX - start.clientX) * start.factor, y: start.view.y - (e.clientY - start.clientY) * start.factor }));
  }

  function endDrag() {
    drag.current = null;
    setDragging(false);
  }

  return (
    <section className="mb-8 min-w-0 rounded-2xl bg-white p-4 shadow-md sm:p-6" aria-labelledby="coverage-map-title">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="coverage-map-title" className="text-xl font-bold text-neutral-800 sm:text-2xl">Cobertura nacional de hoy</h2>
          <p className="mt-1 text-sm text-neutral-500">{accountName} · {operationDate.split("-").reverse().join("/")} · Solo sucursales con asistencia registrada.</p>
        </div>
        {!loading && !error && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-600">
            <span><strong className="text-neutral-900">{visiblePoints.length}</strong> sucursales con asistencia</span>
            <span><strong className="text-neutral-900">{promoters}</strong> promotores que reportaron</span>
            <span><strong className="text-neutral-900">{new Set(visiblePoints.map(p => p.chain)).size}</strong> cadenas</span>
          </div>
        )}
      </div>

      {loading || error ? (
        <p className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-500">{loading ? "Cargando cobertura..." : "No se pudo cargar la cobertura."}</p>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-neutral-700">
              Cadena comercial
              <select value={chain} onChange={e => changeChain(e.target.value)} className="mt-1 w-full rounded-xl border border-neutral-300 bg-white p-3 text-sm">
                <option value="">Todas las cadenas ({points.length})</option>
                {chainCounts.map(c => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-neutral-700">
              Buscar sucursal
              <input value={query} onChange={e => { setQuery(e.target.value); setSelectedId(""); }} placeholder="Nombre, cadena o marca" className="mt-1 w-full rounded-xl border border-neutral-300 p-3 text-sm" />
            </label>
          </div>
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0">
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                <svg
                  aria-label="Mapa de México de sucursales con asistencia del día. El listado permite seleccionar cada sucursal."
                  role="img" className="block aspect-[1000/650] w-full select-none"
                  style={{ cursor: dragging ? "grabbing" : view.zoom > 1 ? "grab" : "default", touchAction: view.zoom > 1 ? "none" : "pan-y" }}
                  viewBox={`${view.x} ${view.y} ${MAP_WIDTH / view.zoom} ${MAP_HEIGHT / view.zoom}`}
                  onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
                >
                  <defs><clipPath id={clipId}><path d={MEXICO_OUTLINE} /></clipPath></defs>
                  <path d={MEXICO_OUTLINE} fill="#e4eae7" stroke="#8c9b96" strokeWidth={1.25 / view.zoom} />
                  <path d={MEXICO_STATE_LINES} clipPath={`url(#${clipId})`} fill="none" stroke="#b4c0ba" strokeWidth={0.8 / view.zoom} />
                  {view.zoom <= 2 && CITIES.map(([name, lat, lon, dx, dy]) => {
                    const p = projectMexico(lat, lon);
                    return <text key={name} x={p.x + dx / view.zoom} y={p.y + dy / view.zoom} fontSize={11 / view.zoom} textAnchor={dx < 0 ? "end" : "start"} fill="#40534e" stroke="#f8fafc" strokeWidth={2.3 / view.zoom} paintOrder="stroke" pointerEvents="none">{name}</text>;
                  })}
                  {visiblePoints.filter(p => p.id !== selectedId).map(p => (
                    <circle key={p.id} cx={p.x} cy={p.y} r={5.5 / view.zoom} fill={chainColor(p.chain)} stroke="#fff" strokeWidth={1.1 / view.zoom} className="cursor-pointer"
                      onPointerDown={e => e.stopPropagation()} onClick={() => selectStore(p, false)}>
                      <title>{`${p.name} · ${p.chain} · ${p.promoters.size} promotor(es)`}</title>
                    </circle>
                  ))}
                  {selected && <g pointerEvents="none">
                    <circle cx={selected.x} cy={selected.y} r={10 / view.zoom} fill="white" stroke="#111827" strokeWidth={1.5 / view.zoom} />
                    <circle cx={selected.x} cy={selected.y} r={6 / view.zoom} fill={chainColor(selected.chain)} />
                  </g>}
                </svg>
                <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg border border-neutral-300 bg-white shadow-sm">
                  <button type="button" onClick={() => zoomBy(1.7)} disabled={view.zoom >= 48} aria-label="Acercar mapa" className="h-9 w-9 text-lg font-bold text-neutral-800 hover:bg-neutral-100 disabled:opacity-40">+</button>
                  <button type="button" onClick={() => zoomBy(1 / 1.7)} disabled={view.zoom <= 1} aria-label="Alejar mapa" className="h-9 w-9 border-t border-neutral-200 text-lg font-bold text-neutral-800 hover:bg-neutral-100 disabled:opacity-40">−</button>
                  <button type="button" onClick={() => setView(DEFAULT_VIEW)} aria-label="Restablecer mapa nacional" className="h-9 w-9 border-t border-neutral-200 text-sm font-semibold text-neutral-800 hover:bg-neutral-100">↺</button>
                </div>
              </div>
              <p className="mt-2 text-xs text-neutral-500">Selecciona una tienda o acércate con +. Al ampliar puedes arrastrar el mapa. Cada punto es una sucursal con al menos un registro de asistencia del día; los puntos cercanos pueden superponerse.</p>
            </div>
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-bold text-neutral-800">Sucursales ({visiblePoints.length})</h3>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-neutral-200 p-2 xl:max-h-80">
                {visiblePoints.length === 0 && <p className="p-2 text-sm text-neutral-500">{points.length === 0 ? "Todavía no hay sucursales con asistencia registrada para el día." : "No hay sucursales para estos filtros."}</p>}
                {visiblePoints.map(p => (
                  <button key={p.id} type="button" onClick={() => selectStore(p, true)} aria-pressed={p.id === selectedId} className={`flex w-full items-start gap-2 rounded-lg p-2 text-left text-sm hover:bg-neutral-100 ${selectedId === p.id ? "bg-neutral-100 ring-1 ring-neutral-300" : ""}`}>
                    <span aria-hidden="true" className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: chainColor(p.chain) }} />
                    <span className="min-w-0 flex-1"><span className="block font-semibold text-neutral-800">{p.name}</span><span className="block text-xs text-neutral-500">{p.chain} · {p.promoters.size} promotor(es)</span></span>
                  </button>
                ))}
              </div>
              {selected && (
                <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm" aria-live="polite">
                  <p className="font-bold text-neutral-800">{selected.name}</p>
                  <p className="mt-1 text-xs text-neutral-600">{selected.chain}{selected.brand && ` · ${selected.brand}`}</p>
                  <p className="mt-3 text-xs font-semibold text-neutral-700">Promotores que reportaron hoy: {selected.promoters.size}</p>
                  <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-xs text-neutral-600">
                    {[...selected.promoters].map(([id, name]) => <li key={id}>{name}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </div>
          {chainCounts.length > 0 && <div className="mt-4 flex flex-wrap gap-2" aria-label="Leyenda de cadenas comerciales">
            {chainCounts.map(c => <button key={c.name} type="button" onClick={() => changeChain(chain === c.name ? "" : c.name)} aria-pressed={chain === c.name} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 ${chain === c.name ? "border-neutral-700 bg-neutral-100" : "border-neutral-200 bg-white"}`}>
              <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: chainColor(c.name) }} /> {c.name} <strong>{c.count}</strong>
            </button>)}
          </div>}
          {invalidCount > 0 && <p className="mt-3 text-xs font-medium text-amber-700">{invalidCount} sucursal(es) sin coordenadas válidas en el catálogo; no se muestran en el mapa.</p>}
          <p className="mt-3 text-[11px] text-neutral-500">Asistencia del día (hora de Ciudad de México) · Coordenadas del catálogo EDVA · Natural Earth / Basemap.</p>
        </>
      )}
    </section>
  );
}
