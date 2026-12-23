// Run with @electric-sql/pglite installed (or PGLITE_MODULE pointing to its ESM entry).
// Synthetic fixtures only; never connects to Supabase production.
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const {PGlite}=await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db=new PGlite();
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const [admin,promoter,supervisor,other,store1,store2,account,nonSears]=[1,2,3,4,11,12,21,13].map(id);
const q=(s,params=[])=>db.query(s,params);
const exec=s=>db.exec(s);
await exec(`
create role authenticated; create role anon;
create schema auth;create schema private;
grant usage on schema public,private,auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table profiles(id uuid primary key,role text,active boolean);
create function private.current_active_role() returns text language sql stable security definer set search_path='' as $$select role from public.profiles where id=auth.uid() and active$$;
create table stores(id uuid primary key,name text,chain_name text,brand_name text,active boolean);
create table accounts(id uuid primary key,name text,active boolean);
create table account_stores(account_id uuid,store_id uuid);
create table account_supervisors(supervisor_id uuid,account_id uuid,active boolean);
create table account_employees(employee_id uuid,account_id uuid,active boolean);
create table employee_store_assignments(employee_id uuid,store_id uuid,active boolean);
create table sales_records(id uuid primary key default gen_random_uuid(),employee_id uuid,store_id uuid,sale_date date,ticket_number text,sku text,model text,size text,quantity int,amount numeric,product_catalog_id uuid,sku_source text);
grant insert,select,update on sales_records to authenticated;
insert into profiles values ('${admin}','ADMIN',true),('${promoter}','PROMOTOR',true),('${supervisor}','SUPERVISOR',true),('${other}','PROMOTOR',true);
insert into stores values ('${store1}','Sears A','SEARS','SISTEMAS DE DESCANSO LORD',true),('${store2}','SEARS CUATRO CAMINOS','SEARS','SISTEMAS DE DESCANSO LORD',true),('${nonSears}','Suburbia','SUBURBIA','COLCHONES MASTER',true);
insert into accounts values ('${account}','Restonic · Sears',true);
insert into account_stores values ('${account}','${store1}'),('${account}','${store2}');
insert into account_supervisors values ('${supervisor}','${account}',true);
insert into account_employees values ('${promoter}','${account}',true),('${other}','${account}',true);
insert into employee_store_assignments values ('${promoter}','${store1}',true),('${other}','${store2}',true);
`);
const migrationDir=new URL("../supabase/migrations/",import.meta.url);
const migration=readdirSync(migrationDir).find(n=>n.endsWith("_sears_push_money.sql"));
await exec(readFileSync(new URL(migration,migrationDir),"utf8"));
async function login(user){
 await exec("reset role;set role authenticated;");
 await q("select set_config('request.jwt.claim.sub',$1,false)",[user]);
}
async function count(table){return Number((await q(`select count(*) from ${table}`)).rows[0].count);}
async function saveSeller(store,number,active=true){
 return (await q("select public.sears_save_seller(null,$1,$2,$3,'Banco prueba','000000000000000000',$4) as id",[store,number,"Vendedor ficticio "+number,active])).rows[0].id;
}
await login(admin);
assert.equal(await count("sears_push_rates"),41);
const s1=await saveSeller(store1,"001"),s2=await saveSeller(store2,"002");await saveSeller(store1,"003",false);
const batch=[{store_id:store1,seller_number:"004",full_name:"Importación ficticia",bank_name:"Banco prueba",clabe:"000000000000000000"},{store_id:store1,seller_number:"001",full_name:"No sobrescribir",bank_name:"Banco prueba",clabe:"123456789012345678"}];
const imported=(await q("select sears_import_sellers($1,false) as result",[JSON.stringify(batch)])).rows[0].result;
assert.deepEqual(imported,{created:1,skipped:1});
await login(supervisor);
assert.equal(await count("sears_sellers"),4);
await assert.rejects(()=>q("select sears_import_sellers($1,true)",[JSON.stringify(batch)]),/Solo administración/);
assert.equal(await count("sears_seller_bank_details"),0);
await assert.rejects(()=>q("select sears_save_seller($1,$2,'001','Test','Banco prueba','123456789012345678',true)",[s1,store1]),/Solo administración/);
await login(promoter);
assert.equal(await count("sears_sellers"),1);
for(const table of ["sears_seller_bank_details","sears_push_rates","sears_push_entries","sears_push_payments"])assert.equal(await count(table),0);
await assert.rejects(()=>saveSeller(store1,"777"),/autorización/);
const seller=(await q("select * from sears_sellers")).rows[0];assert.equal(seller.bank_last4,"0000");assert.equal(seller.id,s1);
const sale=(ticket,seller,model="COLCHÓN CASSAT",size="Queen",store=store1)=>q(`insert into sales_records(employee_id,store_id,sale_date,ticket_number,sku,model,size,quantity,amount,sku_source,sears_seller_id)
 values($1,$2,(now() at time zone 'America/Mexico_City')::date,$3,'12345678',$4,$5,2,10000,'direct',$6) returning id`,[promoter,store,ticket,model,size,seller]);
