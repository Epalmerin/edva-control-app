import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { credentialAuthorized, credentialFields, validUuid, clean, suggestedName, MAX_CREDENTIAL_PHOTO_BYTES, type CredentialProfile, type CredentialStore } from "@/lib/credential-data";
import { renderCredentialPDF } from "@/lib/credential-pdf";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (message:string,status:number) => NextResponse.json({error:message},{status,headers});
const json = (data:unknown) => NextResponse.json(data,{headers});
const columns="id,name,first_name,paternal_last_name,maternal_last_name,rfc,nss,sex";

async function authorize(request:Request) {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return {response:error("Configuración incompleta.",500)};
  const token=request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return {response:error("No autenticado.",401)};
  const client=createClient(url,key,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:user,error:userError}=await client.auth.getUser(token);
  if (userError || !user.user) return {response:error("Sesión inválida.",401)};
  const {data:actor,error:actorError}=await client.from("profiles").select("role,active").eq("id",user.user.id).single();
  if (actorError || !credentialAuthorized(actor)) return {response:error("Acceso exclusivo para ADMIN y RH activos.",403)};
  return {client};
}
async function getEmployee(client:SupabaseClient,employeeId:string) {
  const {data,error:err}=await client.from("profiles").select(columns).eq("id",employeeId).eq("active",true).eq("role","PROMOTOR").maybeSingle<CredentialProfile>();
  if (err || !data) return null;
  return data;
}
type AssignmentRow={stores: (CredentialStore & {active:boolean}) | (CredentialStore & {active:boolean})[] | null};
async function getStores(client:SupabaseClient,id:string):Promise<CredentialStore[]> {
  const {data,error:err}=await client.from("employee_store_assignments").select("stores:store_id(id,name,brand_name,active)").eq("employee_id",id).eq("active",true).returns<AssignmentRow[]>();
  if (err) throw new Error("No fue posible consultar las tiendas asignadas.");
  return Array.from(new Map((data||[]).flatMap(a=>Array.isArray(a.stores)?a.stores:a.stores?[a.stores]:[]).filter(s=>s.active===true).map(s=>[s.id,{id:s.id,name:s.name,brand_name:s.brand_name}])).values());
}
export async function GET(request:Request) {
  try {
    const auth=await authorize(request); if (!auth.client) return auth.response!;
    const id=new URL(request.url).searchParams.get("employeeId");
    if (!id) {
      const {data,error:err}=await auth.client.from("profiles").select("id,name").eq("active",true).eq("role","PROMOTOR").order("name");
      return err?error("No fue posible cargar empleados.",500):json({employees:data||[]});
    }
    if (!validUuid(id)) return error("Empleado inválido.",400);
    const profile=await getEmployee(auth.client,id);
    if (!profile) return error("Empleado no encontrado o inactivo.",404);
    const stores=await getStores(auth.client,id);
    return json({employee:{id:profile.id,...suggestedName(profile),rfc:profile.rfc||"",nss:profile.nss||"",sex:profile.sex||""},stores});
  } catch { return error("No fue posible consultar las credenciales.",500); }
}
export async function POST(request:Request) {
  try {
    // No data/photo parsing before the role gate. Every request is checked afresh.
    const auth=await authorize(request); if (!auth.client) return auth.response!;
    const size=Number(request.headers.get("content-length")||0);
    if (size>MAX_CREDENTIAL_PHOTO_BYTES+65536) return error("La fotografía excede el tamaño permitido.",413);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return error("Envía los datos y fotografía como formulario.",400);
    const form=await request.formData();
    const id=clean(form.get("employeeId")), storeId=clean(form.get("storeId"));
    if (!validUuid(id)||!validUuid(storeId)) return error("Selecciona empleado y tienda.",400);
    const profile=await getEmployee(auth.client,id);
    if (!profile) return error("Empleado no encontrado o inactivo.",404);
    const stores=await getStores(auth.client,id);
    const store=stores.find(s=>s.id===storeId);
    if (!store) return error("La tienda no corresponde a una asignación activa del empleado.",400);
    const file=form.get("photo");
    if (!(file instanceof File)||file.type!=="image/jpeg"||!file.size||file.size>MAX_CREDENTIAL_PHOTO_BYTES) return error("Selecciona una fotografía JPG válida.",400);
    const photo=new Uint8Array(await file.arrayBuffer());
    if (photo[0]!==0xff||photo[1]!==0xd8||photo[2]!==0xff) return error("La fotografía no es un JPG válido.",400);
    let fields;
    try { fields=credentialFields(profile,store,Object.fromEntries(form.entries())); }
    catch (e) {return error(e instanceof Error?e.message:"Datos inválidos.",400);}
    let pdf;
    try {pdf=await renderCredentialPDF(fields,photo);}
    catch {return error("No se pudo generar el PDF. Revisa la fotografía y la longitud de los datos.",400);}
    const filename=("Credencial_EDVA_"+fields.firstLine+"_"+fields.secondLine).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").slice(0,150)+".pdf";
    return new Response(new Uint8Array(pdf).buffer,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+filename+'"',"X-Content-Type-Options":"nosniff"}});
  } catch {return error("No fue posible generar la credencial.",500);}
}
