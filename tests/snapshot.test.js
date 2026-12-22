// 저장해 둔 화면 (js/snapshot.js) — 이 기기에만 남는 보여 주기용 사본
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import state from "../js/state.js";
import { ymKey } from "../js/utils.js";
import { applyFixedItemsToMonth } from "../js/db.js";
import { SNAPSHOT_KEY, saveSnapshot, applySnapshot, clearSnapshot, contentKey } from "../js/snapshot.js";

const mem = new Map();
globalThis.localStorage = {
  getItem: k => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
};
const now = new Date();
const Y = now.getFullYear(), M = now.getMonth() + 1, YM = ymKey(Y, M);
const saved = () => mem.has(SNAPSHOT_KEY);

function server() { // 서버본으로 다 읽은 상태
  Object.assign(state, {
    currentYear: Y, currentMonth: M, currentUser: { email: "minsu@example.com" }, saved: null,
    transactions: [{ id: "a", name: "커피", amount: 4500, type: "expense", category: "cafe", date: `${YM}-01`, year: Y, month: M }],
    transactionsYM: YM,
    fixedItems: [{ id: "f1", name: "월세", amount: 800000, type: "expense", category: "rent", day: 1 }],
    budgetDefault: 100, budgetMonths: { [YM]: 200 }, budget: 200,
  });
  state.wedding.items = [{ id: "w1", name: "예식장", planned: 1 }];
  state.wedding.events = [{ id: "e1", title: "촬영", date: `${YM}-20` }, { id: "e2", title: "본식", date: "2099-01-01" }];
}
function wipe() { // 앱을 새로 연 상태
  Object.assign(state, { transactions: [], transactionsYM: null, fixedItems: [], budgetDefault: null, budgetMonths: {}, budget: null, saved: null });
  state.wedding.items = []; state.wedding.events = [];
}
beforeEach(() => { mem.clear(); server(); globalThis.__resetStore({}); });

test("저장한 화면을 그대로 되살린다", () => {
  const key = (state.wedding.events.pop(), contentKey());
  saveSnapshot(12345);
  wipe();
  assert.equal(applySnapshot(), true);
  assert.equal(contentKey(), key);
  assert.equal(state.budget, 200, "이번 달 전용 예산이 우선");
  assert.equal(state.saved.accum, 12345);
  assert.ok(state.saved.at > 0);
});

test("결혼 예산과 다른 달 일정은 기기에 남기지 않는다", () => {
  saveSnapshot(0);
  const raw = mem.get(SNAPSHOT_KEY);
  assert.ok(!raw.includes("예식장") && !raw.includes("본식"));
  assert.ok(raw.includes("촬영"));
});

test("저장본으로는 고정비를 자동 기록하지 않는다", async () => {
  state.transactions = [];
  saveSnapshot(0);
  wipe();
  applySnapshot();
  assert.equal(state.transactionsYM, null);
  await applyFixedItemsToMonth(Y, M);
  assert.deepEqual(globalThis.__writes, []);
});

test("다른 계정·지난달·깨진 저장본은 보여 주지 않고 지운다", () => {
  saveSnapshot(0);
  const good = JSON.parse(mem.get(SNAPSHOT_KEY));
  state.currentUser = { email: "jieun@example.com" };
  assert.equal(applySnapshot(), false);
  assert.equal(saved(), false);

  state.currentUser = { email: "minsu@example.com" };
  for (const bad of [{ ...good, ym: "2020-01" }, { ...good, v: 0 }, { ...good, transactions: null }]) {
    mem.set(SNAPSHOT_KEY, JSON.stringify(bad));
    assert.equal(applySnapshot(), false);
    assert.equal(saved(), false);
  }
  mem.set(SNAPSHOT_KEY, "{깨짐");
  assert.equal(applySnapshot(), false);
  assert.equal(state.saved, null);
});

test("저장하지 않는 경우: 로그아웃, 다른 달, 서버본이 아닌 내용", () => {
  state.currentUser = null; saveSnapshot(0); assert.equal(saved(), false);
  server(); state.currentYear = Y - 1; state.transactionsYM = ymKey(Y - 1, M); saveSnapshot(0); assert.equal(saved(), false);
  server(); state.transactionsYM = null; saveSnapshot(0); assert.equal(saved(), false);
  server(); state.saved = { at: 1, accum: 0 }; saveSnapshot(0); assert.equal(saved(), false);
  server(); saveSnapshot(0); assert.equal(saved(), true);
  clearSnapshot(); assert.equal(saved(), false);
});

test("저장소가 막혀 있어도 예외 없이 지나간다", () => {
  const real = globalThis.localStorage;
  const boom = () => { throw new Error("SecurityError"); };
  globalThis.localStorage = { getItem: boom, setItem: boom, removeItem: boom };
  saveSnapshot(0); clearSnapshot();
  assert.equal(applySnapshot(), false);
  globalThis.localStorage = real;
});

test("필드 순서가 달라도 같은 내용으로 본다", () => {
  const a = contentKey();
  state.transactions = state.transactions.map(t => Object.fromEntries(Object.entries(t).reverse()));
  assert.equal(contentKey(), a);
  state.transactions[0].amount = 1;
  assert.notEqual(contentKey(), a);
});
