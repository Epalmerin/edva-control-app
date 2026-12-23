"use client";
import { useMemo,useState } from "react";
import { supabase } from "@/lib/supabase";
import type { SearsStore } from "./SearsVendorCatalog";

type Row={line:number;store:string;storeNumber:string;number:string;name:string;bank:string;clabe:string;kind:string;numericBank:boolean};
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
const keyOf=(s:string)=>normalize(s).replace(/^SEARS /,"");
const aliases: Record<string,string> = {"COACALCO COSMOPOL":"COSMOPOL","LEON PLAZA":"LEON","MERIDA ALTABRIZA":"ALTABRISA MER","MONTERREY CENTRO":"MTY CENTRO","NEZAHUALCOYOTL":"NEZA","OAXACA PLAZA":"OAXACA","PARQUE LAS ANTENAS":"ANTENAS","PARQUE TEPEYAC":"TEPEYAC","SAN LUIS PLAZA":"SAN LUIS POTOSI PLAZA","SAN LUIS POTOSI CENTRO":"SAN LUIS CENTRO","TUXTLA GUTIERREZ":"TUXTLA","XALAPA PLAZA LAS AMERICAS":"XALAPA PLAZA AMERICAS","CUERNAVACA PLAZA":"CUERNAVACA","GUADALAJARA PLAZA":"GUADALAJARA GRAN PLAZA","MERIDA LAS AMERICAS":"MERIDA","MERIDA PLAZA":"MERIDA GRAN PLAZA","PACHUCA PLAZA Q":"PACHUCA"};
const included=(r:Row)=>r.kind==="VENDEDOR"||r.kind==="GERENTE";
const bankOk=(r:Row)=>!!r.bank && !r.numericBank && /^\d{18}$/.test(r.clabe);
const field="border rounded-xl p-2 w-full bg-white";
export default function SearsVendorImport({stores,onImported}:{stores:SearsStore[];onImported:()=>void}){
 const [rows,setRows]=useState<Row[]>([]);
 const [overrides,setOverrides]=useState<Record<number,Partial<Pick<Row,"kind"|"storeNumber">>>>({});
 const reviewed=useMemo(()=>rows.map(r=>({...r,...overrides[r.line]})),[rows,overrides]);
 const [mapping,setMapping]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false);
 const [active,setActive]=useState(false);
 const [message,setMessage]=useState("");
 const [open,setOpen]=useState(false);
 const [confirmed,setConfirmed]=useState(false);
 const [fileName,setFileName]=useState("");
 const storeNames=useMemo(()=>[...new Set(reviewed.filter(included).map(r=>r.store))].sort(),[reviewed]);
 const evaluated=useMemo(()=>{
   const counts=new Map<string,number>();
   const codeStores=new Map<string,Set<string>>();
   reviewed.filter(included).forEach(r=>{const s=mapping[r.store];if(s){const k=s+"|"+r.number;counts.set(k,(counts.get(k)||0)+1);if(r.storeNumber){const set=codeStores.get(r.storeNumber)||new Set<string>();set.add(s);codeStores.set(r.storeNumber,set);}}});
   return reviewed.map(r=>({...r,storeId:mapping[r.store]||"",bankPending:!bankOk(r),issue:!included(r)?"Clase excluida":!mapping[r.store]?"Tienda sin homologar":!r.number||!r.name||!r.storeNumber?"Nombre o número faltante":(counts.get(mapping[r.store]+"|"+r.number)||0)>1?"Número duplicado en la sucursal":(codeStores.get(r.storeNumber)?.size||0)>1?"Número de tienda compartido: corregir antes de importar":""}));
 },[reviewed,mapping]);
 const accepted=evaluated.filter(r=>!r.issue);
 const pending=accepted.filter(r=>r.bankPending);
 async function read(file:File){
   setBusy(true);setMessage("");setRows([]);setMapping({});setOverrides({});setActive(false);setConfirmed(false);setFileName(file.name);
   try{
     const X=await import("xlsx");
     const wb=X.read(await file.arrayBuffer(),{type:"array"});
     const ws=wb.Sheets[wb.SheetNames[0]];
     const cells=X.utils.sheet_to_json<unknown[]>(ws,{header:1,defval:"",raw:true,blankrows:true});
     const header=cells.findIndex(row=>row.some(c=>normalize(String(c))==="CLABE INTERBANCARIA")&&row.some(c=>normalize(String(c))==="NOMBRE TIENDA"));
     if(header<0)throw Error("No se identificaron los encabezados Nombre Tienda y Clabe Interbancaria.");
     const names=cells[header].map(c=>normalize(String(c)));
     const column=(name:string)=>{const i=names.indexOf(name);if(i===-1)throw Error("Falta la columna "+name);return i;};
     const indices={storeNumber:column("TIENDA"),store:column("NOMBRE TIENDA"),number:column("VENDEDOR"),name:column("NOMBRE"),bank:column("BANCO"),clabe:column("CLABE INTERBANCARIA"),kind:column("CLASE")};
     const loaded=cells.slice(header+1).flatMap((row,i)=>{
       const str=(index:number)=>String(row[index]??"").trim();
       if(!str(indices.store)||!str(indices.name)||!str(indices.number))return [];
       // Never reconstruct a potentially rounded numeric CLABE or guess leading zeroes.
       const clabe=str(indices.clabe).replace(/\s+/g,"");
       const rawStore=str(indices.store);
       const srcKind=normalize(str(indices.kind));
       const conflicting=normalize(rawStore).startsWith("GERENTE ") && srcKind==="VENDEDOR";
       return [{line:header+i+2,store:rawStore.replace(/^GERENTE\s+/i,""),storeNumber:str(indices.storeNumber),number:str(indices.number),name:str(indices.name),bank:str(indices.bank),clabe,kind:conflicting?"REVISAR":srcKind==="VENDEDOR"?"VENDEDOR":"EXCLUIR",numericBank:typeof row[indices.clabe]==="number"}];
     });
     if(loaded.length>5000)throw Error("El archivo supera 5,000 filas.");
     const map:Record<string,string>={};
     for(const name of new Set(loaded.map(r=>r.store))){
       const exact=stores.filter(s=>keyOf(s.name)===(aliases[keyOf(name)]||keyOf(name)));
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
     const {data,error}=await supabase.rpc("sears_import_sellers",{p_rows:accepted.map(r=>({store_id:r.storeId,seller_number:r.number,full_name:r.name,bank_name:r.bank||null,clabe:bankOk(r)?r.clabe:null,seller_role:r.kind})),p_activate:active});
     if(error)throw error;
     setMessage(`Importación terminada: ${data.created} nuevos, ${data.skipped} existentes sin cambios. ${active?"Nuevos vendedores activos.":"Nuevos vendedores inactivos."}`);
     setConfirmed(false);setRows([]);setMapping({});setFileName("");onImported();
   }catch(e){setMessage(e&&typeof e==="object"&&"message" in e?String(e.message):"No se pudo importar.");}finally{setBusy(false);}
 }
 return <section className="bg-white border rounded-2xl p-4 space-y-3">
   <button type="button" className="font-semibold underline" disabled={busy} onClick={()=>{setOpen(!open);if(open){setRows([]);setMapping({});setFileName("");setMessage("");setConfirmed(false);}}}>{open?"Cerrar importación":"Importar catálogo desde Excel"}</button>
   {open&&<>
     <p className="text-sm text-neutral-600">Revisa la sucursal y la clasificación. Los gerentes se incorporan solo si se seleccionan expresamente. Los datos bancarios incompletos se conservan como pendientes de pago, sin guardar una CLABE incorrecta. No sustituye registros existentes.</p>
     <input type="file" accept=".xlsx,.xls" disabled={busy} key={fileName||"empty"} onChange={e=>{const file=e.target.files?.[0];if(file)void read(file);}}/>
     {fileName&&<p className="text-xs text-neutral-500">{fileName}</p>}
     {rows.length>0&&<>
       <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm"><span>{rows.length} filas</span><span className="text-green-700">{accepted.length} listas ({pending.length} sin banco completo)</span><span className="text-amber-700">{rows.length-accepted.length} excluidas</span></div>
       <div className="max-h-72 overflow-auto border rounded-xl p-3 space-y-2">
         {storeNames.map(n=><label key={n} className="grid md:grid-cols-2 gap-2 items-center text-sm"><span>{n}</span><select className={field} disabled={busy} value={mapping[n]||""} onChange={e=>{setMapping({...mapping,[n]:e.target.value});setConfirmed(false);}}><option value="">Sin homologar (excluir)</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>)}
       </div>
       <details><summary className="text-sm font-semibold cursor-pointer">Revisar registros y exclusiones</summary><div className="max-h-80 overflow-auto divide-y mt-2">{evaluated.map(r=><div key={r.line} className="text-xs py-2"><p className="font-semibold">Fila {r.line} · {r.name} · #{r.number}</p><div className="flex flex-wrap gap-2 items-center"><label>Clase <select className="border rounded p-1" value={r.kind} disabled={busy} onChange={e=>{setOverrides(prev=>({...prev,[r.line]:{...prev[r.line],kind:e.target.value}}));setConfirmed(false);}}>{["VENDEDOR","GERENTE","EXCLUIR","REVISAR"].map(k=><option key={k}>{k}</option>)}</select></label><label>No. tienda <input className="border rounded p-1 w-20" value={r.storeNumber} disabled={busy} onChange={e=>{setOverrides(prev=>({...prev,[r.line]:{...prev[r.line],storeNumber:e.target.value}}));setConfirmed(false);}}/></label></div><p>{r.store} · {r.bank||"Sin banco"} · {/^\d{18}$/.test(r.clabe)?`•••• ${r.clabe.slice(-4)}`:"CLABE no válida"} · {r.issue||(r.bankPending?"Lista · pago pendiente de datos bancarios":"Lista")}</p></div>)}</div></details>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={active} onChange={e=>{setActive(e.target.checked);setConfirmed(false);}}/> Activar nuevos vendedores de inmediato (solo si el catálogo sigue vigente).</label>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo la homologación de tiendas y revisión de los registros válidos.</label>
       {accepted.length>500&&<p className="text-sm text-red-700">Divide el archivo en lotes de hasta 500 filas válidas.</p>}
       <button type="button" className="bg-neutral-900 rounded-xl text-white px-4 py-2 font-semibold disabled:opacity-50" disabled={busy||!confirmed||!accepted.length||accepted.length>500} onClick={()=>void submit()}>{busy?"Importando…":`Importar ${accepted.length} vendedores ${active?"activos":"inactivos"}`}</button>
     </>}
     {message&&<p role="status" className="text-sm">{message}</p>}
   </>}
 </section>;
}
