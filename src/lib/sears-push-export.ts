import type { WorkBook, WorkSheet } from "xlsx";
import type { PushStoreSummary, PushSummaryEntry, PushSellerSummary } from "./sears-push-summary";

type Spreadsheet = typeof import("xlsx");
type DetailEntry = PushSummaryEntry & {
  sale_date: string; ticket_number: string; sku: string; sale_model: string;
  size: string; quantity: number; unit_amount: number | string | null;
  reason: string | null; payment_id: string | null;
};
type PaymentInfo = { payment_reference: string };
type SheetOptions = { widths: number[]; money?: string[]; dates?: string[] };
type CellValue = string | number | null;
type ReportRow = Record<string, CellValue>;

const moneyFormat = '"$"#,##0.00;[Red]-"$"#,##0.00';
const statusLabels: Record<string, string> = {
  NEEDS_RATE: "Sin tarifa", REVIEW: "Por revisar", APPROVED: "Aprobado",
  PAID: "Pagado", CANCELLED: "Cancelado",
};
const detailHeaders = [
  "Tienda", "Vendedor", "No. vendedor", "Fecha de venta", "Ticket", "SKU",
  "Modelo", "Tamaño", "Cantidad", "Push unitario", "Push generado",
  "Estado", "Por revisar", "Por depositar", "Pagado", "Referencia de pago", "Motivo",
];
const summaryHeaders = [
  "Tienda", "Vendedor", "No. vendedor", "Registros de venta", "Cantidad de piezas",
  "Primera venta", "Última venta", "Pendiente acumulado", "Por revisar",
  "Aprobado por depositar", "Pagado", "Sin tarifa", "Importes por verificar",
];

function amount(value: number | string | null): number | null {
  if (value === null || !String(value).trim()) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) && cents >= 0 ? cents / 100 : null;
}

// Excel's date serial avoids shifting a date-only sale by browser timezone.
function excelDate(value: string): CellValue {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || null;
  const timestamp = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return value;
  return (timestamp - Date.UTC(1899, 11, 30)) / 86400000;
}

export function reportSheet(X: Spreadsheet, headers: string[], rows: ReportRow[], options: SheetOptions): WorkSheet {
  // Array-of-arrays keeps identifiers (ticket, SKU, CLABE) as strings, even with leading zeroes.
  const ws = X.utils.aoa_to_sheet([headers, ...rows.map(row => headers.map(header => row[header] ?? null))]);
  ws["!cols"] = options.widths.map(wch => ({ wch }));
  if (ws["!ref"]) ws["!autofilter"] = { ref: ws["!ref"] };
  headers.forEach((name, column) => {
    const format = options.money?.includes(name) ? moneyFormat : options.dates?.includes(name) ? "dd/mm/yyyy" : null;
    if (!format) return;
    for (let row = 1; row <= rows.length; row++) {
      const cell = ws[X.utils.encode_cell({ r: row, c: column })];
      if (cell && cell.t === "n") cell.z = format;
    }
  });
  return ws;
}

export function appendPushReportSheets(
  X: Spreadsheet, file: WorkBook, entries: readonly DetailEntry[], groups: readonly PushStoreSummary[],
  storeName: (id: string) => string, sellerName: (g: PushSellerSummary) => string,
  paymentById: ReadonlyMap<string, PaymentInfo>,
) {
  const key = (storeId: string, sellerId: string) => JSON.stringify([storeId, sellerId]);
  const summaries = new Map(groups.flatMap(group => group.sellers.map(seller => [key(seller.storeId, seller.sellerId), seller] as const)));
  const seen = new Set<string>();
  const lines = entries.filter(e => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
  const displaySeller = (e: DetailEntry) => {
    const summary = summaries.get(key(e.store_id, e.seller_id));
    return summary ? sellerName(summary) : e.seller_name;
  };
  lines.sort((a, b) =>
    storeName(a.store_id).localeCompare(storeName(b.store_id), "es") ||
    displaySeller(a).localeCompare(displaySeller(b), "es") ||
    a.seller_number.localeCompare(b.seller_number, "es") ||
    a.sale_date.localeCompare(b.sale_date) || a.ticket_number.localeCompare(b.ticket_number) ||
    a.sku.localeCompare(b.sku) || a.id.localeCompare(b.id));
  const detail: ReportRow[] = lines.map(e => {
    const calculated = amount(e.amount);
    const generated = e.status === "CANCELLED" ? 0 : e.status === "NEEDS_RATE" ? null : calculated;
    return {
      Tienda: storeName(e.store_id), Vendedor: displaySeller(e), "No. vendedor": e.seller_number,
      "Fecha de venta": excelDate(e.sale_date), Ticket: e.ticket_number, SKU: e.sku,
      Modelo: e.sale_model, "Tamaño": e.size, Cantidad: e.quantity, "Push unitario": amount(e.unit_amount),
      "Push generado": generated, Estado: statusLabels[e.status] || e.status,
      "Por revisar": e.status === "REVIEW" ? calculated : 0,
      "Por depositar": e.status === "APPROVED" ? calculated : 0,
      Pagado: e.status === "PAID" ? calculated : 0,
      "Referencia de pago": e.payment_id ? paymentById.get(e.payment_id)?.payment_reference || "" : "",
      Motivo: e.reason || "",
    };
  });
  X.utils.book_append_sheet(file, reportSheet(X, detailHeaders, detail, {
    widths: [34, 38, 16, 18, 18, 18, 35, 17, 12, 18, 19, 19, 18, 19, 16, 26, 35],
    dates: ["Fecha de venta"], money: ["Push unitario", "Push generado", "Por revisar", "Por depositar", "Pagado"],
  }), "Detalle de ventas");

  const stats = new Map<string, {count: number; pieces: number; first: string; last: string}>();
  for (const e of lines) {
    if (!["REVIEW", "APPROVED", "PAID", "NEEDS_RATE"].includes(e.status)) continue;
    const k = key(e.store_id, e.seller_id);
    const existing = stats.get(k);
    if (existing) {
      existing.count++;
      existing.pieces += e.quantity;
      if (e.sale_date < existing.first) existing.first = e.sale_date;
      if (e.sale_date > existing.last) existing.last = e.sale_date;
    } else stats.set(k, { count: 1, pieces: e.quantity, first: e.sale_date, last: e.sale_date });
  }
  const summary: ReportRow[] = groups.flatMap(group => group.sellers.map(g => {
    const dates = stats.get(key(g.storeId, g.sellerId));
    return {
      Tienda: storeName(g.storeId), Vendedor: sellerName(g), "No. vendedor": g.sellerNumber,
      "Registros de venta": dates?.count ?? 0, "Cantidad de piezas": dates?.pieces ?? 0,
      "Primera venta": dates ? excelDate(dates.first) : null, "Última venta": dates ? excelDate(dates.last) : null,
      "Pendiente acumulado": (g.reviewCents + g.approvedCents) / 100,
      "Por revisar": g.reviewCents / 100, "Aprobado por depositar": g.approvedCents / 100,
      Pagado: g.paidCents / 100, "Sin tarifa": g.missingCount, "Importes por verificar": g.invalidCount,
    };
  }));
  X.utils.book_append_sheet(file, reportSheet(X, summaryHeaders, summary, {
    widths: [34, 38, 16, 20, 21, 18, 18, 24, 18, 26, 17, 14, 25],
    dates: ["Primera venta", "Última venta"], money: ["Pendiente acumulado", "Por revisar", "Aprobado por depositar", "Pagado"],
  }), "Resumen por tienda");
}
