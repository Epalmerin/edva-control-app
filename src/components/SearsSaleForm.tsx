"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { SEARS_CHAIN, SEARS_BRAND, findSearsProduct, searchSearsProducts, buildSearsTicketSales, saleAmountCents, type SearsProduct, type SearsProductDraft, type SearsSaleInput } from "@/lib/sears-products";
import styles from "./SuburbiaSaleForm.module.css";
import searchStyles from "./SearsSaleForm.module.css";

type Store = { id: string; name: string; chain_name: string | null; brand_name: string | null };
type Seller = { id: string; full_name: string; seller_number: string; bank_name: string | null; bank_last4: string | null };
type Props = { stores: Store[]; storeId: string; onStoreChange: (id: string) => void; onSave: (sales: SearsSaleInput[]) => Promise<boolean>; saving: boolean };

type DraftRow = SearsProductDraft & { key: number };
const emptyProduct = (key: number): DraftRow => ({ key, query: "", manualType: "", manualModel: "", manualSize: "", quantity: "1", amount: "" });
const money = (amount: number) => amount.toLocaleString("es-MX", { style: "currency", currency: "MXN" });

export default function SearsSaleForm({ stores, storeId, onStoreChange, onSave, saving }: Props) {
  const id = useId();
  const [products, setProducts] = useState<SearsProduct[]>([]);
  const [loading, setLoading] = useState(true), [catalogError, setCatalogError] = useState("");
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<DraftRow[]>(() => [emptyProduct(0)]);
  const nextRowKey = useRef(1);
  const [date, setDate] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  const [ticket, setTicket] = useState("");
  const [error, setError] = useState("");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [sellerLoading, setSellerLoading] = useState(false);
  const [sellerError, setSellerError] = useState("");
  const [sellerRetry, setSellerRetry] = useState(0);
  const [sellerExempt, setSellerExempt] = useState(false);
  const selectedSeller = sellers.find(seller => seller.id === sellerId);
  const capturedCents = rows.map(row => saleAmountCents(row.amount));
  const totalCents = capturedCents.reduce<number>((sum, cents) => sum + (cents ?? 0), 0);
  const completeTotal = capturedCents.every(cents => cents !== null) && Number.isSafeInteger(totalCents);
  const totalUnits = rows.reduce((sum, row) => {
    const value = Number(row.quantity);
    return sum + (Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : 0);
  }, 0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true); setCatalogError(""); setProducts([]);
      try {
        const { data, error } = await supabase.from("sales_product_catalog").select("id, chain_name, brand_name, sku, model, size")
          .eq("chain_name", SEARS_CHAIN).eq("brand_name", SEARS_BRAND).eq("active", true).order("model").order("sku");
        if (error || !data?.length) throw new Error("Catálogo no disponible");
        if (!cancelled) setProducts(data as SearsProduct[]);
      } catch { if (!cancelled) setCatalogError("No se pudo cargar el catálogo de Sears. Vuelve a intentar antes de guardar."); }
      finally { if (!cancelled) setLoading(false); }
    }
    void load(); return () => { cancelled = true; };
  }, [retry]);

  useEffect(() => {
    let cancelled = false;
    async function loadSellers() {
      setSellerId(""); setSellers([]); setSellerError(""); setSellerExempt(false);
      if (!storeId) { setSellerLoading(false); return; }
      setSellerLoading(true);
      try {
        const { data, error } = await supabase.from("sears_sellers")
          .select("id, full_name, seller_number, bank_name, bank_last4")
          .eq("store_id", storeId).eq("active", true).eq("seller_role", "VENDEDOR").order("full_name");
        const { data: exempt, error: exemptError } = await supabase.rpc("sears_seller_exempt", {p_store:storeId});
        if (exemptError) throw exemptError;
        if (!cancelled) setSellerExempt(exempt === true);
        if (error) throw error;
        if (!cancelled) setSellers((data || []) as Seller[]);
      } catch { if (!cancelled) setSellerError("No se pudo cargar el catálogo de vendedores. Intenta nuevamente."); }
      finally { if (!cancelled) setSellerLoading(false); }
    }
    void loadSellers(); return () => { cancelled = true; };
  }, [storeId, sellerRetry]);

  function updateRow(key: number, patch: Partial<SearsProductDraft>) {
    setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
    setError("");
  }
  function addRow() {
    const row = emptyProduct(nextRowKey.current++);
    setRows(current => [...current, row]);
    setError("");
  }
  function removeRow(key: number) {
    setRows(current => current.length > 1 ? current.filter(row => row.key !== key) : current);
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError("");
    if (saving || loading || catalogError || sellerLoading || sellerError) return;
    try {
      if (!selectedSeller && !sellerExempt) throw new Error("Selecciona un vendedor activo de esta tienda.");
      const sales = buildSearsTicketSales({
        store_id: storeId, sears_seller_id: selectedSeller?.id || null, sale_date: date, ticket_number: ticket
      }, rows, products);
      const saved = await onSave(sales);
      if (saved) {
        setRows([emptyProduct(nextRowKey.current++)]); setTicket(""); setSellerId("");
      }
    } catch (error) { setError(error instanceof Error ? error.message : "No fue posible guardar. Intenta nuevamente."); }
  }

  return <div className={styles.app}>
    <header className={styles.header}><div><p className={styles.overline}>EDVA · VENTAS SEARS</p><h1>Nueva venta</h1></div><Image className={styles.logo} src="/edva-logo.jpeg" alt="EDVA MKT & Publicidad" width={1483} height={1061} sizes="86px" /></header>
    <form className={styles.form} onSubmit={submit}>
      <fieldset className={styles.group} disabled={saving}><legend>Tienda y fecha</legend><div className={styles.grid}>
        <div className={styles.field}><label htmlFor={`${id}-store`}>Tienda *</label><select id={`${id}-store`} value={storeId} onChange={event => onStoreChange(event.target.value)} required><option value="">Selecciona tienda</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name} · {store.chain_name}</option>)}</select></div>
        <div className={styles.field}><label htmlFor={`${id}-date`}>Fecha de venta *</label><input id={`${id}-date`} type="date" value={date} onChange={event => setDate(event.target.value)} required /></div>
      </div></fieldset>
      <fieldset className={styles.group} disabled={saving || !storeId || sellerLoading || !!sellerError}>
        <legend>Vendedor Sears</legend>
        <div className={styles.field}>
          <label htmlFor={`${id}-seller`}>Vendedor directo de Sears {sellerExempt?"(opcional)":"*"}</label>
          <select id={`${id}-seller`} required={!sellerExempt} value={sellerId} onChange={event => setSellerId(event.target.value)}>
            <option value="">{sellerLoading ? "Cargando vendedores…" : "Selecciona vendedor"}</option>
            {sellers.map(seller => <option key={seller.id} value={seller.id}>{seller.full_name} · {seller.seller_number}</option>)}
          </select>
          {!sellerLoading && storeId && !sellerError && !sellerExempt && sellers.length === 0 && <p className={styles.help}>No hay vendedores activos en esta tienda. Contacta a tu supervisor antes de registrar la venta.</p>}
          {sellerExempt && <p className={styles.help}>Sucursal con excepción autorizada: puedes guardar sin vendedor; esta venta no generará incentivo.</p>}
          {selectedSeller && <p className={styles.help}>Banco: {selectedSeller.bank_name || "Sin dato"} · CLABE: {selectedSeller.bank_last4 ? `•••• ${selectedSeller.bank_last4}` : "Sin dato"}</p>}
        </div>
      </fieldset>
      {sellerError && <div className={styles.error} role="alert">{sellerError}<button className={styles.retry} type="button" onClick={() => setSellerRetry(value => value+1)}>Reintentar</button></div>}
      <fieldset className={styles.group} disabled={saving}>
        <legend>Ticket</legend>
        <div className={styles.field}><label htmlFor={`${id}-ticket`}>Número de ticket *</label><input id={`${id}-ticket`} required value={ticket} onChange={event => setTicket(event.target.value)} /></div>
      </fieldset>
      {rows.map((row, index) => <SearsProductFields key={row.key} row={row} index={index} products={products} loading={loading}
        catalogError={catalogError} disabled={saving || loading || !!catalogError} canRemove={rows.length > 1}
        onChange={patch => updateRow(row.key, patch)} onRemove={() => removeRow(row.key)} />)}

      {catalogError && <div className={styles.error} role="alert">{catalogError}<button className={styles.retry} type="button" onClick={() => setRetry(value => value + 1)}>Volver a cargar catálogo</button></div>}
      <button className={searchStyles.addProduct} type="button" disabled={saving || loading || !!catalogError} onClick={addRow}>+ Agregar otro producto</button>
      <div className={searchStyles.ticketTotal} aria-live="polite">
        <div><span>{rows.length} {rows.length === 1 ? "producto" : "productos"} · {totalUnits} {totalUnits === 1 ? "unidad" : "unidades"}</span><small>Ticket único</small></div>
        <div><small>Importe total (MXN)</small><strong>{completeTotal ? money(totalCents / 100) : "—"}</strong></div>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <button className={styles.save} type="submit" disabled={saving || loading || !!catalogError || sellerLoading || !!sellerError || (!selectedSeller && !sellerExempt)}>{saving ? "Guardando venta…" : "Guardar venta"}</button>
    </form>
  </div>;
}

