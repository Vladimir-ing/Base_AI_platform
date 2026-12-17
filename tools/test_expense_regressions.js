"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const security = require("../assets/security-utils.js");

// Use the app's handlers and state without opening a browser or connecting to Supabase.
process.env.TZ = "Asia/Krasnoyarsk";
let now = Date.parse("2026-11-30T18:00:00Z"); // Dec 1, 01:00 local
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
}

const nodes = new Map();
const document = {
  addEventListener() {},
  querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      handlers: {},
      addEventListener(type, fn) { this.handlers[type] = fn; },
      scrollIntoView() {}
    });
    return nodes.get(selector);
  }
};
const context = vm.createContext({
  document,
  window: { AICoreSecurity: security, addEventListener() {} },
  Date: TestDate
});
const run = code => vm.runInContext(code, context);
const app = readFileSync(path.join(__dirname, "../assets/app.js"), "utf8");
assert.match(app, /^startApp\(\);$/m);
run(app.replace(/^startApp\(\);$/m, ""));
run('modal = async () => "replace"; askConfirm = async () => true; save = render = toast = () => {};');

async function checkImport(backup, { seedOnly = false } = {}) {
  const platformId = seedOnly ? "seed-one" : "local-one";
  context.platformId = platformId;
  context.backup = backup;
  await run(`
    state.meta = null;
    state.payments = [];
    state.platforms = [normalize({ id: platformId, name: "One", purpose: "Before" })];
    if (!platformId.startsWith("seed-")) state.platforms.push(normalize({ id: "local-two", name: "Two" }));
    state.expenses = [normExpense({ id: "keep-one", platformId, date: "2026-12-01", amount: 100 })];
    if (!platformId.startsWith("seed-")) state.expenses.push(normExpense({
      id: "keep-two", platformId: "local-two", date: "2026-12-31", amount: 200
    }));
    doImport(backup);
  `);
  assert.equal(run("state.platforms[0].purpose"), "From backup");
  assert.equal(run("state.platforms[0].id"), platformId);
  return JSON.parse(run("JSON.stringify(state.expenses)"));
}

async function main() {
  const legacyBackup = { platforms: [{ id: "backup-one", name: "One", purpose: "From backup" }] };
  const check = process.argv[2] || "all";

  if (check === "all" || check === "import") {
    let rows = await checkImport(legacyBackup);
    assert.deepEqual(rows.map(row => row.id), ["keep-one", "keep-two"]);
    rows = await checkImport(legacyBackup, { seedOnly: true });
    assert.deepEqual(rows.map(row => row.id), ["keep-one"]);
    rows = await checkImport({ ...legacyBackup, expenses: [] });
    assert.deepEqual(rows.map(row => row.id), ["keep-two"]);
    rows = await checkImport({ ...legacyBackup, expenses: [
      { id: "backup-expense", platformId: "backup-one", date: "2026-12-15", amount: 300 }
    ] });
    assert.deepEqual(rows.map(row => [row.platformId, row.amount]), [["local-two", 200], ["local-one", 300]]);

    await run("state.platforms = [normalize({ id: 'seed-one', name: 'One' })]; state.expenses = []; doImport(backup);");
    assert.equal(run("state.platforms[0].id"), "backup-one");
    assert.equal(run("state.expenses[0].platformId"), "backup-one");
  }

  if (check === "all" || check === "month") {
    const box = document.querySelector("#expenseReport");
    run(`state.expenses = ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01"]
      .map((date, i) => normExpense({ id: "row-" + i, platformId: "p1", date, amount: (i + 1) * 100 }));`);
    document.querySelector("#reportBtn").handlers.click();
    assert.match(box.innerHTML, /id='reportFrom' type='date' value='2026-12-01'/);
    assert.match(box.innerHTML, /id='reportTo' type='date' value='2026-12-31'/);
    assert.match(box.innerHTML, /<span>Итого по валютам<\/span><strong>500 ₽<\/strong>/);
    assert.match(box.innerHTML, /<span>Записей<\/span><strong>2<\/strong>/);

    const selectMonth = offset => box.handlers.click({
      target: { closest: () => ({ dataset: { act: "reportMonth", offset } }) }
    });
    selectMonth("-1");
    assert.match(box.innerHTML, /id='reportFrom' type='date' value='2026-11-01'/);
    assert.match(box.innerHTML, /id='reportTo' type='date' value='2026-11-30'/);

    now = Date.parse("2024-03-01T00:00:00Z");
    selectMonth("-1");
    assert.match(box.innerHTML, /id='reportTo' type='date' value='2024-02-29'/);
  }

  console.log("Expense regressions passed (" + check + ").");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
