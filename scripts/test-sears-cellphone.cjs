// Synthetic-only tests. The actual route renders the checked-in Word templates;
// Supabase calls are mocked, so no production account or employee data is read.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const JSZip = require("jszip");

const root = path.resolve(__dirname, "..");
const helper = require("../src/lib/sears-cellphone.ts");
const imeiFrom14 = (prefix) => {
  const check = [...prefix].reduce((sum, digit, index) => {
    const d = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return sum + (d > 9 ? d - 9 : d);
  }, 0);
  return prefix + ((10 - (check % 10)) % 10);
};
const firstImei = imeiFrom14("12345000000001");
const secondImei = imeiFrom14("12345000000002");
const single = {
  imei: firstImei, secondary_imei: null, imei_letter_text: firstImei + "/32",
  brand_model: "MODELO PRUEBA", color: "GRIS PRUEBA",
};
const dual = {
  ...single,
  secondary_imei: secondImei,
  imei_letter_text: firstImei + " / 32 - " + secondImei + " / 33",
};
const partial = {
  imei: null, secondary_imei: null, imei_letter_text: null,
  brand_model: "MODELO PARCIAL", color: "AZUL PRUEBA",
};

function loadTs(relative, overrides) {
  const file = path.join(root, relative);
  const mod = new Module(file, module);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const requireOriginal = mod.require.bind(mod);
  mod.require = (id) => {
    if (Object.hasOwn(overrides, id)) return overrides[id];
    if (id === "@/lib/sears-cellphone") return helper;
    return requireOriginal(id);
  };
  mod._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText, file);
  return mod.exports;
}

test("preserves verified suffix and dual notation; incomplete or inconsistent IMEIs are blank", () => {
  assert.equal(helper.cellphoneFieldsFromDetails(single).imei, single.imei_letter_text);
  assert.equal(helper.cellphoneFieldsFromDetails(dual).imei, dual.imei_letter_text);
  assert.deepEqual(helper.parseImeiLetterText(firstImei + " / " + secondImei), [firstImei, secondImei]);
  assert.equal(helper.cellphoneFieldsFromDetails({ ...dual, imei_letter_text: null }).imei,
    firstImei + " / " + secondImei);
  assert.deepEqual(helper.cellphoneFieldsFromDetails(partial), {
    imei: "", phoneBrand: "MODELO PARCIAL", phoneColor: "AZUL PRUEBA",
  });
  assert.deepEqual(helper.cellphoneFieldsFromDetails(null), helper.emptyCellphoneFields);
  assert.equal(helper.cellphoneFieldsFromDetails({ ...single, imei_letter_text: secondImei }).imei, "");
  assert.equal(helper.cellphoneFieldsFromDetails({ ...single, imei: firstImei.slice(0, 14) }).imei, "");
  assert.equal(helper.parseImeiLetterText(firstImei + " / " + firstImei), null);
  assert.equal(helper.parseImeiLetterText(firstImei.slice(0, 14)), null);
  assert.equal(helper.parseImeiLetterText(firstImei.slice(0, 14) + ((Number(firstImei[14]) + 1) % 10)), null);
  assert.equal(helper.parseImeiLetterText("000000000000000"), null);
});

const profile = (id) => ({
  id, name: "EMPLEADO FICTICIO", first_name: "PRUEBA", paternal_last_name: "PERSONA",
  maternal_last_name: "FICTICIA", nss: "00000000000", work_days: "de lunes a viernes",
  work_start_time: "10:00:00", work_end_time: "18:00:00",
});
const baseBody = {
  employeeId: "employee-test", date: "2027-01-01", storeName: "SEARS PRUEBA",
  validityStartDate: "2027-01-01", validityEndDate: "2027-12-31",
  workDays: "de lunes a viernes", workSchedule: "de 10:00 a 18:00",
};
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";

