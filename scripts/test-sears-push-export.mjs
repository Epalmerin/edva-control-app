// Synthetic export fixture. No Supabase or real banking information.
import assert from "node:assert/strict";
import * as X from "xlsx";
import { summarizePush } from "../src/lib/sears-push-summary.ts";
import { appendPushReportSheets, reportSheet } from "../src/lib/sears-push-export.ts";

const line = (id, store_id, seller_id, sale_date, status, quantity, unit_amount, extra={}) => ({
  id, store_id, seller_id, seller_name: "Vendedor muestra", seller_number: "001234",
  sale_date, ticket_number: "00001234", sku:"00000123", sale_model:"COLCHÓN LIPA",
  size:"Matrimonial", quantity, unit_amount, amount: unit_amount === null ? null : unit_amount * quantity,
  status, reason:null, payment_id:null, ...extra,
});
const entries = [
  line("1","a","x","2026-12-23","APPROVED",2,155),
  line("2","a","x","2026-12-07","REVIEW",1,80,{sale_model:"COLCHÓN CASSAT"}),
  line("3","a","x","2026-12-10","PAID",1,100,{payment_id:"p"}),
  line("4","a","x","2026-12-11","CANCELLED",1,100),
  line("5","a","x","2026-12-12","NEEDS_RATE",3,null),
  line("6","b","x","2026-12-08","APPROVED",1,130),
  line("1","a","x","2026-12-23","APPROVED",2,155),
];
const names = id => id === "a" ? "SEARS A" : "SEARS B";
const {groups} = summarizePush(entries,names);
const book=X.utils.book_new();
appendPushReportSheets(X,book,entries,groups,names,s=>s.sellerName,new Map([["p",{payment_reference:"00055"}]]));
X.utils.book_append_sheet(book,reportSheet(X,["CLABE","Total"],[{CLABE:"000000000000000000",Total:310}],{widths:[24,16],money:["Total"]}),"Datos de prueba");
const saved=X.write(book,{type:"buffer",bookType:"xlsx"});
const check=X.read(saved,{type:"buffer",cellNF:true});
assert.deepEqual(check.SheetNames,["Detalle de ventas","Resumen por tienda","Datos de prueba"]);
const detail=X.utils.sheet_to_json(check.Sheets["Detalle de ventas"],{defval:null});
assert.equal(detail.length,6);
assert.equal(detail[0]["Fecha de venta"], (Date.UTC(2026,11,7)-Date.UTC(1899,11,30))/86400000);
assert.equal(detail[0].Modelo,"COLCHÓN CASSAT");
assert.equal(detail[0].Ticket,"00001234");
assert.equal(detail[0].SKU,"00000123");
assert.equal(detail[0]["No. vendedor"],"001234");
assert.equal(detail[1]["Referencia de pago"],"00055");
assert.equal(detail[2]["Push generado"],0);
assert.equal(detail[3]["Push generado"],null);
assert.equal(detail[4].Cantidad,2);
assert.equal(detail[4]["Push generado"],310);
assert.equal(detail.reduce((sum,e)=>sum+e["Por depositar"],0),440);
assert.equal(check.Sheets["Detalle de ventas"].D2.z,"dd/mm/yyyy");
assert(check.Sheets["Detalle de ventas"]["!autofilter"]);
const summary=X.utils.sheet_to_json(check.Sheets["Resumen por tienda"]);
assert.equal(summary[0]["Cantidad de piezas"],7);
assert.equal(summary[0]["Registros de venta"],4);
assert.equal(summary[0]["Pendiente acumulado"],390);
assert.equal(summary[0]["Aprobado por depositar"],310);
assert.equal(summary[0].Pagado,100);
assert.equal(summary[1]["Aprobado por depositar"],130);
assert.equal(check.Sheets["Datos de prueba"].A2.t,"s");
assert.equal(check.Sheets["Datos de prueba"].A2.v,"000000000000000000");
console.log("OK: Excel con fecha, modelo, cantidad, estado, dinero numérico, sin duplicar saldos y con identificadores de texto.");
