"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Sidebar from "@/components/Sidebar";
import NextImage from "next/image";
import { supabase } from "@/lib/supabase";
import { CREDENTIAL_START, CREDENTIAL_END, MAX_CREDENTIAL_PHOTO_BYTES, EMPTY_EMERGENCY, validateEmergency, type EmergencyContact } from "@/lib/credential-data";

type Employee={id:string;name:string|null};
type Store={id:string;name:string;brand_name:string|null;chain_name:string|null};
type Form={firstLine:string;secondLine:string;role:string;brand:string;rfc:string;nss:string;start:string;end:string;storeId:string};
const empty:Form={firstLine:"",secondLine:"",role:"PROMOTOR",brand:"",rfc:"",nss:"",start:CREDENTIAL_START,end:CREDENTIAL_END,storeId:""};
async function requestCredential(path:string,init:RequestInit={}) {
  const {data}=await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error("Inicia sesión de nuevo.");
  const headers=new Headers(init.headers);
  headers.set("Authorization","Bearer "+data.session.access_token);
  const response=await fetch("/api/credentials"+path,{...init,headers,cache:"no-store"});
  if (!response.ok) {
    const body=await response.json().catch(()=>({}));
    throw new Error(body.error||"No fue posible completar la solicitud.");
  }
  return response;
}
async function preparePhoto(file:File):Promise<Blob> {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>10*1024*1024) throw new Error("Selecciona una fotografía JPG, PNG o WebP de hasta 10 MB.");
  const url=URL.createObjectURL(file);
  try {
    const image=new Image(); image.src=url; await image.decode();
    if (!image.naturalWidth||!image.naturalHeight) throw new Error("Fotografía inválida.");
    const canvas=document.createElement("canvas");
    canvas.width=800;canvas.height=924;
    const ctx=canvas.getContext("2d"); if(!ctx) throw new Error("No fue posible preparar la foto.");
    const scale=Math.max(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight);
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
    ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",0.9));
    if(!blob||blob.size>MAX_CREDENTIAL_PHOTO_BYTES) throw new Error("La fotografía no se pudo preparar.");
    return blob;
  } finally {URL.revokeObjectURL(url);}
}
export default function CredentialGenerator({role}:{role:"ADMIN"|"RH"}) {
  const [employees,setEmployees]=useState<Employee[]>([]);
  const [id,setId]=useState("");const [stores,setStores]=useState<Store[]>([]);
  const [form,setForm]=useState<Form>(empty); const [loaded,setLoaded]=useState("");
  const [emergency,setEmergency]=useState<EmergencyContact>(EMPTY_EMERGENCY);
  const [emergencyVersion,setEmergencyVersion]=useState<string|null>(null);
  const [emergencyComplete,setEmergencyComplete]=useState(false), [savingEmergency,setSavingEmergency]=useState(false);
  const [locked,setLocked]=useState({rfc:false,nss:false});
  const [photo,setPhoto]=useState<Blob|null>(null); const [preview,setPreview]=useState("");
  const [fileKey,setFileKey]=useState(0);
  const [loading,setLoading]=useState(true);const [generating,setGenerating]=useState(false);
  const [photoLoading,setPhotoLoading]=useState(false);
  const [message,setMessage]=useState("");const [success,setSuccess]=useState(false);
  const revision=useRef(0), photoRevision=useRef(0);
  useEffect(()=>{let cancelled=false;requestCredential("").then(r=>r.json()).then(v=>{if(!cancelled)setEmployees(v.employees||[]);}).catch(e=>{if(!cancelled)setMessage(e.message);}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  const update=(key:keyof Form,value:string)=>{setForm(old=>({...old,[key]:value}));setMessage("");};
  const selectEmployee=async(value:string)=>{
    const current=++revision.current; ++photoRevision.current;
    setEmergency(EMPTY_EMERGENCY);setEmergencyVersion(null);setEmergencyComplete(false);setId(value);setLoaded("");setForm(empty);setStores([]);setPhoto(null);setPreview("");setFileKey(x=>x+1);setLocked({rfc:false,nss:false});setMessage("");setSuccess(false);setPhotoLoading(false);
    if(!value){setLoading(false);return;}
    setLoading(true);
    try {
      const r=await requestCredential("?employeeId="+encodeURIComponent(value));const {employee,stores:list,emergency:contactInfo}=await r.json();
      if(current!==revision.current)return;
      setEmergency(contactInfo.contact);setEmergencyVersion(contactInfo.updatedAt);setEmergencyComplete(contactInfo.complete);
      const next:Store[]=list||[];setStores(next);setLoaded(employee.id);
      const female=["F","FEMENINO","MUJER"].includes(String(employee.sex).toUpperCase());
      setLocked({rfc:!!employee.rfc,nss:!!employee.nss});
      setForm({...empty,firstLine:employee.firstLine,secondLine:employee.secondLine,rfc:employee.rfc,nss:employee.nss,role:female?"PROMOTORA":"PROMOTOR",storeId:next.length===1?next[0].id:"",brand:next.length===1?next[0].brand_name||"":""});
      if(!next.length)setMessage("Este empleado no tiene una tienda activa asignada. Revisa su expediente.");
    }catch(e){if(current===revision.current)setMessage(e instanceof Error?e.message:"No se pudo cargar al empleado.");}
    finally{if(current===revision.current)setLoading(false);}
  };
  const setFile=async(file:File|undefined)=>{
    const current=++photoRevision.current;setPhoto(null);setPreview("");setMessage("");setPhotoLoading(!!file);
    if(!file)return;
    try{const prepared=await preparePhoto(file);if(current===photoRevision.current){setPhoto(prepared);setPreview(URL.createObjectURL(prepared));}}
    catch(e){if(current===photoRevision.current)setMessage(e instanceof Error?e.message:"Fotografía inválida.");}
    finally{if(current===photoRevision.current)setPhotoLoading(false);}
  };
  const editEmergency=(key:keyof EmergencyContact,value:string)=>{setEmergency(e=>({...e,[key]:value}));setEmergencyComplete(false);setMessage("");setSuccess(false);};
  const saveEmergency=async()=>{
    const current=revision.current;
    if(!id||loaded!==id||savingEmergency||loading)return;
    setSuccess(false);setMessage("");
    let contact;
    try{contact=validateEmergency(emergency);}catch(e){setMessage(e instanceof Error?e.message:"Contacto inválido.");return;}
    setSavingEmergency(true);
    try{
      const r=await requestCredential("",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({employeeId:id,contact,updatedAt:emergencyVersion})});
      const {emergency:info}=await r.json();
      if(current!==revision.current)return;
      setEmergency(info.contact);setEmergencyVersion(info.updatedAt);setEmergencyComplete(info.complete);
      setSuccess(true);setMessage("Contacto de emergencia guardado en el expediente.");
    }catch(e){if(current===revision.current)setMessage(e instanceof Error?e.message:"No se pudo guardar el contacto.");}
    finally{setSavingEmergency(false);}
  };
  const generate=async(e:FormEvent)=>{
    e.preventDefault();setSuccess(false);setMessage("");
    if(!photo||!id||id!==loaded||!form.storeId||loading||photoLoading){setMessage("Selecciona empleado, tienda y fotografía.");return;}
    if(!emergencyComplete||!emergencyVersion){setMessage("Guarda un contacto de emergencia completo antes de generar el PDF.");return;}
    setGenerating(true);
    try{
      const body=new FormData();body.set("employeeId",id);Object.entries(form).forEach(([k,v])=>body.set(k,v));body.set("emergencyUpdatedAt",emergencyVersion);body.set("photo",photo,"foto.jpg");
      const response=await requestCredential("",{method:"POST",body});
      const blob=await response.blob();const url=URL.createObjectURL(blob);
      const a=document.createElement("a");a.href=url;a.download=response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1]||"Credencial_EDVA.pdf";
      a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setSuccess(true);setMessage("Credencial en PDF generada. Imprime en papel carta al 100%, sin ajustar a página.");
    }catch(e){setMessage(e instanceof Error?e.message:"Error al generar la credencial.");}
    finally{setGenerating(false);}
  };
  const selected=stores.find(s=>s.id===form.storeId);
  const input="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-neutral-900 disabled:bg-neutral-100";
  return <div className="min-h-screen bg-neutral-100 flex"><Sidebar role={role} collapsible/>
    <main className="min-w-0 flex-1 p-4 md:p-8">
      <h1 className="text-3xl font-bold text-neutral-900">Credenciales EDVA 2027</h1>
      <p className="text-neutral-600 mt-2">Generador de credenciales para personal externo. Acceso exclusivo de ADMIN y RH.</p>
      <form className="mt-6 bg-white border rounded-2xl p-5 max-w-4xl space-y-5" onSubmit={generate}>
        <label className="block font-medium">Empleado activo<select className={input} value={id} disabled={generating||savingEmergency} onChange={e=>void selectEmployee(e.target.value)} required><option value="">Seleccionar promotor</option>{employees.map(x=><option key={x.id} value={x.id}>{x.name||"Sin nombre"}</option>)}</select></label>
        {loading&&<p className="text-sm text-neutral-600">Cargando datos...</p>}
        {loaded===id&&!!id&&<fieldset disabled={generating||loading||savingEmergency} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block font-medium">Nombre, línea 1<input className={input} value={form.firstLine} onChange={e=>update("firstLine",e.target.value)} maxLength={70} required/></label>
          <label className="block font-medium">Nombre, línea 2<input className={input} value={form.secondLine} onChange={e=>update("secondLine",e.target.value)} maxLength={70}/></label>
          <p className="md:col-span-2 text-xs text-neutral-500">Puedes reordenar las líneas del nombre, sin cambiar el nombre del expediente.</p>
          <label className="block font-medium">Puesto<select className={input} value={form.role} onChange={e=>update("role",e.target.value)}><option>PROMOTOR</option><option>PROMOTORA</option></select></label>
          <label className="block font-medium">Tienda asignada<select className={input} value={form.storeId} onChange={e=>{const v=e.target.value;setForm(old=>({...old,storeId:v,brand:stores.find(s=>s.id===v)?.brand_name||""}));}} required><option value="">Seleccionar tienda</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {selected?.chain_name?.trim().toUpperCase()==="SUBURBIA"&&<p className="md:col-span-2 text-xs text-neutral-500">La tienda se verifica, pero no se imprime en la credencial de Suburbia.</p>}
          <label className="block font-medium">Marca<input className={input} value={form.brand} readOnly={!!selected?.brand_name} onChange={e=>update("brand",e.target.value)} required/></label>
          <label className="block font-medium">RFC<input className={input} value={form.rfc} readOnly={locked.rfc} onChange={e=>update("rfc",e.target.value.toUpperCase())} maxLength={13} required/></label>
          <label className="block font-medium">NSS<input className={input} inputMode="numeric" value={form.nss} readOnly={locked.nss} onChange={e=>update("nss",e.target.value.replace(/\D/g,""))} maxLength={11} required/></label>
          <p className="text-xs text-neutral-500 self-end">Si falta RFC o NSS, captúralo de un documento verificado. Solo se usará para este PDF; no se modifica el expediente.</p>
          <label className="block font-medium">Ingreso de la credencial<input className={input} type="date" value={form.start} onChange={e=>update("start",e.target.value)} required/></label>
          <label className="block font-medium">Vigencia<input className={input} type="date" value={form.end} min={form.start} onChange={e=>update("end",e.target.value)} required/></label>
          <section className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border p-4">
            <h2 className="md:col-span-2 font-bold">Contacto de emergencia</h2>
            <p className="md:col-span-2 text-sm text-neutral-600">{emergencyComplete?"Contacto confirmado en el expediente.":"Captura o confirma el contacto completo y guárdalo antes de generar el PDF."}</p>
            <label className="md:col-span-2 block font-medium">Nombre completo<input className={input} value={emergency.name} onChange={e=>editEmergency("name",e.target.value)} maxLength={70}/></label>
            <label className="block font-medium">Parentesco<input className={input} value={emergency.relationship} onChange={e=>editEmergency("relationship",e.target.value)} maxLength={25}/></label>
            <label className="block font-medium">Teléfono<input className={input} type="tel" value={emergency.phone} onChange={e=>editEmergency("phone",e.target.value)} maxLength={20}/></label>
            <button type="button" disabled={savingEmergency||emergencyComplete} className="rounded-xl bg-neutral-800 text-white px-4 py-2 disabled:opacity-50" onClick={()=>void saveEmergency()}>{savingEmergency?"Guardando...":"Guardar contacto de emergencia"}</button>
            <p className="text-xs text-neutral-500">Los datos se guardan en el expediente y se imprimen en la credencial. Solo ADMIN y RH activos pueden consultarlos o modificarlos.</p>
          </section>
          <label className="block font-medium md:col-span-2">Fotografía (JPG, PNG o WebP)<input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp" className={input} onChange={e=>void setFile(e.target.files?.[0])}/></label>
          {photoLoading&&<p className="text-sm text-neutral-600">Preparando fotografía...</p>}
          {preview&&<div className="md:col-span-2 flex items-center gap-4"><NextImage src={preview} alt="Vista previa de la fotografía" width={112} height={129} unoptimized className="w-28 rounded-lg border"/><p className="text-sm text-neutral-500">Comprueba el encuadre. La fotografía no se guarda en la base de datos.</p></div>}
        </fieldset>}
        {message&&<p role="status" className={success?"text-green-700":"text-red-700"}>{message}</p>}
        <button type="submit" disabled={generating||savingEmergency||loading||photoLoading||!photo||loaded!==id||!form.storeId||!emergencyComplete} className="rounded-xl bg-red-600 disabled:opacity-50 hover:bg-red-700 text-white font-semibold px-5 py-3">{generating?"Generando...":"Descargar credencial PDF"}</button>
      </form>
    </main>
  </div>;
}
