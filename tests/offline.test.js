// 연결이 끊겼을 때 — Firestore는 getDocs를 실패시키지 않고 빈 결과(fromCache)를 돌려준다.
// 그 빈 결과를 "데이터가 없다"로 믿고 화면을 비우거나 쓰기를 판단하면 안 된다 (js/reads.js)
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import state from "../js/state.js";
import * as db from "../js/db.js";
import * as wedding from "../js/weddingDb.js";
import { buildBackup } from "../js/backup.js";

const tick = () => new Promise(r => setTimeout(r, 20));
const writes = () => globalThis.__writes.map(w => `${w.op}:${w.col}/${w.id}`);
const row = (id, o = {}) => ({ [id]: { name: id, amount: 1000, type: "expense", category: "food", kind: "variable", date: "2026-11-03", year: 2026, month: 11, ...o } });

beforeEach(() => {
  globalThis.__latency = 0;
  globalThis.__failReads = globalThis.__failWrites = false;
  globalThis.__offline = true;
  globalThis.__resetStore({
    transactions: { ...row("a"), ...row("b", { date: "2026-10-01", month: 10 }) },
    fixed_items: { f1: { name: "월세", amount: 1, type: "expense", category: "rent", day: 1 } },
    budget_plans: { "minsu@example.com": { owner: "minsu@example.com", income: 1, items: [] } },
    wedding_tasks: { tpl_0: { title: "상견례", period: "m12", done: true, order: 0 } },
  });
  db.unwatchTransactions();
  Object.assign(state, {
    currentYear: 2026, currentMonth: 11, transactions: [], transactionsYM: null,
    fixedItems: [], budgetPlans: [], budgetPlansReady: true,
  });
});

const offline = { code: "unavailable" };

test("오프라인 조회는 빈 목록이 아니라 실패로 끝난다", async () => {
  await assert.rejects(db.fetchTransactions(), offline);
  await assert.rejects(db.fetchFixedItems(), offline);
  await assert.rejects(db.fetchAllTransactions(), offline, "CSV 가져오기가 '겹치는 것 없음'으로 판단하지 않는다");
  await assert.rejects(db.updateCategoryByName("a", "expense", "cafe"), offline);
  await assert.rejects(db.deleteFixedItem("f1"), offline);
  assert.equal(state.transactionsYM, null);
  assert.deepEqual(writes(), []);
});

test("오프라인이면 체크리스트 템플릿을 불러오지 않는다 — 체크해 둔 할 일을 되돌리지 않게", async () => {
  await assert.rejects(wedding.seedWeddingChecklist(), offline);
  await assert.rejects(wedding.readWeddingAll(), offline);
  assert.deepEqual(writes(), []);
  assert.equal(globalThis.__store.wedding_tasks.get("tpl_0").done, true);
});

test("예산안을 읽지 못한 것과 예산안이 없는 것을 구분한다", async () => {
  await db.fetchBudgetPlans();
  assert.equal(state.budgetPlansReady, false);
  globalThis.__offline = false;
  await db.fetchBudgetPlans();
  assert.equal(state.budgetPlansReady, true);
  assert.equal(state.budgetPlans.length, 1);
});

test("오프라인 백업은 빈 파일을 만들지 않고 읽지 못했다고 남긴다", async () => {
  const b = await buildBackup();
  assert.equal(b.collections.transactions, undefined);
  assert.ok(b.skipped.includes("transactions") && b.skipped.includes("settings/budget"));
});

test("실시간 사본: 서버본이 오기 전의 빈 알림은 믿지 않고, 연결되면 알린다", async () => {
  let late = 0;
  const remote = [];
  db.watchTransactions(ids => remote.push(...ids), () => late++);
  await tick();
  await assert.rejects(db.fetchTransactions(), offline, "빈 사본으로 이번 달을 비우지 않는다");
  assert.equal(late, 0);

  globalThis.__online();
  assert.equal(late, 1);
  await db.fetchTransactions();
  assert.deepEqual(state.transactions.map(t => t.id), ["a"]);
  assert.equal((await db.fetchAllTransactions()).length, 2);

  // 내 저장이 서버에서 확인됐다는 알림(내용은 그대로)은 상대의 변경으로 치지 않는다
  await db.updateTransaction("a", { amount: 2000 });
  await tick();
  assert.deepEqual(remote, []);
  globalThis.__remote("transactions", "a", { amount: 3000 }, true);
  assert.deepEqual(remote, ["a"]);
  assert.equal(state.transactions[0].amount, 3000);
  db.unwatchTransactions();
});
