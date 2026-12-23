import { parseSaleQuantity, type SuburbiaSaleInput } from "./suburbia-products";

export const SEARS_CHAIN = "SEARS";
export const SEARS_BRAND = "SISTEMAS DE DESCANSO LORD";
export type SearsProduct = { id: string; chain_name: string; brand_name: string; sku: string; model: string; size: string };
export type SearsSaleInput = SuburbiaSaleInput & { sears_seller_id: string | null };
const normalize = (value: string | null | undefined) => (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();

export function isSearsStore(store: { chain_name: string | null; brand_name: string | null } | undefined) {
  return !!store && normalize(store.chain_name) === SEARS_CHAIN && normalize(store.brand_name) === SEARS_BRAND;
}

export function findSearsProduct(products: SearsProduct[], sku: string) {
  return products.find(product => isSearsStore(product) && product.sku.trim() === sku.trim());
}

export function searchSearsProducts(products: SearsProduct[], query: string) {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  return products.filter(product => isSearsStore(product) && tokens.every(token => normalize(`${product.sku} ${product.model} ${product.size}`).includes(token)))
    .sort((a, b) => Number(b.sku === query.trim()) - Number(a.sku === query.trim()) || a.model.localeCompare(b.model, "es") || a.sku.localeCompare(b.sku));
}

export function resolveSearsProduct(products: SearsProduct[], query: string, manualType: string, manualModel: string, manualSize: string) {
  const product = findSearsProduct(products, query);
  if (product) return { sku: product.sku, model: product.model, size: product.size, product_catalog_id: product.id, sku_source: "catalog" as const };
  if (searchSearsProducts(products, query).length) throw new Error("Selecciona el producto y tamaño de la lista antes de guardar.");
  if (!/^\d{6,14}$/.test(query.trim())) throw new Error("Escribe el SKU completo del producto (solo números).");
  if (!["COLCHÓN", "BOX", "COLCHÓN Y BOX", "COLCHÓN Y BOX CON BASE"].includes(manualType) || !manualModel.trim() || !manualSize.trim()) throw new Error("Completa el tipo de producto, modelo y tamaño del SKU no listado.");
  return { sku: query.trim(), model: `${manualType} ${manualModel.trim().toUpperCase()}`, size: manualSize.trim(), product_catalog_id: null, sku_source: "direct" as const };
}

export type SearsProductDraft = {
  query: string; manualType: string; manualModel: string; manualSize: string;
  quantity: string; amount: string;
};

export type SearsTicketHeader = Pick<SearsSaleInput, "store_id" | "sale_date" | "ticket_number" | "sears_seller_id">;

export function saleAmountCents(value: string): number | null {
  const text = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function buildSearsTicketSales(header: SearsTicketHeader, drafts: SearsProductDraft[], products: SearsProduct[]): SearsSaleInput[] {
  if (!header.store_id || !header.sale_date || !header.ticket_number.trim()) {
    throw new Error("Completa tienda, fecha y número de ticket.");
  }
  if (!drafts.length) throw new Error("Agrega al menos un producto.");
  const seen = new Set<string>();
  let totalCents = 0;
  return drafts.map((draft, index) => {
    try {
      const product = resolveSearsProduct(products, draft.query, draft.manualType, draft.manualModel, draft.manualSize);
      if (seen.has(product.sku)) throw new Error("Este SKU ya está agregado. Ajusta la cantidad y el importe total en su renglón.");
      const quantity = parseSaleQuantity(draft.quantity);
      const cents = saleAmountCents(draft.amount);
      if (cents === null) throw new Error("Captura un importe mayor a cero con hasta dos decimales.");
      totalCents += cents;
      if (!Number.isSafeInteger(totalCents)) throw new Error("El importe total excede el límite permitido.");
      seen.add(product.sku);
      return { ...header, ticket_number: header.ticket_number.trim(), ...product, quantity, amount: cents / 100 };
    } catch (error) {
      throw new Error("Producto " + (index + 1) + ": " + (error instanceof Error ? error.message : "Revisa los datos."));
    }
  });
}

type TicketRecord = {
  id: string; store_id: string | null; sale_date: string; ticket_number: string | null;
  stores: { chain_name: string | null; brand_name: string | null } | null;
};

// Sears receipts can include multiple sale rows. Preserve historical counting for
// other chains and do not merge blank tickets or tickets from different stores/dates.
export function countSalesTickets(sales: readonly TicketRecord[]): number {
  return new Set(sales.map(sale => {
    const ticket = sale.ticket_number?.trim();
    if (isSearsStore(sale.stores ?? undefined) && sale.store_id && sale.sale_date && ticket) {
      return JSON.stringify(["sears", sale.store_id, sale.sale_date, ticket]);
    }
    return JSON.stringify(["record", sale.id]);
  })).size;
}
