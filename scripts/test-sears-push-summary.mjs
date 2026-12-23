// Synthetic tests only. Run with Node 22.6+ (node --experimental-strip-types scripts/test-sears-push-summary.mjs).
import assert from "node:assert/strict";
import { pushMonthRange, summarizePush } from "../src/lib/sears-push-summary.ts";
const entry=(id,store_id,seller_id,status,amount,seller_name="Vendedor de prueba")=>({id,store_id,seller_id,seller_name,seller_number:seller_id,status,amount});
const rows=[
  entry("1","store-a","seller1","APPROVED","100.10"),
  entry("2","store-a","seller1","APPROVED","150.20"),
  entry("3","store-a","seller1","REVIEW","75.00"),
  entry("4","store-a","seller1","PAID","50.00"),
  entry("5","store-a","seller1","CANCELLED","300.00"),
  entry("6","store-a","seller1","NEEDS_RATE",null),
  entry("7","store-a","seller2","APPROVED","25.00"),
  entry("8","store-b","seller1","APPROVED","45.00"),
  entry("9","store-b","seller3","REVIEW","10.00"),
  entry("10","store-b","seller3","APPROVED",null),
  entry("11","store-c","seller4","CANCELLED","90.00"),
];
const {groups,totals}=summarizePush([...rows,rows[0]],v=>v);
assert.equal(groups.length,2);
assert.equal(groups[0].storeId,"store-a");
assert.equal(groups[0].sellers.length,2);
const first=groups[0].sellers[0];
assert.equal(first.approvedCents,25030);
assert.deepEqual(first.approvedIds,["1","2"]);
assert.equal(first.reviewCents,7500);
assert.equal(first.paidCents,5000);
assert.equal(first.missingCount,1);
assert.equal(groups[0].approvedCents,27530);
assert.equal(groups[1].approvedCents,4500);
assert.equal(groups[1].sellers[1].invalidCount,1);
assert.equal(totals.reviewCents,8500);
assert.equal(totals.approvedCents,32030);
assert.equal(totals.paidCents,5000);
assert.equal(totals.missingCount,1);
assert.equal(totals.invalidCount,1);
assert.equal(totals.reviewCents+totals.approvedCents,40530);
assert.deepEqual(pushMonthRange(""),null);
assert.deepEqual(pushMonthRange("2026-12"),{start:"2026-12-01",end:"2027-01-01"});
assert.deepEqual(pushMonthRange("2028-02"),{start:"2028-02-01",end:"2028-03-01"});
assert.throws(()=>pushMonthRange("2026-13"),/mes válido/);
assert.deepEqual(summarizePush([],v=>v).groups,[]);
console.log("OK: acumulado por sucursal y vendedor, centavos, estados, IDs únicos y mes opcional.");
