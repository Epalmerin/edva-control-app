"use client";
import { useMemo,useState } from "react";
import { supabase } from "@/lib/supabase";
import type { SearsStore } from "./SearsVendorCatalog";

type Row={line:number;store:string;number:string;name:string;bank:string;clabe:string;kind:string;numericBank:boolean};
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
const keyOf=(s:string)=>normalize(s).replace(/^SEARS /,"");
const field="border rounded-xl p-2 w-full bg-white";
export default function SearsVendorImport({stores,onImported}:{stores:SearsStore[];onImported:()=>void}){
 const [rows,setRows]=useState<Row[]>([]);
 const [mapping,setMapping]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false);
 const [active,setActive]=useState(false);
 const [message,setMessage]=useState("");
 const [open,setOpen]=useState(false);
 const [confirmed,setConfirmed]=useState(false);
 const [fileName,setFileName]=useState("");
 const storeNames=useMemo(()=>[...new Set(rows.filter(r=>r.kind==="VENDEDOR").map(r=>r.store))].sort(),[rows]);
 const evaluated=useMemo(()=>{
   const counts=new Map<string,number>();
   rows.filter(r=>r.kind==="VENDEDOR").forEach(r=>{const s=mapping[r.store];if(s){const k=s+"|"+r.number;counts.set(k,(counts.get(k)||0)+1);}});
   return rows.map(r=>({...r,storeId:mapping[r.store]||"",issue:r.kind!=="VENDEDOR"?"Clase distinta de vendedor":!mapping[r.store]?"Tienda sin homologar":!r.number||!r.name?"Nombre o número faltante":(counts.get(mapping[r.store]+"|"+r.number)||0)>1?"Número duplicado en la sucursal":r.numericBank?"CLABE numérica: Excel puede perder precisión":!r.bank||!/^\d{18}$/.test(r.clabe)?"Datos bancarios incompletos o incorrectos":""}));
 },[rows,mapping]);
 const accepted=evaluated.filter(r=>!r.issue);
 async function read(file:File){
   setBusy(true);setMessage("");setRows([]);setMapping({});setActive(false);setConfirmed(false);setFileName(file.name);
   try{
     const X=await import("xlsx");
     const wb=X.read(await file.arrayBuffer(),{type:"array"});
     const ws=wb.Sheets[wb.SheetNames[0]];
     const cells=X.utils.sheet_to_json<unknown[]>(ws,{header:1,defval:"",raw:true,blankrows:true});
     const header=cells.findIndex(row=>row.some(c=>normalize(String(c))==="CLABE INTERBANCARIA")&&row.some(c=>normalize(String(c))==="NOMBRE TIENDA"));
     if(header<0)throw Error("No se identificaron los encabezados Nombre Tienda y Clabe Interbancaria.");
     const names=cells[header].map(c=>normalize(String(c)));
     const column=(name:string)=>{const i=names.indexOf(name);if(i===-1)throw Error("Falta la columna "+name);return i;};
     const indices={store:column("NOMBRE TIENDA"),number:column("VENDEDOR"),name:column("NOMBRE"),bank:column("BANCO"),clabe:column("CLABE INTERBANCARIA"),kind:column("CLASE")};
     const loaded=cells.slice(header+1).flatMap((row,i)=>{
       const str=(index:number)=>String(row[index]??"").trim();
       if(!str(indices.store)||!str(indices.name)||!str(indices.number))return [];
       // Never reconstruct a potentially rounded numeric CLABE or guess leading zeroes.
       const clabe=str(indices.clabe).replace(/\s+/g,"");
       return [{line:header+i+2,store:str(indices.store),number:str(indices.number),name:str(indices.name),bank:str(indices.bank),clabe,kind:normalize(str(indices.kind)),numericBank:typeof row[indices.clabe]==="number"}];
     });
     if(loaded.length>5000)throw Error("El archivo supera 5,000 filas.");
     const map:Record<string,string>={};
     for(const name of new Set(loaded.map(r=>r.store))){
       const exact=stores.filter(s=>keyOf(s.name)===keyOf(name));
       if(exact.length===1)map[name]=exact[0].id;
     }
     setMapping(map);setRows(loaded);setMessage("Revisa las coincidencias de tiendas antes de importar.");
   }catch(e){setMessage(e instanceof Error?e.message:"No se pudo leer el archivo.");}
   finally{setBusy(false);}
 }
 async function submit(){
   if(busy||!accepted.length||!confirmed||accepted.length>500)return;
   setBusy(true);setMessage("");
   try{
     const {data,error}=await supabase.rpc("sears_import_sellers",{p_rows:accepted.map(r=>({store_id:r.storeId,seller_number:r.number,full_name:r.name,bank_name:r.bank,clabe:r.clabe})),p_activate:active});
     if(error)throw error;
     setMessage(`Importación terminada: ${data.created} nuevos, ${data.skipped} existentes sin cambios. ${active?"Nuevos vendedores activos.":"Nuevos vendedores inactivos."}`);
     setConfirmed(false);setRows([]);setMapping({});setFileName("");onImported();
   }catch(e){setMessage(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo importar.");}finally{setBusy(false);}
 }
 return <section className="bg-white border rounded-2xl p-4 space-y-3">
   <button type="button" className="font-semibold underline" disabled={busy} onClick={()=>{setOpen(!open);if(open){setRows([]);setMapping({});setFileName("");setMessage("");setConfirmed(false);}}}>{open?"Cerrar importación":"Importar catálogo desde Excel"}</button>
   {open&&<>
     <p className="text-sm text-neutral-600">Solo las filas de clase VENDEDOR, con datos completos y sucursal confirmada, podrán importarse. No sustituye vendedores existentes. El archivo no se almacena.</p>
     <input type="file" accept=".xlsx,.xls" disabled={busy} key={fileName||"empty"} onChange={e=>{const file=e.target.files?.[0];if(file)void read(file);}}/>
     {fileName&&<p className="text-xs text-neutral-500">{fileName}</p>}
     {rows.length>0&&<>
       <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm"><span>{rows.length} filas</span><span className="text-green-700">{accepted.length} listas</span><span className="text-amber-700">{rows.length-accepted.length} excluidas</span></div>
       <div className="max-h-72 overflow-auto border rounded-xl p-3 space-y-2">
         {storeNames.map(n=><label key={n} className="grid md:grid-cols-2 gap-2 items-center text-sm"><span>{n}</span><select className={field} disabled={busy} value={mapping[n]||""} onChange={e=>{setMapping({...mapping,[n]:e.target.value});setConfirmed(false);}}><option value="">Sin homologar (excluir)</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>)}
       </div>
       <details><summary className="text-sm font-semibold cursor-pointer">Revisar registros y exclusiones</summary><div className="max-h-80 overflow-auto divide-y mt-2">{evaluated.map(r=><div key={r.line} className="text-xs py-2"><p className="font-semibold">Fila {r.line} · {r.name} · #{r.number}</p><p>{r.store} · {r.bank||"Sin banco"} · {/^\d{18}$/.test(r.clabe)?`•••• ${r.clabe.slice(-4)}`:"CLABE no válida"} · {r.issue||"Lista"}</p></div>)}</div></details>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={active} onChange={e=>{setActive(e.target.checked);setConfirmed(false);}}/> Activar nuevos vendedores de inmediato (solo si el catálogo sigue vigente).</label>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo la homologación de tiendas y revisión de los registros válidos.</label>
       {accepted.length>500&&<p className="text-sm text-red-700">Divide el archivo en lotes de hasta 500 filas válidas.</p>}
       <button type="button" className="bg-neutral-900 rounded-xl text-white px-4 py-2 font-semibold disabled:opacity-50" disabled={busy||!confirmed||!accepted.length||accepted.length>500} onClick={()=>void submit()}>{busy?"Importando…":`Importar ${accepted.length} vendedores ${active?"activos":"inactivos"}`}</button>
     </>}
     {message&&<p role="status" className="text-sm">{message}</p>}
   </>}
 </section>;
}