async function callRoute(body, options = {}) {
  const access = options.access || "ADMIN";
  const calls = [];
  const createClient = (url, key, config) => {
    assert.equal(url, "https://example.supabase.co");
    assert.equal(key, "test-anon-key");
    assert.equal(config.global.headers.Authorization, "Bearer synthetic-token");
    return {
      auth: { getUser: async () => ({ data: { user: { id: "admin-test" } }, error: null }) },
      from: (table) => ({
        select: (columns) => ({
          eq: (field, value) => {
            calls.push({table, columns, field, value});
            if (table === "profiles") {
              return { single: async () => ({
                data: value === "admin-test" ? { role: access, active: options.active !== false } : profile(value),
                error: null,
              }) };
            }
            assert.equal(table, "employee_cellphone_details");
            assert.equal(field, "employee_id");
            assert.equal(value, body.employeeId);
            assert.equal(columns, helper.CELLPHONE_DETAILS_COLUMNS);
            return { maybeSingle: async () => {
              if (options.rejectDevice) throw new Error("synthetic network failure");
              return { data: options.device || null, error: options.deviceError ? new Error("synthetic denial") : null };
            }};
          },
        }),
      }),
    };
  };
  const route = loadTs("src/app/api/admin/generate-sears-letters/route.ts", {
    "@supabase/supabase-js": { createClient },
  });
  const response = await route.POST(new Request("https://example.invalid/api/admin/generate-sears-letters", {
    method: "POST", headers: { Authorization: "Bearer synthetic-token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { response, calls };
}

async function assertZip(response, expectedCount, notation) {
  assert.equal(response.status, 200);
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  const files = Object.keys(zip.files).sort();
  assert.equal(files.length, expectedCount);
  assert(files.some(n => n.startsWith("Carta_1_")));
  assert(files.some(n => n.startsWith("Nuevo_Formato_")));
  const phoneName = files.find(n => n.startsWith("Carta_Celular_"));
  if (expectedCount === 2) {
    assert.equal(phoneName, undefined);
    return;
  }
  assert(phoneName);
  const phoneZip = await JSZip.loadAsync(await zip.file(phoneName).async("nodebuffer"));
  const xml = await phoneZip.file("word/document.xml").async("string");
  assert(xml.includes(notation), "actual Word renders the exact verified IMEI notation");
  assert(xml.includes("MODELO PRUEBA"));
  assert(xml.includes("GRIS PRUEBA"));
  assert(!xml.includes("{{IMEI}}"));
}

test("route defaults to all three letters and reads selected employee's saved single/dual IMEI", async () => {
  for (const device of [single, dual]) {
    const { response, calls } = await callRoute(baseBody, { device });
    await assertZip(response, 3, device.imei_letter_text);
    assert.equal(calls.filter(x => x.table === "employee_cellphone_details").length, 1);
  }
});

test("route preserves explicit complete manual entry without reading the table", async () => {
  const { response, calls } = await callRoute({ ...baseBody, imei: single.imei_letter_text,
    phoneBrand: "MODELO PRUEBA", phoneColor: "GRIS PRUEBA" }, { deviceError: true });
  await assertZip(response, 3, single.imei_letter_text);
  assert(!calls.some(x => x.table === "employee_cellphone_details"));
});

test("route rejects incomplete/invalid phone letters, and explicitly omits phone letter when requested", async () => {
  for (const device of [partial, null]) {
    const { response } = await callRoute(baseBody, { device });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /IMEI válido/);
  }
  const invalid = await callRoute({ ...baseBody, imei: "123",
    phoneBrand: "MODELO PRUEBA", phoneColor: "GRIS PRUEBA" }, { device: single });
  assert.equal(invalid.response.status, 400);

  const omitted = await callRoute({ ...baseBody, includeCellphone: false }, { deviceError: true });
  await assertZip(omitted.response, 2);
  assert(!omitted.calls.some(x => x.table === "employee_cellphone_details"));
});

test("route handles table failures and never reads device rows for other roles or inactive callers", async () => {
  for (const options of [{ deviceError: true }, { rejectDevice: true }]) {
    const { response } = await callRoute(baseBody, options);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /otras dos cartas/);
  }
  for (const options of [{ access: "PROMOTOR" }, { access: "RH" }, { active: false }]) {
    const { response, calls } = await callRoute(baseBody, options);
    assert.equal(response.status, 403);
    assert(!calls.some(x => x.table === "employee_cellphone_details"));
  }
});

// Render the real client page and exercise its selection/change handlers with
// persistent mocked hooks. No browser login or real employee data is needed.
function pageHarness(deviceResult) {
  const slots = [];
  let cursor = 0;
  const calls = [];
  const hookState = {
    ...React,
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], (value) => {
        slots[index] = typeof value === "function" ? value(slots[index]) : value;
      }];
    },
    useMemo: (cb) => cb(),
    useEffect: () => {},
    useRef: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
  };
  const supabase = {
    from: (table) => {
      let selected;
      const query = {
        select: () => query,
        eq: (column, val) => {
          if (column === "employee_id" || column === "id") selected = val;
          return query;
        },
        single: async () => ({ data: profile(selected), error: null }),
        returns: async () => ({ data: [{ stores: { name: "SEARS PRUEBA" } }], error: null }),
        maybeSingle: () => {
          assert.equal(table, "employee_cellphone_details");
          calls.push(selected);
          return deviceResult(selected);
        },
      };
      return query;
    },
  };
  const Page = loadTs("src/app/admin/sears-letters/page.tsx", {
    react: hookState,
    "@/lib/supabase": { supabase },
    "@/components/Sidebar": { __esModule: true, default: () => React.createElement("aside", null, "EDVA") },
  }).default;
  const render = () => { cursor = 0; return Page(); };
  const find = (node, predicate) => {
    if (Array.isArray(node)) {
      for (const child of node) { const found = find(child, predicate); if (found) return found; }
      return undefined;
    }
    if (!React.isValidElement(node)) return undefined;
    if (predicate(node)) return node;
    return find(node.props.children, predicate);
  };
  const select = (id) => find(render(), n => n.type === "select").props.onChange({ target: { value: id } });
  const checkbox = () => find(render(), n => n.type === "input" && n.props.type === "checkbox");
  const imei = () => find(render(), n => n.props.label === "IMEI");
  const html = () => renderToStaticMarkup(render());
  return { slots, calls, select, checkbox, imei, html };
}

