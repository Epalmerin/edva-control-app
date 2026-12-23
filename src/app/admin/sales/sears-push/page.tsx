"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import SearsVendorCatalog, { type SearsStore } from "@/components/SearsVendorCatalog";
import { supabase } from "@/lib/supabase";
import { pushMonthRange, summarizePush, type PushSellerSummary } from "@/lib/sears-push-summary";

type Entry = { id:string; seller_id:string; seller_name:string; seller_number:string; store_id:string; sale_date:string; ticket_number:string; sku:string; sale_model:string; size:string; quantity:number; unit_amount:number|null; amount:number|null; status:string; reason:string|null; payment_id:string|null };
type Rate = { id:string; model:string; product_type:string; size:string; amount:number; valid_from:string };
type Payment = {id:string; payment_reference:string; paid_at:string; bank_name:string; bank_last4:string};
type SellerMeta = {id:string; store_id:string; full_name:string; seller_number:string; bank_name:string|null; bank_last4:string|null};
type PaymentDraft = {storeId:string; sellerId:string; seller:string; number:string; ids:string[]; totalCents:number; reference:string};
const statuses: Record<string,string> = { NEEDS_RATE:"Sin tarifa", REVIEW:"Por revisar", APPROVED:"Aprobado", PAID:"Pagado", CANCELLED:"Cancelado" };
const money = (n:number|null) => n===null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(n);
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const field = "w-full border rounded-xl px-3 py-2 bg-white text-neutral-900";
const button = "bg-neutral-900 text-white rounded-xl py-2 px-4 font-semibold text-sm disabled:opacity-50";
const errorText = (e:unknown) => e && typeof e==="object" && "message" in e?String(e.message):"No se pudo completar la operación.";
const emptyRate = () => ({model:"MUGA",product_type:"JUEGO",size:"Individual",amount:"",valid_from:today()});
export default function SearsPushPage() {
  const [tab,setTab] = useState<"cut"|"catalog"|"rates">("cut");
  const [month,setMonth] = useState("");
  const [store,setStore] = useState("");
  const [stores,setStores] = useState<SearsStore[]>([]);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [rates,setRates] = useState<Rate[]>([]);
  const [payments,setPayments] = useState<Payment[]>([]);
  const [sellerMeta,setSellerMeta] = useState<SellerMeta[]>([]);
  const [rate,setRate] = useState(emptyRate);
  const [status,setStatus] = useState("");
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const busyRef = useRef(false);
  const [loadedKey,setLoadedKey] = useState("");
  const [detailLimit,setDetailLimit] = useState(50);
  const [message,setMessage] = useState("");
  const [revision,refresh] = useState(0);
  const [payment,setPayment] = useState<PaymentDraft|null>(null);
  const [cancel,setCancel] = useState<{id:string;reason:string}|null>(null);
  const loadKey = JSON.stringify([tab,month,store,revision]);
  const ready = tab==="cut" && !loading && loadedKey===loadKey;
  const updating = tab==="cut" && loadedKey!==loadKey && loading;
  useEffect(()=>{
    let live=true;
    void supabase.rpc("sears_managed_stores").then(({data,error})=>{if(live){if(error)setMessage(error.message);else setStores(data||[]);}});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    let live=true;
    async function load(){
      setLoading(true); setLoadedKey(""); setEntries([]); setRates([]); setPayments([]); setSellerMeta([]); setDetailLimit(50);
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
        const range = pushMonthRange(month);
        const rows:Entry[]=[];
        // Keyset pagination avoids duplicates when new sales arrive during a read.
        let cursor:string|null=null;
        for(;;){
          let query=supabase.from("sears_push_entries").select("id,seller_id,seller_name,seller_number,store_id,sale_date,ticket_number,sku,sale_model,size,quantity,unit_amount,amount,status,reason,payment_id").order("id").limit(500);
          if(range)query=query.gte("sale_date",range.start).lt("sale_date",range.end);
          if(store)query=query.eq("store_id",store);
          if(cursor)query=query.gt("id",cursor);
          const {data,error}=await query;
          if(error)throw error;
          if(!live)return;
          rows.push(...(data||[]));
          if(!data||data.length<500)break;
          cursor=data[data.length-1].id;
        }
        // Payment references are linked by ID, not by the former payment cutoff.
        const paymentIds=[...new Set(rows.flatMap(e=>e.payment_id?[e.payment_id]:[]))];
        const sellerIds=[...new Set(rows.map(e=>e.seller_id))];
        const pay:Payment[]=[];
        const meta:SellerMeta[]=[];
        for(let i=0;i<paymentIds.length;i+=100){
          const {data,error}=await supabase.from("sears_push_payments").select("id,payment_reference,paid_at,bank_name,bank_last4").in("id",paymentIds.slice(i,i+100));
          if(error)throw error; if(!live)return; pay.push(...(data||[]));
        }
        for(let i=0;i<sellerIds.length;i+=100){
          // The page uses masked bank data. The full CLABE is only read for the admin Excel.
          const {data,error}=await supabase.from("sears_sellers").select("id,store_id,full_name,seller_number,bank_name,bank_last4").in("id",sellerIds.slice(i,i+100));
          if(error)throw error; if(!live)return; meta.push(...(data||[]));
        }
        if(live){
          setEntries(rows.sort((a,b)=>b.sale_date.localeCompare(a.sale_date)||a.seller_name.localeCompare(b.seller_name)||a.id.localeCompare(b.id)));
          setPayments(pay); setSellerMeta(meta); setLoadedKey(loadKey);
        }
      }catch(e){if(live)setMessage(errorText(e));}
      finally{if(live)setLoading(false);}
    }
    void load();return()=>{live=false;};
  },[tab,store,revision,month,loadKey]);
  const visible=ready?entries.filter(e=>!status||e.status===status):[];
  const names=useMemo(()=>new Map(stores.map(s=>[s.id,s.name])),[stores]);
  const sellerById=useMemo(()=>new Map(sellerMeta.map(s=>[s.id,s])),[sellerMeta]);
  const paymentById=useMemo(()=>new Map(payments.map(p=>[p.id,p])),[payments]);
  const storeName=(id:string)=>names.get(id)||id;
  const summary=useMemo(()=>summarizePush(ready?entries:[],id=>names.get(id)||id),[entries,ready,names]);
  const {totals,groups}=summary;
  const peso=(cents:number)=>money(cents/100);
  const sellerName=(g:PushSellerSummary)=>sellerById.get(g.sellerId)?.full_name||g.sellerName;
  const bankReady=(g:PushSellerSummary)=>{
    const meta=sellerById.get(g.sellerId);
    return Boolean(meta?.store_id===g.storeId&&meta.bank_name?.trim()&&/^\d{4}$/.test(meta.bank_last4||""));
  };
  function reloadCut(){
    setPayment(null);setCancel(null);setLoadedKey("");refresh(x=>x+1);
  }
  async function mutate(action:()=>PromiseLike<{error:unknown}>,success:string){
    if(busyRef.current)return;busyRef.current=true;setBusy(true);setMessage("");
    try{
      const {error}=await action();if(error)throw error;
      setMessage(success);reloadCut();
    }
    catch(e){setMessage(errorText(e));}
    finally{busyRef.current=false;setBusy(false);}
  }
  function review(id:string,action:string,reason:string|null=null){return mutate(()=>supabase.rpc("sears_review_push",{p_id:id,p_action:action,p_reason:reason}),"Registro actualizado.");}
  async function saveRate(e:React.FormEvent){
    e.preventDefault();if(!rate.amount.trim()||!Number.isFinite(Number(rate.amount))||Number(rate.amount)<0){setMessage("Captura una tarifa válida.");return;}
    await mutate(()=>supabase.from("sears_push_rates").insert({...rate,amount:Number(rate.amount)}),"Tarifa registrada. No modifica los incentivos ya calculados.");
  }
  async function exportExcel(){
    if(busyRef.current||!ready)return;busyRef.current=true;setBusy(true);setMessage("");
    try{
      const X=await import("xlsx");
      const file=X.utils.book_new();
      const allSellers=groups.flatMap(group=>group.sellers);
      // These amounts use the same aggregation as the screen.
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(allSellers.map(g=>({
        Tienda:storeName(g.storeId),Vendedor:sellerName(g),"No. vendedor":g.sellerNumber,
        "Pendiente acumulado":(g.reviewCents+g.approvedCents)/100,"Por revisar":g.reviewCents/100,
        "Aprobado por depositar":g.approvedCents/100,Pagado:g.paidCents/100,
        "Sin tarifa":g.missingCount,"Importes por verificar":g.invalidCount,
      }))),"Resumen por tienda");
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(visible.map(e=>{
        const p=e.payment_id?paymentById.get(e.payment_id):undefined;
        return {Tienda:storeName(e.store_id),Fecha:e.sale_date,Vendedor:e.seller_name,"No. vendedor":e.seller_number,Ticket:e.ticket_number,SKU:e.sku,Modelo:e.sale_model,Tamaño:e.size,Cantidad:e.quantity,"Push unitario":e.unit_amount,"Push total":e.amount,Estado:statuses[e.status],Referencia:p?.payment_reference||"",Motivo:e.reason||""};
      })), "Detalle");
      const approved=allSellers.filter(g=>g.approvedIds.length>0||g.invalidCount>0);
      const ids=[...new Set(approved.map(g=>g.sellerId))];
      const bankRows:{seller_id:string;clabe:string}[]=[];
      const currentSellers:SellerMeta[]=[];
      for(let i=0;i<ids.length;i+=100){
        const chunk=ids.slice(i,i+100);
        const [bank,seller]=await Promise.all([supabase.from("sears_seller_bank_details").select("seller_id,clabe").in("seller_id",chunk),supabase.from("sears_sellers").select("id,store_id,bank_name,bank_last4,full_name,seller_number").in("id",chunk)]);
        if(bank.error)throw bank.error;if(seller.error)throw seller.error;
        bankRows.push(...(bank.data||[]));currentSellers.push(...(seller.data||[]));
      }
      const bankMap=new Map(bankRows.map(b=>[b.seller_id,b.clabe]));
      const sellerMap=new Map(currentSellers.map(s=>[s.id,s]));
      const depositRows:object[]=[];
      const pendingRows:object[]=[];
      for(const g of approved){
        const s=sellerMap.get(g.sellerId);
        const clabe=bankMap.get(g.sellerId)||"";
        const valid=Boolean(s?.store_id===g.storeId&&s.bank_name?.trim()&&/^\d{18}$/.test(clabe)&&clabe.slice(-4)===s.bank_last4);
        const row={Tienda:storeName(g.storeId),Vendedor:s?.full_name||g.sellerName,Número:g.sellerNumber,Banco:s?.bank_name||"",CLABE:valid?clabe:"",Total:g.approvedCents/100,Registros:g.approvedIds.length};
        if(valid&&!g.invalidCount&&g.approvedIds.length)depositRows.push(row);
        else pendingRows.push({...row,Motivo:g.invalidCount?"Importe por verificar":"Datos bancarios incompletos"});
      }
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(depositRows),"Aprobados por pagar");
      X.utils.book_append_sheet(file,X.utils.json_to_sheet(pendingRows),"Pendiente datos bancarios");
      X.writeFile(file,"Push_Sears_"+(month||"acumulado")+".xlsx");
      setMessage("Archivo descargado. Contiene datos bancarios confidenciales.");
    }catch(e){setMessage(errorText(e));}
    finally{busyRef.current=false;setBusy(false);}
  }
  return <main className="min-h-screen bg-neutral-100 text-neutral-900 p-4 md:p-8">
    <div className="max-w-7xl mx-auto space-y-5">
      <Link className="text-sm underline" href="/admin/sales">Volver a Ventas</Link>
      <header><h1 className="text-2xl md:text-3xl font-black">Push Money · Sears</h1><p className="text-neutral-600 mt-1">Incentivos acumulados por sucursal y vendedor.</p></header>
      <nav className="flex flex-wrap gap-2">{([["cut","Acumulado por tienda"],["catalog","Vendedores"],["rates","Tabulador"]] as const).map(([key,label])=><button key={key} disabled={busy} onClick={()=>{setTab(key);setMessage("");setPayment(null);setCancel(null);}} className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab===key?"bg-red-600 text-white":"bg-white border"}`}>{label}</button>)}</nav>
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
        <div className="bg-white border rounded-2xl p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(210px,1fr)_minmax(210px,1fr)_auto] gap-3 items-end">
            <div className="min-w-0">
              <label htmlFor="push-month" className="text-sm font-medium">Mes de venta (opcional)</label>
              <div className="flex gap-2 items-center">
                <input id="push-month" className={field} type="month" value={month} disabled={busy} onChange={e=>{setMonth(e.target.value);setPayment(null);setCancel(null);setMessage("");}}/>
                {month&&<button type="button" className="border rounded-xl px-3 py-2 text-sm font-semibold" disabled={busy} onClick={()=>{setMonth("");setPayment(null);setCancel(null);setMessage("");}}>Todos</button>}
              </div>
            </div>
            <label className="text-sm font-medium">Sucursal<select className={field} value={store} disabled={busy} onChange={e=>{setStore(e.target.value);setPayment(null);setCancel(null);setMessage("");}}><option value="">Todas las tiendas</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <button type="button" className={button+" min-h-10"} disabled={busy||loading} onClick={()=>{setMessage("");reloadCut();}}>Actualizar</button>
          </div>
          <p className="text-sm text-neutral-600">{month?"Mostrando únicamente ventas del mes seleccionado. Quita el mes para consultar el saldo acumulado completo.":"Todos los meses · Incluye los incentivos de periodos anteriores que aún no se han pagado."}</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {[
            {label:"Pendiente acumulado",value:peso(totals.reviewCents+totals.approvedCents),focus:false},
            {label:"Por revisar",value:peso(totals.reviewCents),focus:false},
            {label:"Aprobado por depositar",value:peso(totals.approvedCents),focus:true},
            {label:"Pagado",value:peso(totals.paidCents),focus:false},
            {label:"Sin tarifa",value:String(totals.missingCount),focus:false},
          ].map(({label,value,focus})=><div className={`rounded-2xl border p-4 min-w-0 ${focus?"bg-green-50 border-green-300":"bg-white"}`} key={label}><p className="text-sm text-neutral-600">{label}</p><p className={`text-lg md:text-2xl font-bold tabular-nums break-words mt-1 ${focus?"text-green-800":""}`}>{ready?value:loading?"…":"—"}</p></div>)}
        </div>
        {ready&&totals.invalidCount>0&&<p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Hay {totals.invalidCount} registros con importe inválido. No se incluyen en el saldo ni se permite liquidar sus grupos hasta revisarlos.</p>}
        <div className="bg-white border rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap gap-3 justify-between items-start">
            <div><h2 className="text-xl font-bold">Acumulado por tienda y vendedor</h2><p className="text-sm text-neutral-600 mt-1">El importe aprobado por depositar excluye pagos realizados, cancelaciones e incentivos por revisar.</p></div>
            <button className={button} disabled={busy||!ready||!entries.length} onClick={()=>void exportExcel()}>Exportar Excel</button>
          </div>
          {!ready?(loading||updating?<p>Cargando acumulado…</p>:<p className="text-sm text-neutral-500">Acumulado no disponible. Presiona Actualizar.</p>):groups.length===0?<p className="text-sm text-neutral-500">No hay incentivos para las tiendas y fechas seleccionadas.</p>:<div className="space-y-4">
            {groups.map(group=><section key={group.storeId} className="border border-neutral-200 rounded-2xl overflow-hidden">
              <div className="bg-neutral-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="font-bold text-neutral-900">{storeName(group.storeId)}</h3><p className="text-xs text-neutral-600 mt-1">{group.sellers.length} {group.sellers.length===1?"vendedor":"vendedores"} · Pendiente: {peso(group.reviewCents+group.approvedCents)}</p></div>
                <div className="text-left md:text-right"><p className="text-xs text-neutral-600">Aprobado por depositar en tienda</p><p className="font-bold text-lg text-green-800 tabular-nums">{peso(group.approvedCents)}</p></div>
              </div>
              <div className="divide-y">
                {group.sellers.map(g=>{
                  const meta=sellerById.get(g.sellerId);
                  const bankOk=bankReady(g);
                  const selected=payment?.sellerId===g.sellerId&&payment?.storeId===g.storeId;
                  const canPay=g.approvedIds.length>0&&bankOk&&!g.invalidCount&&!busy&&ready;
                  return <div key={g.sellerId} className="p-4">
                    <div className="grid grid-cols-2 xl:grid-cols-[minmax(160px,1.8fr)_repeat(4,minmax(90px,1fr))_minmax(120px,1fr)] gap-3 xl:items-center">
                      <div className="col-span-2 xl:col-span-1 min-w-0">
                        <p className="font-semibold break-words">{sellerName(g)}</p>
                        <p className="text-xs text-neutral-500">Vendedor #{g.sellerNumber}</p>
                        {bankOk?<p className="text-xs text-neutral-500 mt-1 break-words">{meta?.bank_name} · •••• {meta?.bank_last4}</p>:<p className="text-xs text-amber-700 mt-1">Datos bancarios incompletos</p>}
                        {g.missingCount>0&&<p className="text-xs text-amber-700 mt-1">{g.missingCount} sin tarifa</p>}
                        {g.invalidCount>0&&<p className="text-xs text-red-700 mt-1">Importe por verificar</p>}
                      </div>
                      <div><p className="text-xs text-neutral-500">Pendiente acumulado</p><p className="font-bold tabular-nums">{peso(g.reviewCents+g.approvedCents)}</p></div>
                      <div><p className="text-xs text-neutral-500">Por revisar</p><p className="font-semibold tabular-nums">{peso(g.reviewCents)}</p><p className="text-xs text-neutral-500">{g.reviewCount} registros</p></div>
                      <div className="rounded-lg bg-green-50 px-2 py-1"><p className="text-xs font-medium text-green-800">Por depositar</p><p className="font-bold text-green-800 tabular-nums">{peso(g.approvedCents)}</p><p className="text-xs text-green-700">{g.approvedIds.length} aprobados</p></div>
                      <div><p className="text-xs text-neutral-500">Pagado</p><p className="font-semibold tabular-nums">{peso(g.paidCents)}</p></div>
                      <div className="col-span-2 xl:col-span-1">
                        {g.approvedIds.length>0?<button type="button" disabled={!canPay} className={button+" w-full"} onClick={()=>{setPayment({storeId:g.storeId,sellerId:g.sellerId,seller:sellerName(g),number:g.sellerNumber,ids:g.approvedIds,totalCents:g.approvedCents,reference:""});setCancel(null);}}>Registrar pago</button>:<p className="text-xs text-neutral-500">Sin saldo aprobado</p>}
                        {g.approvedIds.length>0&&!bankOk&&<p className="text-xs text-amber-700 mt-1">Completa los datos bancarios para registrar el pago.</p>}
                      </div>
                    </div>
                    {selected&&payment&&<form className="mt-4 p-4 border border-green-300 bg-green-50 rounded-xl space-y-3" onSubmit={event=>{event.preventDefault();if(!ready||!payment.reference.trim()||busyRef.current)return;void mutate(()=>supabase.rpc("sears_record_payment",{p_ids:payment.ids,p_reference:payment.reference}),"Pago registrado.");}}>
                      <p className="font-semibold">{payment.seller} · #{payment.number} · {peso(payment.totalCents)}</p>
                      <p className="text-sm text-neutral-700">{payment.ids.length} incentivos aprobados de {storeName(payment.storeId)}. Registra la referencia solo después de hacer la transferencia externa. La app no realiza pagos.</p>
                      <label className="block text-sm font-medium">Referencia de transferencia<input className={field} required maxLength={200} value={payment.reference} disabled={busy} onChange={event=>setPayment({...payment,reference:event.target.value})}/></label>
                      <div className="flex flex-wrap gap-2"><button className={button} disabled={busy||!ready||!payment.reference.trim()}>Confirmar pago realizado</button><button className="border rounded-xl px-3 py-2 bg-white text-sm" disabled={busy} type="button" onClick={()=>setPayment(null)}>Cerrar</button></div>
                    </form>}
                  </div>;
                })}
              </div>
            </section>)}
          </div>}
        </div>
        <div className="bg-white border rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-3 items-end"><div><h2 className="text-lg font-bold">Detalle de incentivos ({ready?visible.length:"—"})</h2><p className="text-sm text-neutral-600">El estado solo filtra el detalle; no cambia los saldos anteriores.</p></div>
          <label className="text-sm font-medium min-w-[180px]">Estado del detalle<select className={field} value={status} disabled={busy} onChange={e=>{setStatus(e.target.value);setDetailLimit(50);setCancel(null);}}><option value="">Todos</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
          {!ready?<p className="text-sm text-neutral-500">{loading?"Cargando…":"Detalle no disponible."}</p>:visible.length===0?<p className="text-sm text-neutral-500">No hay registros para este filtro.</p>:<div className="divide-y">{visible.slice(0,detailLimit).map(e=><div key={e.id} className="py-3 grid gap-2 md:grid-cols-[2fr_2fr_1fr_2fr] items-center text-sm"><div><p className="font-semibold">{e.seller_name} · #{e.seller_number}</p><p className="text-neutral-500">{storeName(e.store_id)} · {e.sale_date}</p></div><div><p>{e.sale_model} · {e.size}</p><p className="text-neutral-500">Ticket {e.ticket_number} · SKU {e.sku} · {e.quantity} u.</p></div><div><p className="font-bold">{money(e.amount)}</p><p className={e.status==="NEEDS_RATE"?"text-amber-700":"text-neutral-600"}>{statuses[e.status]}</p>{e.payment_id&&<p className="text-xs break-all">Ref. {paymentById.get(e.payment_id)?.payment_reference||"Registrada"}</p>}</div><div className="flex gap-2 flex-wrap">
            {e.status==="REVIEW"&&<button disabled={busy} className={button} onClick={()=>void review(e.id,"approve")}>Aprobar</button>}
            {e.status==="NEEDS_RATE"&&<button disabled={busy} className="border rounded-lg px-3 py-2" onClick={()=>void review(e.id,"recalculate")}>Recalcular</button>}
            {["REVIEW","APPROVED","NEEDS_RATE"].includes(e.status)&&<button disabled={busy} className="border rounded-lg px-3 py-2 text-red-700" onClick={()=>{setCancel({id:e.id,reason:""});setPayment(null);}}>Cancelar</button>}
            {e.reason&&<p className="text-xs break-words">{e.reason}</p>}
          </div>{cancel?.id===e.id&&<form className="md:col-span-4 flex flex-wrap gap-2" onSubmit={event=>{event.preventDefault();void review(e.id,"cancel",cancel.reason);}}><input className={field} required placeholder="Motivo de cancelación" value={cancel.reason} onChange={event=>setCancel({...cancel,reason:event.target.value})}/><button className={button} disabled={busy}>Confirmar cancelación</button><button type="button" className="border rounded-lg px-3 py-2" disabled={busy} onClick={()=>setCancel(null)}>Volver</button></form>}</div>)}</div>}
          {ready&&visible.length>detailLimit&&<button type="button" className="border rounded-xl px-4 py-2 text-sm font-semibold" onClick={()=>setDetailLimit(value=>value+50)}>Mostrar más ({visible.length-detailLimit} restantes)</button>}
        </div>
      </>}
    </div>
  </main>;
}
