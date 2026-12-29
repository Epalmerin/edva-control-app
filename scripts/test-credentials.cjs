// Synthetic-only tests for credential permissions, validation, and the real PDF renderer.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const Module=require("node:module");
const ts=require("typescript");
const {PDFDocument}=require("pdf-lib");
const dir=path.resolve(__dirname,"..");
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY="fake-public-key";
const actor="00000000-0000-4000-8000-000000000001", id="00000000-0000-4000-8000-000000000002", storeId="00000000-0000-4000-8000-000000000003";
const photo=fs.readFileSync(path.join(__dirname,"fixtures","credential-test.jpg"));
const profile={id,name:"PÉREZ PRUEBA ANA",first_name:"ANA",paternal_last_name:"PÉREZ",maternal_last_name:"PRUEBA",rfc:"PEPA900101AA1",nss:"01234567890",sex:"F"};
const store={id:storeId,name:"SEARS PRUEBA",brand_name:"RESTONIC",active:true};
const base={firstLine:"ANA",secondLine:"PÉREZ PRUEBA",role:"PROMOTORA",rfc:"IGNORED",nss:"IGNORED",brand:"IGNORED",start:"2027-01-01",end:"2027-12-31"};
function load(rel,overrides={}){
 const file=path.join(dir,rel); const mod=new Module(file,module);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));const ordinary=mod.require.bind(mod);
 mod.require=(name)=>Object.hasOwn(overrides,name)?overrides[name]:name.startsWith("@/")?load("src/"+name.slice(2)+".ts",overrides):name.startsWith("./credential-")?load("src/lib/"+name.slice(2)+".ts",overrides):ordinary(name);
 mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);return mod.exports;
}
const helper=load("src/lib/credential-data.ts");
const pdf=load("src/lib/credential-pdf.ts");
function client(state){
 const chain=(table)=>{let filters={};const result=()=>table==="employee_store_assignments"?{data:state.stores||[{stores:store}],error:null}:filters.id===actor?{data:{role:state.role,active:state.active},error:null}:filters.id===id?{data:state.missing?null:state.profile||profile,error:null}:{data:[{id,name:profile.name}],error:null};
 const q={select(){return q},eq(k,v){filters[k]=v;return q},order(){return Promise.resolve(result())},single(){return Promise.resolve(result())},maybeSingle(){return Promise.resolve(result())},returns(){return Promise.resolve(result())},then(res,rej){return Promise.resolve(result()).then(res,rej)}};return q;};
 return {auth:{getUser:async()=>state.invalid?{data:{user:null},error:true}:{data:{user:{id:actor}},error:null}},from(table){state.tables.push(table);return chain(table)}};
}
function route(state){return load("src/app/api/credentials/route.ts",{"@supabase/supabase-js":{createClient:()=>client(state)},"@/lib/credential-data":helper,"@/lib/credential-pdf":pdf});}
function state(overrides={}){return {role:"ADMIN",active:true,tables:[],...overrides};}
function request(method="GET",override={},noToken=false){
 const url="https://example.invalid/api/credentials"+(method==="GET"?(override.detail?"?employeeId="+id:""):"");
 const headers=noToken?{}:{Authorization:"Bearer test"};
 if(method==="GET")return new Request(url,{headers});
 const data=new FormData();for(const [k,v] of Object.entries({...base,employeeId:id,storeId,...override}))data.set(k,String(v));data.set("photo",new Blob([photo],{type:"image/jpeg"}),"foto.jpg");
 return new Request(url,{method,headers,body:data});
}
for (const role of ["PROMOTOR","SUPERVISOR","SUPERVISOR_VILLARREAL","UNKNOWN"]) for(const method of ["GET","POST"]) test(role+" denied "+method,async()=>{const s=state({role});const r=await route(s)[method](request(method));assert.equal(r.status,403);assert.deepEqual(s.tables,["profiles"]);});
for (const method of ["GET","POST"]) {
 test("anonymous denied "+method,async()=>{const s=state();const r=await route(s)[method](request(method,{},true));assert.equal(r.status,401);assert.deepEqual(s.tables,[]);});
 test("inactive ADMIN denied "+method,async()=>{const s=state({active:false});const r=await route(s)[method](request(method));assert.equal(r.status,403);assert.deepEqual(s.tables,["profiles"]);});
 test("inactive RH denied "+method,async()=>{const s=state({role:"RH",active:false});const r=await route(s)[method](request(method));assert.equal(r.status,403);});
}
for(const role of ["ADMIN","RH"]){
 test(role+" can read list and assigned details",async()=>{let s=state({role});let r=await route(s).GET(request());assert.equal(r.status,200);assert.equal((await r.json()).employees[0].id,id);s=state({role});r=await route(s).GET(request("GET",{detail:true}));assert.equal(r.status,200);const b=await r.json();assert.equal(b.employee.rfc,profile.rfc);assert.equal(b.stores[0].id,storeId);assert.match(r.headers.get("cache-control"),/no-store/);});
 test(role+" generates one letter-size PDF with authorized assignment",async()=>{const s=state({role});const r=await route(s).POST(request("POST"));assert.equal(r.status,200);assert.match(r.headers.get("content-type"),/application\/pdf/);assert.match(r.headers.get("cache-control"),/no-store/);const bytes=new Uint8Array(await r.arrayBuffer());const doc=await PDFDocument.load(bytes);assert.equal(doc.getPageCount(),1);assert.deepEqual(doc.getPage(0).getSize(),{width:612,height:792});assert.ok(bytes.length>1000);if(process.env.CREDENTIAL_TEST_PDF&&role==="ADMIN")fs.writeFileSync(process.env.CREDENTIAL_TEST_PDF,bytes);});
}
test("unassigned store rejected",async()=>{const s=state();const r=await route(s).POST(request("POST",{storeId:"00000000-0000-4000-8000-000000000099"}));assert.equal(r.status,400);});
test("inactive/missing employee rejected",async()=>{const s=state({missing:true});const r=await route(s).POST(request("POST"));assert.equal(r.status,404);});
test("forged display name rejected",async()=>{const s=state();const r=await route(s).POST(request("POST",{firstLine:"OTRA PERSONA"}));assert.equal(r.status,400);});
test("database identifiers beat supplied overrides",()=>{const f=helper.credentialFields(profile,store,base);assert.equal(f.rfc,profile.rfc);assert.equal(f.nss,profile.nss);assert.equal(f.brand,store.brand_name);});
test("missing RFC can be entered for PDF only",()=>{assert.equal(helper.credentialFields({...profile,rfc:null},store,{...base,rfc:"PEPA900101AA1"}).rfc,"PEPA900101AA1");});
test("invalid dates and IDs rejected",()=>{assert.throws(()=>helper.credentialFields(profile,store,{...base,start:"2027-02-30"}));assert.throws(()=>helper.credentialFields({...profile,nss:null},store,{...base,nss:"123"}));assert.equal(helper.dateValid("2027-02-29"),false);});
test("roles and exact card dimensions",()=>{assert.equal(helper.credentialAuthorized({role:"RH",active:true}),true);assert.equal(helper.credentialAuthorized({role:"PROMOTOR",active:true}),false);assert.equal(helper.CARD_WIDTH,155.52);assert.equal(helper.CARD_HEIGHT,252.48);});