await sale("old",null);
await exec("reset role;update private.sears_push_settings set require_seller=true;");
await login(promoter);
await assert.rejects(()=>sale("missing",null),/Selecciona un vendedor/);
await assert.rejects(()=>sale("wrong",s2),/activo de esta tienda/);
await assert.rejects(()=>sale("nonsears",s1,"COLCHÓN CASSAT","Queen",nonSears),/no corresponde/);
await sale("nonsears-ok",null,"COLCHÓN CASSAT","Queen",nonSears);
await sale("A",s1);
await assert.rejects(()=>sale("A",s1),/duplicate key/);
await sale("B",s1,"BOX CASSAT","King");
await sale("C",s1,"COLCHÓN Y BOX CON BASE NÄSTE","Individual");
assert.equal(await count("sears_push_entries"),0);
await login(admin);
const entries=(await q("select * from sears_push_entries order by ticket_number")).rows;
assert.equal(entries.length,3);
assert.equal(Number(entries[0].amount),240);
assert.equal(entries[1].status,"NEEDS_RATE");assert.equal(entries[1].amount,null);
assert.equal(Number(entries[2].amount),580);
await login(promoter);await assert.rejects(()=>q("select sears_review_push($1,'approve',null)",[entries[0].id]),/Solo administración/);
await login(admin);
await q("select sears_review_push($1,'approve',null)",[entries[0].id]);
await q("select sears_record_payment($1,'TRANSFERENCIA-FICTICIA')",[[entries[0].id]]);
assert.equal((await q("select status from sears_push_entries where id=$1",[entries[0].id])).rows[0].status,"PAID");
await assert.rejects(()=>q("select sears_record_payment($1,'DUPLICADA')",[[entries[0].id]]),/aprobados/);
await assert.rejects(()=>q("select sears_review_push($1,'cancel','prueba')",[entries[0].id]),/no permitida/);
await q("select sears_review_push($1,'cancel','Captura equivocada')",[entries[2].id]);
await login(promoter);await sale("C",s1,"COLCHÓN Y BOX CON BASE NÄSTE","Individual");
await login(admin);assert.equal(await count("sears_push_payments"),1);
// The only authorized store can omit a seller; no new ledger entry.
await login(other);
assert.equal((await q("select sears_seller_exempt($1) as ok",[store2])).rows[0].ok,true);
assert.equal((await q("select sears_seller_exempt($1) as ok",[store1])).rows[0].ok,false);
await q("insert into sales_records(employee_id,store_id,sale_date,ticket_number,sku,model,size,quantity,amount,sku_source,sears_seller_id) values($1,$2,current_date,'EXEMPT','12345678','COLCHÓN CASSAT','Queen',1,1000,'direct',null)",[other,store2]);
await login(admin);
const manager=(await q("select sears_save_seller(null,$1,'G01','Gerente ficticio',null,null,true,'GERENTE') as id",[store1])).rows[0].id;
const pending=(await q("select sears_save_seller(null,$1,'P01','Vendedor pendiente',null,null,true,'VENDEDOR') as id",[store1])).rows[0].id;
assert.equal(Number((await q("select count(*) from sears_push_entries where ticket_number='EXEMPT'")).rows[0].count),0);
await login(promoter);
assert.equal(Number((await q("select count(*) from sears_sellers where id=$1",[manager])).rows[0].count),0);
await assert.rejects(()=>sale("manager",manager),/activo de esta tienda/);
await sale("bank-pending",pending);
await login(admin);
const pendingEntry=(await q("select id from sears_push_entries where ticket_number='bank-pending'")).rows[0].id;
await q("select sears_review_push($1,'approve',null)",[pendingEntry]);
await assert.rejects(()=>q("select sears_record_payment($1,'PENDIENTE')",[[pendingEntry]]),/datos bancarios completos/);
console.log("OK: tabulador, permisos, aislamiento, asociación obligatoria, duplicados, historial, cálculo, tarifa faltante, cancelación y pago.");
await db.close();
