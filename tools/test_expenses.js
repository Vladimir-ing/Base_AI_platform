"use strict";
/* Проверка журнала оплат: подписка обновляет plan, отчёт суммирует, ₽-эквивалент */
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8");

function extract(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  let i = src.indexOf("{", start), depth = 0, end = i;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
  }
  return src.slice(start, end + 1);
}

function extractConstBlock(marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("marker missing: " + marker);
  return src.slice(start, src.indexOf("\nconst BRAND", start));
}

const consts = extractConstBlock("const CURRENCIES = ");
const harness = [
  "const CURRENCIES = [\"₽\",\"$\",\"€\"];",
  "const PERIODS = [\"месяц\",\"год\",\"разово\"];",
  "const EXPENSE_TYPES = [[\"subscription\",\"Подписка\"],[\"account\",\"Покупка аккаунта\"],[\"verification\",\"Верификация\"],[\"other\",\"Прочее\"]];",
  "const EXPENSE_TYPE_LABEL = Object.fromEntries(EXPENSE_TYPES);",
  "const CBR_CUR = { \"$\": \"USD\", \"€\": \"EUR\" };",
  "const STATE_VERSION = 2;",
  "const nz = v => (v == null ? \"\" : String(v));",
  "const todayISO = () => \"2026-11-02\";",
  "const uid = () => \"id-1\";",
  "const safeEntityId = (v, def) => v || def;",
  "const fmtMoney = (n, cur) => Math.round(n) + \" \" + (cur || \"₽\");",
  "let state = { platforms: [{ id: \"p1\", name: \"Claude\", plan: { tier: \"\", price: \"\", currency: \"₽\", period: \"месяц\", renewsOn: \"\", paymentId: \"\" }, checkedAt: \"\", updatedAt: \"\" }], expenses: [] };",
  "function byId(id) { return state.platforms.find(p => p.id === id); }",
  extract("parseAmount"),
  extract("normExpense"),
  extract("expenseRub"),
  extract("applySubscriptionExpense"),
  extract("upsertExpense"),
  extract("expensesInRange"),
  extract("reportTotals"),
  extract("reportByPlatform"),
  extract("moneyByCurLabel"),
  "return { state, upsertExpense, expensesInRange, reportTotals, reportByPlatform, moneyByCurLabel, expenseRub, normExpense };"
].join("\n");

const api = new Function(harness)();
const exp = api.upsertExpense({
  platformId: "p1",
  date: "2026-11-02",
  amount: 20,
  currency: "$",
  type: "subscription",
  period: "месяц",
  tier: "Pro",
  renewsOn: "2026-12-02",
  cbrRate: 90,
  note: "месяц"
});
api.upsertExpense({
  platformId: "p1",
  date: "2026-11-10",
  amount: 500,
  currency: "₽",
  type: "verification",
  note: "проверка"
});

const p = api.state.platforms[0];
const month = api.expensesInRange("2026-11-01", "2026-11-30");
const totals = api.reportTotals(month);
const byPlat = api.reportByPlatform(month);

const results = [
  ["подписка обновила price", p.plan.price === "20"],
  ["подписка обновила currency", p.plan.currency === "$"],
  ["подписка обновила tier", p.plan.tier === "Pro"],
  ["подписка обновила renewsOn", p.plan.renewsOn === "2026-12-02"],
  ["checkedAt = дата оплаты", p.checkedAt === "2026-11-02"],
  ["amountRub по курсу", exp.amountRub === 1800],
  ["в месяце 2 оплаты", month.length === 2],
  ["итог $", totals.byCur["$"] === 20],
  ["итог ₽", totals.byCur["₽"] === 500],
  ["справочно в ₽", totals.rub === 2300],
  ["разбивка по сервису", byPlat.length === 1 && byPlat[0].name === "Claude"],
  ["подпись валют", api.moneyByCurLabel(totals.byCur).indexOf("$") >= 0 && api.moneyByCurLabel(totals.byCur).indexOf("₽") >= 0]
];

results.forEach(r => console.log(r[0] + ":", r[1]));
const failed = results.filter(r => r[1] !== true);
console.log(failed.length ? "FAIL: " + failed.map(f => f[0]).join(", ") : "ALL OK");
process.exit(failed.length ? 1 : 0);
