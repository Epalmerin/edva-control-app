// Synthetic-only tests for credential permissions, validation, and the real PDF renderer.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const Module=require("node:module");
const ts=require("typescript");
const {PDFDocument,PDFArray,PDFRawStream,decodePDFRawStream}=require("pdf-lib");
const dir=path.resolve(__dirname,"..");
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY="fake-public-key";
const actor="00000000-0000-4000-8000-000000000001", id="00000000-0000-4000-8000-000000000002", storeId="00000000-0000-4000-8000-000000000003";
const photo=fs.readFileSync(path.join(__dirname,"fixtures","credential-test.jpg"));
const profile={id,name:"PÉREZ PRUEBA ANA",first_name:"ANA",paternal_last_name:"PÉREZ",maternal_last_name:"PRUEBA",rfc:"PEPA900101AA1",nss:"01234567890",sex:"F"};
const store={id:storeId,name:"SEARS PRUEBA",brand_name:"RESTONIC",chain_name:"SEARS",active:true};
const updatedAt="2026-12-29T12:00:00+00:00";
const contact={name:"PERSONA DE PRUEBA",relationship:"Hermana",phone:"5512345678"};
const dossier={emergency_contacts:[{nombre:contact.name,parentesco:contact.relationship,telefono:contact.phone,status:"AVAILABLE"},{nombre:"SECUNDARIA PRUEBA",status:"NEEDS_CONFIRMATION"}],primary_emergency_contact_index:0,updated_at:updatedAt};
const base={emergencyUpdatedAt:updatedAt,firstLine:"ANA",secondLine:"PÉREZ PRUEBA",role:"PROMOTORA",rfc:"IGNORED",nss:"IGNORED",brand:"IGNORED",start:"2027-01-01",end:"2027-12-31"};
function load(rel,overrides={}){
 const file=path.join(dir,rel); const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));const ordinary=mod.require.bind(mod);
 mod.require=(name)=>Object.hasOwn(overrides,name)?overrides[name]:name.startsWith("@/")?load("src/"+name.slice(2)+".ts",overrides):name.startsWith("./credential-")?load("src/lib/"+name.slice(2)+".ts",overrides):ordinary(name);
 mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);return mod.exports;
}
const helper=load("src/lib/credential-data.ts");
const pdf=load("src/lib/credential-pdf.ts");
async function printedText(bytes){
 const doc=await PDFDocument.load(bytes); const contents=doc.getPage(0).node.Contents();
 const entries=contents instanceof PDFArray?contents.asArray():[contents];
 return entries.map(entry=>{const stream=doc.context.lookup(entry,PDFRawStream);const raw=Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");return Array.from(raw.matchAll(/<([0-9a-f]+)>\s+Tj/gim),m=>Buffer.from(m[1],"hex").toString("latin1")).join("\n");}).join("\n");
}
function assertUnifiedPDFText(text){
 for(const expected of ["EDVA PUBLICIDAD SA DE CV","MARCA RESTONIC","ANA","43104","STPS/UTD/DGIFT/ACR20260/2026","CONTACTO DE EMERGENCIA","PERSONA DE PRUEBA","5512345678","01/01/2027","31/12/2027"])assert.ok(text.includes(expected),"Missing printed field: "+expected);
}
function client(state){
 const chain=(table)=>{let filters={},write;const result=()=>table==="employee_dossiers"?write?(state.conflict?{data:null,error:null}:{data:{updated_at:updatedAt},error:null}):{data:state.noDossier?null:state.dossier||dossier,error:state.dossierError||null}:table==="employee_store_assignments"?{data:state.stores||[{stores:store}],error:null}:filters.id===actor?{data:{role:state.role,active:state.active},error:null}:filters.id===id?{data:state.missing?null:state.profile||profile,error:null}:{data:[{id,name:profile.name}],error:null};
 const q={update(v){state.write=v;write=true;return q},insert(v){state.write=v;write=true;return q},select(){return q},eq(k,v){filters[k]=v;return q},order(){return Promise.resolve(result())},single(){return Promise.resolve(result())},maybeSingle(){return Promise.resolve(result())},returns(){return Promise.resolve(result())},then(res,rej){return Promise.resolve(result()).then(res,rej)}};return q;};
 return {auth:{getUser:async()=>state.invalid?{data:{user:null},error:true}:{data:{user:{id:actor}},error:null}},from(table){state.tables.push(table);return chain(table)}};
}
function route(state){return load("src/app/api/credentials/route.ts",{"@supabase/supabase-js":{createClient:()=>client(state)},"@/lib/credential-data":helper,"@/lib/credential-pdf":pdf});}
function state(overrides={}){return {role:"ADMIN",active:true,tables:[],...overrides};}
function request(method="GET",override={},noToken=false){
 const url="https://example.invalid/api/credentials"+(method==="GET"?(override.detail?"?employeeId="+id:""):"");
 const headers=noToken?{}:{Authorization:"Bearer test"};
 if(method==="GET")return new Request(url,{headers});
 if(method==="PATCH")return new Request(url,{method,headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({employeeId:id,contact,updatedAt,...override})});
 const data=new FormData();for(const [k,v] of Object.entries({...base,employeeId:id,storeId,...override}))data.set(k,String(v));data.set("photo",new Blob([photo],{type:"image/jpeg"}),"foto.jpg");
 return new Request(url,{method,headers,body:data});
}
for (const role of ["PROMOTOR","SUPERVISOR","SUPERVISOR_VILLARREAL","UNKNOWN"]) for(const method of ["GET","POST","PATCH"]) test(role+" denied "+method,async()=>{const s=state({role});const r=await route(s)[method](request(method));assert.equal(r.status,403);assert.deepEqual(s.tables,["profiles"]);});
for (const method of ["GET","POST","PATCH"]) {
 test("anonymous denied "+method,async()=>{const s=state();const r=await route(s)[method](request(method,{},true));assert.equal(r.status,401);assert.deepEqual(s.tables,[]);});
 test("inactive ADMIN denied "+method,async()=>{const s=state({active:false});const r=await route(s)[method](request(method));assert.equal(r.status,403);assert.deepEqual(s.tables,["profiles"]);});
 test("inactive RH denied "+method,async()=>{const s=state({role:"RH",active:false});const r=await route(s)[method](request(method));assert.equal(r.status,403);});
}
for(const role of ["ADMIN","RH"]){
 test(role+" can read list and assigned details",async()=>{let s=state({role});let r=await route(s).GET(request());assert.equal(r.status,200);assert.equal((await r.json()).employees[0].id,id);s=state({role});r=await route(s).GET(request("GET",{detail:true}));assert.equal(r.status,200);const b=await r.json();assert.equal(b.employee.rfc,profile.rfc);assert.equal(b.stores[0].id,storeId);assert.deepEqual(b.emergency.contact,contact);assert.equal(b.emergency.complete,true);assert.match(r.headers.get("cache-control"),/no-store/);});
 test(role+" generates one letter-size PDF with authorized assignment",async()=>{const s=state({role});const r=await route(s).POST(request("POST"));assert.equal(r.status,200);assert.match(r.headers.get("content-type"),/application\/pdf/);assert.match(r.headers.get("cache-control"),/no-store/);const bytes=new Uint8Array(await r.arrayBuffer());const doc=await PDFDocument.load(bytes);assert.equal(doc.getPageCount(),1);assert.deepEqual(doc.getPage(0).getSize(),{width:612,height:792});assert.ok(bytes.length>1000);const text=await printedText(bytes);assertUnifiedPDFText(text);assert.ok(!text.includes(store.name));if(process.env.CREDENTIAL_TEST_PDF&&role==="ADMIN")fs.writeFileSync(process.env.CREDENTIAL_TEST_PDF,bytes);});
}
test("unassigned store rejected",async()=>{const s=state();const r=await route(s).POST(request("POST",{storeId:"00000000-0000-4000-8000-000000000099"}));assert.equal(r.status,400);});
test("inactive/missing employee rejected",async()=>{const s=state({missing:true});const r=await route(s).POST(request("POST"));assert.equal(r.status,404);});
test("forged display name rejected",async()=>{const s=state();const r=await route(s).POST(request("POST",{firstLine:"OTRA PERSONA"}));assert.equal(r.status,400);});
test("database identifiers beat supplied overrides",()=>{const f=helper.credentialFields(profile,store,base);assert.equal(f.rfc,profile.rfc);assert.equal(f.nss,profile.nss);assert.equal(f.brand,store.brand_name);});
test("missing RFC can be entered for PDF only",()=>{assert.equal(helper.credentialFields({...profile,rfc:null},store,{...base,rfc:"PEPA900101AA1"}).rfc,"PEPA900101AA1");});
test("invalid dates and IDs rejected",()=>{assert.throws(()=>helper.credentialFields(profile,store,{...base,start:"2027-02-30"}));assert.throws(()=>helper.credentialFields({...profile,nss:null},store,{...base,nss:"123"}));assert.equal(helper.dateValid("2027-02-29"),false);});
test("roles and exact card dimensions",()=>{assert.equal(helper.credentialAuthorized({role:"RH",active:true}),true);assert.equal(helper.credentialAuthorized({role:"PROMOTOR",active:true}),false);assert.equal(helper.CARD_WIDTH,155.52);assert.equal(helper.CARD_HEIGHT,252.48);});

for(const role of ["ADMIN","RH"])test(role+" saves validated contact, preserving secondary contacts",async()=>{
 const s=state({role}); const r=await route(s).PATCH(request("PATCH",{contact:{...contact,relationship:"Madre"}}));
 assert.equal(r.status,200);assert.equal(s.write.emergency_contacts[0].parentesco,"Madre");assert.deepEqual(s.write.emergency_contacts[1],dossier.emergency_contacts[1]);
});
test("new dossier saved without inventing other details",async()=>{const s=state({noDossier:true});const r=await route(s).PATCH(request("PATCH",{updatedAt:null}));assert.equal(r.status,200);assert.equal(s.write.employee_id,id);assert.equal(s.write.primary_emergency_contact_index,0);assert.equal(s.write.emergency_contacts.length,1);});
test("invalid contact and forged revision rejected",async()=>{let s=state();assert.equal((await route(s).PATCH(request("PATCH",{contact:{name:"PRUEBA",relationship:"",phone:"1111111111"}}))).status,400);assert.equal(s.write,undefined);s=state();assert.equal((await route(s).PATCH(request("PATCH",{updatedAt:"outdated"}))).status,409);assert.equal(s.write,undefined);});
test("unconfirmed and missing emergency contacts cannot produce PDF",async()=>{for(const s of [state({noDossier:true}),state({dossier:{...dossier,primary_emergency_contact_index:null}}),state({dossier:{...dossier,emergency_contacts:[{...dossier.emergency_contacts[0],status:"NEEDS_CONFIRMATION"}]}})])assert.equal((await route(s).POST(request("POST"))).status,400);});
test("concurrent edit blocks PDF and contact overwrite",async()=>{assert.equal((await route(state()).POST(request("POST",{emergencyUpdatedAt:"stale"}))).status,409);assert.equal((await route(state({conflict:true})).PATCH(request("PATCH"))).status,409);});
test("all chains omit printable store; supplied store name cannot override",()=>{for(const chain_name of ["SUBURBIA","SEARS","LIVERPOOL","WALMART","OTRA",null]){const f=helper.credentialFields(profile,{...store,chain_name},{...base,storeName:"NOMBRE INVENTADO"});assert.equal(f.storeName,"");assert.equal(f.brand,store.brand_name);}});
test("renderer ignores legacy nonempty storeName in every printed credential",async()=>{const bytes=await pdf.renderCredentialPDF({...helper.credentialFields(profile,store,base),storeName:"TIENDA LEGACY NO IMPRIMIR"},new Uint8Array(photo),contact);const text=await printedText(bytes);assertUnifiedPDFText(text);assert.ok(!text.includes("TIENDA LEGACY NO IMPRIMIR"));});
test("dossier read failure is not treated as missing",async()=>{const s=state({dossierError:true});assert.equal((await route(s).GET(request("GET",{detail:true}))).status,500);assert.equal((await route(s).PATCH(request("PATCH"))).status,500);assert.equal(s.write,undefined);});
test("ambiguous primary adds explicit contact without removing candidates",()=>{const d={...dossier,primary_emergency_contact_index:null};const update=helper.emergencyDossierUpdate(d,contact);assert.equal(update.primary_emergency_contact_index,2);assert.deepEqual(update.emergency_contacts.slice(0,2),d.emergency_contacts);});
test("Suburbia actual PDF",async()=>{const s=state({stores:[{stores:{...store,chain_name:"SUBURBIA",name:"SUBURBIA PRUEBA"}}]});const r=await route(s).POST(request("POST"));assert.equal(r.status,200);const bytes=new Uint8Array(await r.arrayBuffer());const text=await printedText(bytes);assertUnifiedPDFText(text);assert.ok(!text.includes("SUBURBIA PRUEBA"));if(process.env.CREDENTIAL_SUBURBIA_TEST_PDF)fs.writeFileSync(process.env.CREDENTIAL_SUBURBIA_TEST_PDF,bytes);});
