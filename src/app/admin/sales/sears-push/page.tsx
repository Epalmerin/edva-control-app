"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SearsVendorCatalog, { type SearsStore } from "@/components/SearsVendorCatalog";
import { supabase } from "@/lib/supabase";

type Entry = { id:string; seller_id:string; seller_name:string; seller_number:string; store_id:string; sale_date:string; ticket_number:string; sku:string; sale_model:string; size:string; quantity:number; unit_amount:number|null; amount:number|null; status:string; reason:string|null; payment_id:string|null };
type Rate = { id:string; model:string; product_type:string; size:string; amount:number; valid_from:string };
type Payment = {id:string; payment_reference:string; paid_at:string; bank_name:string; bank_last4:string};
const statuses: Record<string,string> = { NEEDS_RATE:"Sin tarifa", REVIEW:"Por revisar", APPROVED:"Aprobado", PAID:"Pagado", CANCELLED:"Cancelado" };
const money = (n:number|null) => n===null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const field = "w-full border rounded-xl px-3 py-2 bg-white text-neutral-900";
const button = "bg-neutral-900 text-white rounded-xl py-2 px-4 font-semibold text-sm disabled:opacity-50";
const errorText = (e:unknown) => e && typeof e==="object" && "message" in e?String(e.message):"No se pudo completar la operación.";
const emptyRate = () => ({model:"MUGA",product_type:"JUEGO",size:"Individual",amount:"",valid_from:today()});
export default function SearsPushPage() {
  const [tab,setTab] = useState<"cut"|"catalog"|"rates">("cut");
  const [month,setMonth] = useState(today().slice(0,7));
  const [half,setHalf] = useState(today().slice(8,10)<="15"?"01":"16");
  const [store,setStore] = useState("");
  const [stores,setStores] = useState<SearsStore[]>([]);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [rates,setRates] = useState<Rate[]>([]);
  const [payments,setPayments] = useState<Payment[]>([]);
  const [rate,setRate] = useState(emptyRate);
  const [status,setStatus] = useState("");
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [revision,refresh] = useState(0);
  const [payment,setPayment] = useState<{seller:string;ids:string[];total:number;reference:string}|null>(null);
  const [cancel,setCancel] = useState<{id:string;reason:string}|null>(null);
  const period = `${month}-${half}`;
  useEffect(()=>{
    let live=true;
    void supabase.rpc("sears_managed_stores").then(({data,error})=>{if(live){if(error)setMessage(error.message);else setStores(data||[]);}});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    let live=true;
    async function load(){
      setLoading(true); setEntries([]); setRates([]); setPayments([]);
      try {
        if(tab==="catalog")return;
        if(tab==="rates"){
          const rows:Rate[]=[];
          for(let start=0;;start+=500){
            const {data,error}=await supabase.from("sears_push_rates").select("*").order("id").range(start,start+499);
            if(error)throw error; rows.push(...(data||[])); if(!data||data.length<500)break;
          }
          if(live)setRates(rows.sort((a,b)=>a.model.localeCompare(b.model)||a.product_type.localeCompare(b.product_type)||a.size.localeCompare(b.size)||b.valid_from.localeCompare(a.valid_from)));
          return;
        }
        if(!month)return;
        const rows:Entry[]=[];
        for(let start=0;;start+=500){
          let query=supabase.from("sears_push_entries").select("id,seller_id,seller_name,seller_number,store_id,sale_date,ticket_number,sku,sale_model,size,quantity,unit_amount,amount,status,reason,payment_id").eq("period_start",period).order("id").range(start,start+499);
          if(store)query=query.eq("store_id",store);
          const {data,error}=await query;
          if(error)throw error; rows.push(...(data||[])); if(!data||data.length<500)break;
        }
        const pay:Payment[]=[];
        for(let start=0;;start+=500){
          const {data,error}=await supabase.from("sears_push_payments").select("id,payment_reference,paid_at,bank_name,bank_last4").eq("period_start",period).order("id").range(start,start+499);
          if(error)throw error; pay.push(...(data||[])); if(!data||data.length<500)break;
        }
        if(live){setEntries(rows.sort((a,b)=>b.sale_date.localeCompare(a.sale_date)||a.seller_name.localeCompare(b.seller_name)));setPayments(pay);}
      }catch(e){if(live)setMessage(errorText(e));}
      finally{if(live)setLoading(false);}
    }
    void load();return()=>{live=false;};
  },[tab,period,store,revision,month]);
  const visible=entries.filter(e=>!status||e.status===status);
  const total=(s:string)=>entries.filter(e=>e.status===s).reduce((n,e)=>n+Number(e.amount||0),0);
  const groups=Object.values(entries.filter(e=>e.status==="APPROVED").reduce<Record<string,{seller:string;number:string;ids:string[];total:number}>>((all,e)=>{
    const group=all[e.seller_id]??={seller:e.seller_name,number:e.seller_number,ids:[],total:0}; group.ids.push(e.id);group.total+=Number(e.amount||0);return all;
  },{}));
  const storeName=(id:string)=>stores.find(s=>s.id===id)?.name||id;
  async function mutate(action:()=>PromiseLike<{error:unknown}>,success:string){
    if(busy)return;setBusy(true);setMessage("");
    try{const {error}=await action();if(error)throw error;setMessage(success);setCancel(null);setPayment(null);refresh(x=>x+1);}
    catch(e){setMessage(errorText(e));}
    finally{setBusy(false);}
  }
  function review(id:string,action:string,reason:string|null=null){return mutate(()=>supabase.rpc("sears_review_push",{p_id:id,p_action:action,p_reason:reason}),"Registro actualizado.");}
  async function saveRate(e:React.FormEvent){
    e.preventDefault();if(!rate.amount.trim()||!Number.isFinite(Number(rate.amount))||Number(rate.amount)<0){setMessage("Captura una tarifa válida.");return;}
    await mutate(()=>supabase.from("sears_push_rates").insert({...rate,amount:Number(rate.amount)}),"Tarifa registrada. No modifica los incentivos ya calculados.");
  }
  async function exportExcel(){
    if(busy||loading)return;setBusy(true);
    try{
      const X=await import("xlsx");
      const file=X.utils.book_new();
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(visible.map(e=>{
        const p=payments.find(p=>p.id===e.payment_id);
        return {Tienda:storeName(e.store_id),Fecha:e.sale_date,Vendedor:e.seller_name,"No. vendedor":e.seller_number,Ticket:e.ticket_number,SKU:e.sku,Modelo:e.sale_model,Tamaño:e.size,Cantidad:e.quantity,"Push unitario":e.unit_amount,"Push total":e.amount,Estado:statuses[e.status],Referencia:p?.payment_reference||"",Motivo:e.reason||""};
      })), "Detalle");
      // Full bank details are restricted to administrator RLS; only approved sellers are included.
      const ids=[...new Set(entries.filter(e=>e.status==="APPROVED").map(e=>e.seller_id))];
      const bankRows:{seller_id:string;clabe:string}[]=[];
      const sellers:{id:string;bank_name:string|null;full_name:string;seller_number:string;store_id:string}[]=[];
      for(let i=0;i<ids.length;i+=100){
        const chunk=ids.slice(i,i+100);
        const [bank,seller]=await Promise.all([supabase.from("sears_seller_bank_details").select("seller_id,clabe").in("seller_id",chunk),supabase.from("sears_sellers").select("id,bank_name,full_name,seller_number,store_id").in("id",chunk)]);
        if(bank.error)throw bank.error;if(seller.error)throw seller.error;
        bankRows.push(...(bank.data||[]));sellers.push(...(seller.data||[]));
      }
      const summary=ids.map(id=>{const s=sellers.find(v=>v.id===id);return {Tienda:s?storeName(s.store_id):"",Vendedor:s?.full_name||"",Número:s?.seller_number||"",Banco:s?.bank_name||"",CLABE:bankRows.find(b=>b.seller_id===id)?.clabe||"",Total:entries.filter(e=>e.seller_id===id&&e.status==="APPROVED").reduce((n,e)=>n+Number(e.amount||0),0)};});
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(summary.filter(s=>s.Banco && /^\d{18}$/.test(s.CLABE))),"Aprobados por pagar");
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(summary.filter(s=>!s.Banco || !/^\d{18}$/.test(s.CLABE))),"Pendiente datos bancarios");
      X.writeFile(file,`Push_Sears_${period}.xlsx`);
      setMessage("Archivo descargado. Contiene datos bancarios confidenciales.");
    }catch(e){setMessage(errorText(e));}finally{setBusy(false);}
  }
  return <main className="min-h-screen bg-neutral-100 text-neutral-900 p-4 md:p-8">
    <div className="max-w-7xl mx-auto space-y-5">
      <Link className="text-sm underline" href="/admin/sales">Volver a Ventas</Link>
      <header><h1 className="text-2xl md:text-3xl font-black">Push Money · Sears</h1><p className="text-neutral-600 mt-1">Control quincenal de incentivos a vendedores Sears.</p></header>
      <nav className="flex flex-wrap gap-2">{([["cut","Corte quincenal"],["catalog","Vendedores"],["rates","Tabulador"]] as const).map(([key,label])=><button key={key} disabled={busy} onClick={()=>{setTab(key);setMessage("");setPayment(null);setCancel(null);}} className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab===key?"bg-red-600 text-white":"bg-white border"}`}>{label}</button>)}</nav>
      {message&&<p role="status" className="bg-white border rounded-xl p-3 text-sm">{message}</p>}
      {tab==="catalog"&&<SearsVendorCatalog admin/>}
      {tab==="rates"&&<div className="space-y-4">
        <form className="bg-white p-4 rounded-2xl border space-y-3" onSubmit={saveRate}><h2 className="font-bold">Nueva vigencia de tarifa</h2><p className="text-sm text-neutral-600">No cambia importes históricos. Las combinaciones sin tarifa requieren revisión.</p><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="text-sm">Modelo<select className={field} value={rate.model} onChange={e=>setRate({...rate,model:e.target.value})}>{["MUGA","CASSAT","SECRET","LIPA","COLLINS","MACAO","NASTE"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label className="text-sm">Tipo<select className={field} value={rate.product_type} onChange={e=>setRate({...rate,product_type:e.target.value})}>{["COLCHON","BOX","JUEGO"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label className="text-sm">Tamaño<select className={field} value={rate.size} onChange={e=>setRate({...rate,size:e.target.value})}>{["Individual","Matrimonial","Queen","King"].map(v=><option key={v}>{v}</option>)}</select></label>
          <label className="text-sm">Importe por unidad<input className={field} required type="number" min="0" step="0.01" value={rate.amount} onChange={e=>setRate({...rate,amount:e.target.value})}/></label>
          <label className="text-sm">Vigente desde<input className={field} required type="date" value={rate.valid_from} onChange={e=>setRate({...rate,valid_from:e.target.value})}/></label></div><button className={button} disabled={busy}>Guardar tarifa</button>
        </form>
        <div className="bg-white rounded-2xl border p-4 overflow-x-auto"><h2 className="font-bold mb-3">Historial del tabulador</h2>{loading?<p>Cargando…</p>:<table className="w-full text-sm text-left whitespace-nowrap"><thead><tr>{["Modelo","Tipo","Tamaño","Importe","Desde"].map(t=><th className="p-2" key={t}>{t}</th>)}</tr></thead><tbody>{rates.map(r=><tr key={r.id} className="border-t"><td className="p-2">{r.model}</td><td className="p-2">{r.product_type}</td><td className="p-2">{r.size}</td><td className="p-2">{money(r.amount)}</td><td className="p-2">{r.valid_from}</td></tr>)}</tbody></table>}</div>
      </div>}
      {tab==="cut"&&<>
        <div className="bg-white border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-sm font-medium">Mes<input className={field} type="month" value={month} disabled={busy} onChange={e=>{setMonth(e.target.value);setPayment(null);setCancel(null);}}/></label>
          <label className="text-sm font-medium">Quincena<select className={field} value={half} disabled={busy} onChange={e=>{setHalf(e.target.value);setPayment(null);setCancel(null);}}><option value="01">1 al 15</option><option value="16">16 al fin de mes</option></select></label>
          <label className="text-sm font-medium">Sucursal<select className={field} value={store} disabled={busy} onChange={e=>{setStore(e.target.value);setPayment(null);setCancel(null);}}><option value="">Todas</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="text-sm font-medium">Estado<select className={field} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[["Por revisar",money(total("REVIEW"))],["Aprobado por pagar",money(total("APPROVED"))],["Pagado",money(total("PAID"))],["Sin tarifa",String(entries.filter(e=>e.status==="NEEDS_RATE").length)]].map(([label,value])=><div className="bg-white border rounded-2xl p-4" key={label}><p className="text-sm text-neutral-500">{label}</p><p className="text-xl md:text-2xl font-bold tabular-nums">{loading?"…":value}</p></div>)}
        </div>
        <div className="bg-white border rounded-2xl p-4"><div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="text-lg font-bold">Liquidación por vendedor</h2><button className={button} disabled={busy||loading||!entries.length} onClick={()=>void exportExcel()}>Exportar Excel</button></div>
          <p className="text-sm text-neutral-600 mt-1">Registra la referencia solo después de hacer la transferencia externa. El sistema no realiza pagos.</p>
          {loading?<p className="mt-3">Cargando…</p>:groups.length===0?<p className="text-sm mt-3">No hay incentivos aprobados por pagar.</p>:<div className="divide-y mt-3">{groups.map(g=><div key={g.ids[0]} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-semibold">{g.seller} · #{g.number}</p><p className="text-sm text-neutral-500">{g.ids.length} registros · {money(g.total)}</p></div><button disabled={busy} className="border rounded-xl px-3 py-2 text-sm font-semibold" onClick={()=>{setPayment({...g,reference:""});setCancel(null);}}>Registrar pago</button></div>)}</div>}
          {payment&&<form className="mt-4 p-4 border border-red-200 rounded-xl space-y-3" onSubmit={e=>{e.preventDefault();void mutate(()=>supabase.rpc("sears_record_payment",{p_ids:payment.ids,p_reference:payment.reference}),"Pago registrado.");}}>
            <p className="font-semibold">{payment.seller} · {money(payment.total)}</p><label className="text-sm">Referencia de transferencia<input className={field} required maxLength={200} value={payment.reference} onChange={e=>setPayment({...payment,reference:e.target.value})}/></label><div className="flex gap-2"><button className={button} disabled={busy}>Confirmar pago realizado</button><button className="border rounded-xl px-3" disabled={busy} type="button" onClick={()=>setPayment(null)}>Cerrar</button></div></form>}
        </div>
        <div className="bg-white border rounded-2xl p-4 space-y-3"><h2 className="text-lg font-bold">Detalle de incentivos ({visible.length})</h2>
          {loading?<p>Cargando…</p>:visible.length===0?<p className="text-sm text-neutral-500">No hay registros para este filtro.</p>:<div className="divide-y">{visible.map(e=><div key={e.id} className="py-3 grid gap-2 md:grid-cols-[2fr_2fr_1fr_2fr] items-center text-sm"><div><p className="font-semibold">{e.seller_name} · #{e.seller_number}</p><p className="text-neutral-500">{storeName(e.store_id)} · {e.sale_date}</p></div><div><p>{e.sale_model} · {e.size}</p><p className="text-neutral-500">Ticket {e.ticket_number} · SKU {e.sku} · {e.quantity} u.</p></div><div><p className="font-bold">{money(e.amount)}</p><p className={e.status==="NEEDS_RATE"?"text-amber-700":"text-neutral-600"}>{statuses[e.status]}</p>{e.payment_id&&<p className="text-xs break-all">Ref. {payments.find(p=>p.id===e.payment_id)?.payment_reference||"Registrada"}</p>}</div><div className="flex gap-2 flex-wrap">
            {e.status==="REVIEW"&&<button disabled={busy} className={button} onClick={()=>void review(e.id,"approve")}>Aprobar</button>}
            {e.status==="NEEDS_RATE"&&<button disabled={busy} className="border rounded-lg px-3 py-2" onClick={()=>void review(e.id,"recalculate")}>Recalcular</button>}
            {["REVIEW","APPROVED","NEEDS_RATE"].includes(e.status)&&<button disabled={busy} className="border rounded-lg px-3 py-2 text-red-700" onClick={()=>{setCancel({id:e.id,reason:""});setPayment(null);}}>Cancelar</button>}
            {e.reason&&<p className="text-xs break-words">{e.reason}</p>}
          </div>{cancel?.id===e.id&&<form className="md:col-span-4 flex flex-wrap gap-2" onSubmit={event=>{event.preventDefault();void review(e.id,"cancel",cancel.reason);}}><input className={field} required placeholder="Motivo de cancelación" value={cancel.reason} onChange={event=>setCancel({...cancel,reason:event.target.value})}/><button className={button} disabled={busy}>Confirmar cancelación</button><button type="button" className="border rounded-lg px-3 py-2" disabled={busy} onClick={()=>setCancel(null)}>Volver</button></form>}</div>)}</div>}
        </div>
      </>}
    </div>
  </main>;
}