function SearsProductFields({ row, index, products, loading, catalogError, disabled, canRemove, onChange, onRemove }: {
  row: DraftRow; index: number; products: SearsProduct[]; loading: boolean; catalogError: string;
  disabled: boolean; canRemove: boolean; onChange: (patch: Partial<SearsProductDraft>) => void; onRemove: () => void;
}) {
  const id = useId();
  const { query, manualType, manualModel, manualSize } = row;
  const matched = findSearsProduct(products, query);
  const results = searchSearsProducts(products, query);
  const direct = !loading && !catalogError && !matched && results.length === 0 && /^\d{6,14}$/.test(query.trim());
  const changeQuery = (value: string) => onChange({ query: value, manualType: "", manualModel: "", manualSize: "" });
  return (
    <fieldset className={`${styles.group} ${styles.product}`} disabled={disabled}><legend>Producto {index + 1}</legend><div className={styles.stack}>
        {canRemove && <button className={searchStyles.removeProduct} type="button" onClick={onRemove} aria-label={`Eliminar producto ${index + 1}`}>Quitar producto</button>}
        <div className={styles.field}><label htmlFor={`${id}-search`}>Buscar por SKU o modelo *</label><input id={`${id}-search`} type="search" autoComplete="off" placeholder="Ej. 40156009 o CASSAT" value={query} onChange={event => changeQuery(event.target.value)} required aria-describedby={`${id}-status`} /></div>
        {!matched && results.length > 0 && <><p className={styles.help}>Elige el producto y tamaño. Mostrando {Math.min(10, results.length)} de {results.length} opciones.</p><ul className={searchStyles.results} aria-label="Productos encontrados">{results.slice(0, 10).map(product => <li key={product.id}><button type="button" onClick={() => changeQuery(product.sku)}><strong>{product.model} · {product.size}</strong><span>SKU {product.sku}</span></button></li>)}</ul></>}
        {matched && <><div className={styles.field}><label htmlFor={`${id}-product`}>Producto / modelo</label><input id={`${id}-product`} readOnly value={matched.model} /></div><div className={styles.grid}><div className={styles.field}><label htmlFor={`${id}-sku`}>SKU</label><input id={`${id}-sku`} readOnly value={matched.sku} /></div><div className={styles.field}><label htmlFor={`${id}-size`}>Tamaño</label><input id={`${id}-size`} readOnly value={matched.size} /></div></div></>}
        {direct && <><div className={styles.field}><label htmlFor={`${id}-type`}>Tipo de producto *</label><select id={`${id}-type`} required value={manualType} onChange={event => onChange({ manualType: event.target.value })}><option value="">Selecciona tipo</option>{["COLCHÓN", "BOX", "COLCHÓN Y BOX", "COLCHÓN Y BOX CON BASE"].map(type => <option key={type}>{type}</option>)}</select></div><div className={styles.grid}><div className={styles.field}><label htmlFor={`${id}-manual-model`}>Modelo *</label><input id={`${id}-manual-model`} required value={manualModel} onChange={event => onChange({ manualModel: event.target.value })} /></div><div className={styles.field}><label htmlFor={`${id}-manual-size`}>Tamaño *</label><select id={`${id}-manual-size`} required value={manualSize} onChange={event => onChange({ manualSize: event.target.value })}><option value="">Selecciona tamaño</option>{["Individual", "Matrimonial", "Queen", "King"].map(size => <option key={size}>{size}</option>)}</select></div></div></>}
        <div className={styles.grid}>
          <div className={styles.field}><label htmlFor={`${id}-qty`}>Cantidad de piezas o juegos *</label><input id={`${id}-qty`} type="number" inputMode="numeric" min="1" max="2147483647" step="1" required value={row.quantity} onChange={event => onChange({ quantity: event.target.value })} /></div>
          <div className={styles.field}><label htmlFor={`${id}-amount`}>Importe total del producto (MXN) *</label><input id={`${id}-amount`} type="number" inputMode="decimal" min="0.01" step="0.01" required value={row.amount} onChange={event => onChange({ amount: event.target.value })} placeholder="0.00" /></div>
        </div>
        <p className={styles.help}>Importe de todas las unidades de este renglón, no el precio por unidad. Para el mismo SKU, ajusta la cantidad; cada juego completo cuenta como una unidad.</p>
      </div><p id={`${id}-status`} className={styles.status} aria-live="polite">{loading ? "Cargando catálogo de Sears…" : catalogError ? "Catálogo no disponible." : matched ? "Producto y tamaño completados desde el catálogo de Sears." : direct ? "SKU no encontrado. Completa el tipo de producto, modelo y tamaño." : query.trim() && !results.length ? "Sin coincidencias. Prueba otro modelo o escribe el SKU completo (solo números)." : "Escribe un SKU o modelo y selecciona la presentación correcta."}</p></fieldset>
  );
}
