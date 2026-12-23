// El acumulado se calcula en centavos. Los registros pagados y cancelados
// nunca se incluyen en el monto que se debe depositar.
export type PushSummaryEntry = {
  id: string; store_id: string; seller_id: string; seller_name: string;
  seller_number: string; status: string; amount: number | string | null;
};

type PushAmounts = {
  reviewCents: number; approvedCents: number; paidCents: number;
  missingCount: number; invalidCount: number;
};
export type PushSellerSummary = PushAmounts & {
  storeId: string; sellerId: string; sellerName: string; sellerNumber: string;
  approvedIds: string[]; reviewCount: number; paidCount: number;
};
export type PushStoreSummary = PushAmounts & {
  storeId: string; sellers: PushSellerSummary[];
};

const emptyAmounts = (): PushAmounts => ({
  reviewCents: 0, approvedCents: 0, paidCents: 0, missingCount: 0, invalidCount: 0,
});
const cents = (value: PushSummaryEntry["amount"]): number | null => {
  if (value === null || String(value).trim() === "") return null;
  const parsed = Math.round(Number(value) * 100);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
};

export function summarizePush(entries: readonly PushSummaryEntry[], storeName: (id: string) => string) {
  const storeGroups = new Map<string, PushStoreSummary>();
  const sellers = new Map<string, PushSellerSummary>();
  const totals = emptyAmounts();
  const seen = new Set<string>();

  for (const entry of entries) {
    if (seen.has(entry.id) || !["REVIEW", "APPROVED", "PAID", "NEEDS_RATE"].includes(entry.status)) continue;
    seen.add(entry.id);
    let store = storeGroups.get(entry.store_id);
    if (!store) {
      store = { storeId: entry.store_id, sellers: [], ...emptyAmounts() };
      storeGroups.set(entry.store_id, store);
    }
    const key = JSON.stringify([entry.store_id, entry.seller_id]);
    let seller = sellers.get(key);
    if (!seller) {
      seller = { storeId: entry.store_id, sellerId: entry.seller_id, sellerName: entry.seller_name,
        sellerNumber: entry.seller_number, approvedIds: [], reviewCount: 0, paidCount: 0, ...emptyAmounts() };
      sellers.set(key, seller); store.sellers.push(seller);
    }
    const targets = [totals, store, seller];
    if (entry.status === "NEEDS_RATE") {
      targets.forEach(target => target.missingCount++);
      continue;
    }
    const value = cents(entry.amount);
    if (value === null) {
      targets.forEach(target => target.invalidCount++);
      continue;
    }
    if (entry.status === "REVIEW") {
      targets.forEach(target => target.reviewCents += value); seller.reviewCount++;
    } else if (entry.status === "APPROVED") {
      targets.forEach(target => target.approvedCents += value); seller.approvedIds.push(entry.id);
    } else if (entry.status === "PAID") {
      targets.forEach(target => target.paidCents += value); seller.paidCount++;
    }
  }

  const groups = [...storeGroups.values()].sort((a,b) =>
    storeName(a.storeId).localeCompare(storeName(b.storeId), "es") || a.storeId.localeCompare(b.storeId));
  groups.forEach(group => group.sellers.sort((a,b) =>
    b.approvedCents - a.approvedCents || b.reviewCents - a.reviewCents ||
    a.sellerName.localeCompare(b.sellerName, "es") || a.sellerId.localeCompare(b.sellerId)));
  return { totals, groups };
}

// Un mes opcional filtra por fecha de venta. Vacío = todos los meses.
export function pushMonthRange(month: string) {
  if (!month) return null;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Selecciona un mes válido.");
  const [year, number] = month.split("-").map(Number);
  const nextMonth = number === 12 ? "01" : String(number + 1).padStart(2, "0");
  const nextYear = number === 12 ? year + 1 : year;
  return { start: month + "-01", end: String(nextYear).padStart(4, "0") + "-" + nextMonth + "-01" };
}
