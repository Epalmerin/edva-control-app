"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import SearsVendorImport from "./SearsVendorImport";

export type SearsStore = { id: string; name: string };
export type SearsSeller = { id: string; store_id: string; seller_number: string; full_name: string; bank_name: string | null; bank_last4: string | null; active: boolean; seller_role: "VENDEDOR"|"GERENTE" };
const empty = { id: "", seller_number: "", full_name: "", bank_name: "", clabe: "", active: false, seller_role: "VENDEDOR" as "VENDEDOR"|"GERENTE" };
const field = "w-full border border-neutral-300 rounded-xl px-3 py-2 bg-white text-neutral-900";
const button = "rounded-xl px-4 py-2 font-semibold bg-neutral-900 text-white disabled:opacity-50";
const errorText = (error: unknown) => error && typeof error === "object" && "message" in error ? String(error.message) : "No se pudo completar la operación.";

export default function SearsVendorCatalog({ admin = false }: { admin?: boolean }) {
  const [stores, setStores] = useState<SearsStore[]>([]);
  const [store, setStore] = useState("");
  const [sellers, setSellers] = useState<SearsSeller[]>([]);
  const [form, setForm] = useState(empty);
  const [filter, setFilter] = useState("");
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fullBank, setFullBank] = useState("");
  useEffect(() => {
    let live = true;
    void supabase.rpc("sears_managed_stores").then(({data,error}) => {
      if (!live) return;
      if (error) setMessage(error.message);
      else setStores(data || []);
    });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    let live = true;
    async function load() {
      setLoading(true); setSellers([]); setFullBank("");
      try {
        if (!store) return;
        const {data,error} = await supabase.from("sears_sellers").select("id,store_id,seller_number,full_name,bank_name,bank_last4,active,seller_role").eq("store_id",store).order("full_name");
        if (error) throw error;
        if (live) setSellers(data || []);
      } catch (e) { if (live) setMessage(errorText(e)); }
      finally { if (live) setLoading(false); }
    }
    void load(); return () => { live = false; };
  }, [store,revision]);
  function edit(row: SearsSeller) {
    setForm({id:row.id,seller_number:row.seller_number,full_name:row.full_name,bank_name:row.bank_name || "",clabe:"",active:row.active,seller_role:row.seller_role}); setFullBank(""); setMessage("");
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!store || busy) return; setBusy(true); setMessage(""); setFullBank("");
    try {
      const {error} = await supabase.rpc("sears_save_seller",{p_id:form.id || null,p_store:store,p_number:form.seller_number,p_name:form.full_name,p_bank:form.bank_name,p_clabe:form.clabe || null,p_active:form.active,p_role:form.seller_role});
      if (error) throw error;
      setForm(empty); setMessage("Vendedor guardado."); refresh(x=>x+1);
    } catch(e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }
  async function reveal() {
    if (!admin || !form.id || busy) return;
    setBusy(true); setFullBank("");
    try {
      const {data,error} = await supabase.from("sears_seller_bank_details").select("clabe").eq("seller_id",form.id).maybeSingle();
      if (error) throw error;
      setFullBank(data?.clabe || "No registrada");
    } catch(e) { setMessage(errorText(e)); } finally { setBusy(false); }
  }
  const current = sellers.find(x=>x.id===form.id);
  const canEnterBank = admin || !current?.bank_last4;
  return <div className="space-y-4">
    {admin && <SearsVendorImport stores={stores} onImported={()=>refresh(x=>x+1)}/>}
    <div className="bg-white border rounded-2xl p-4">
      <label className="block text-sm font-semibold mb-1" htmlFor="sears-catalog-store">Sucursal Sears</label>
      <select id="sears-catalog-store" className={field} value={store} disabled={busy} onChange={e=>{setStore(e.target.value);setForm(empty);setFullBank("");setMessage("");setFilter("");}}>
        <option value="">Selecciona sucursal</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </div>
    {message && <p role="status" className="rounded-xl bg-neutral-100 p-3 text-sm">{message}</p>}
    {store && <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <form onSubmit={save} className="space-y-3 bg-white border rounded-2xl p-4 self-start">
        <h2 className="font-bold text-lg">{form.id?"Editar vendedor":"Nuevo vendedor"}</h2>
        <label className="block text-sm font-medium">Número Sears<input required maxLength={50} className={field} value={form.seller_number} disabled={!!form.id || busy} onChange={e=>setForm({...form,seller_number:e.target.value})}/></label>
        <label className="block text-sm font-medium">Nombre completo<input required maxLength={200} className={field} value={form.full_name} disabled={busy} onChange={e=>setForm({...form,full_name:e.target.value})}/></label>
        <label className="block text-sm font-medium">Clasificación<select className={field} value={form.seller_role} disabled={busy} onChange={e=>setForm({...form,seller_role:e.target.value as "VENDEDOR"|"GERENTE"})}><option value="VENDEDOR">Vendedor</option><option value="GERENTE">Gerente</option></select></label>
        <label className="block text-sm font-medium">Banco<input className={field} value={form.bank_name} disabled={busy || !canEnterBank} onChange={e=>setForm({...form,bank_name:e.target.value})}/></label>
        {canEnterBank && <label className="block text-sm font-medium">CLABE (18 dígitos){current?.bank_last4 && " · dejar vacía para conservar"}<input className={field} type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{18}" maxLength={18} disabled={busy} value={form.clabe} onChange={e=>setForm({...form,clabe:e.target.value})}/></label>}
        {current?.bank_last4 && <p className="text-sm text-neutral-600">CLABE registrada: •••• {current.bank_last4}</p>}
        {admin && form.id && <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} className="text-sm underline" onClick={()=>fullBank?setFullBank(""):void reveal()}>{fullBank?"Ocultar CLABE":"Consultar CLABE completa"}</button>{fullBank && <span className="break-all font-mono text-sm">{fullBank}</span>}</div>}
        <label className="flex gap-2 items-center text-sm font-medium"><input type="checkbox" checked={form.active} disabled={busy} onChange={e=>setForm({...form,active:e.target.checked})}/> Registro activo</label>
        <p className="text-xs text-neutral-500">Los gerentes no se ofrecen en ventas. Un vendedor activo puede registrar ventas sin CLABE, pero no se puede registrar su pago hasta completar los datos.</p>
        <div className="flex flex-wrap gap-2"><button className={button} disabled={busy || loading}>{busy?"Guardando…":"Guardar vendedor"}</button>{form.id && <button type="button" disabled={busy} className="border rounded-xl px-4 py-2" onClick={()=>{setForm(empty);setFullBank("");}}>Nuevo</button>}</div>
      </form>
      <div className="bg-white border rounded-2xl p-4 min-w-0">
        <div className="flex justify-between items-center gap-2 flex-wrap mb-3"><h2 className="font-bold text-lg">Vendedores ({sellers.filter(s=>s.active && s.seller_role==="VENDEDOR").length} activos)</h2><input className={field} placeholder="Buscar nombre o número" value={filter} onChange={e=>setFilter(e.target.value)}/></div>
        {loading?<p>Cargando…</p>:sellers.length===0?<p className="text-sm text-neutral-500">No hay vendedores registrados.</p>:<div className="divide-y">{sellers.filter(s=>`${s.full_name} ${s.seller_number}`.toLowerCase().includes(filter.toLowerCase())).map(s=><div key={s.id} className="flex flex-wrap justify-between gap-3 py-3 items-center"><div className="min-w-0"><p className="font-semibold break-words">{s.full_name}</p><p className="text-sm text-neutral-500">#{s.seller_number} · {s.seller_role} · {s.bank_name || "Sin banco"} · {s.bank_last4?`•••• ${s.bank_last4}`:"Sin CLABE"}</p><span className={s.active?"text-green-700 text-xs":"text-neutral-500 text-xs"}>{s.active?"Activo":"Inactivo"}</span></div><button type="button" className="border rounded-lg px-3 py-2 text-sm" disabled={busy} onClick={()=>edit(s)}>Editar</button></div>)}</div>}
      </div>
    </div>}
  </div>;
}