test("page pre-fills selected employee, clears previous data immediately, handles partial/error and unchecks only phone", async () => {
  let finishLate;
  const late = new Promise(resolve => { finishLate = resolve; });
  const mock = pageHarness(id => {
    if (id === "late") return late;
    if (id === "partial") return Promise.resolve({ data: partial, error: null });
    if (id === "missing") return Promise.resolve({ data: null, error: null });
    if (id === "error") return Promise.resolve({ data: null, error: new Error("synthetic") });
    if (id === "reject") return Promise.reject(new Error("synthetic"));
    return Promise.resolve({ data: dual, error: null });
  });
  await mock.select("single");
  assert.equal(mock.imei().props.value, dual.imei_letter_text);
  assert.match(mock.html(), /Datos de celular recuperados/);
  const pending = mock.select("late");
  assert.equal(mock.imei().props.value, "");
  assert.equal(mock.imei().props.disabled, true);
  await mock.select("partial");
  assert.equal(mock.imei().props.value, "");
  assert.match(mock.html(), /registro de celular está incompleto/);
  finishLate({ data: dual, error: null });
  await pending;
  assert.equal(mock.imei().props.value, "");
  assert.match(mock.html(), /registro de celular está incompleto/);

  mock.checkbox().props.onChange({ target: { checked: false } });
  assert.equal(mock.imei().props.required, false);
  assert.equal(mock.imei().props.disabled, true);
  assert.match(mock.html(), /Generar 2 cartas/);
  for (const id of ["error", "reject", "missing"]) {
    await mock.select(id);
    assert.equal(mock.checkbox().props.checked, true);
    assert.equal(mock.imei().props.value, "");
    assert.equal(mock.imei().props.disabled, false);
    assert.match(mock.html(), id === "missing" ? /no tiene celular registrado/ : /No se pudo consultar/);
  }
  await mock.select("");
  assert.equal(mock.imei().props.value, "");
  assert.deepEqual(mock.calls, ["single", "late", "partial", "error", "reject", "missing"]);
});
