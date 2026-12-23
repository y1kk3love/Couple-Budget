// 결혼 준비 자료 가져오기 — 변환·대조·정산 계산 (js/weddingImport.js, js/weddingCalc.js)
// 자료는 지어낸 것이다. 실제 자료는 저장소에 두지 않는다.
import test from "node:test";
import assert from "node:assert/strict";
import {
  parseImportSource, buildImportEntries, planImport, buildImportOps, countStates, canImport, similarName,
} from "../js/weddingImport.js";
import { settleSummary, settleText, autoItemStatus, itemStatus, weddingTotals } from "../js/weddingCalc.js";
import { writeWeddingImport } from "../js/weddingDb.js";

const SRC = {
  w: { d: "2030-05-05", t: "12:30", p: "가나홀" },
  items: [
    { id: 1, c: "예식장", n: "대관비", v: "가나홀", p: "가나홀", t: 2000000, s: "", m: "", sp: false },
    { id: 2, c: "예식장", n: "식비", v: "가나홀", p: "가나홀", t: 5000000, s: "계약완료", m: "축의금으로 결제", sp: true },
    { id: 3, c: "신혼여행", n: "항공", v: "", p: "", t: 3000000, s: "", m: "", sp: false },
    { id: 4, c: "예물", n: "웨딩밴드", v: "다라주얼리", p: "다라주얼리", t: 3000000, s: "", m: "", sp: false },
  ],
  pays: [
    { id: 1, i: 1, d: "2029-12-01", l: "계약금", a: 2000000, k: "선결제", sm: 500000 },
    { id: 2, i: 4, d: "2029-11-01", l: "잔금", a: 3000000, k: "선결제", sm: 1500000 },
  ],
  evs: [
    { id: 1, d: "2030-01-10", t: "14:00", c: "예물", x: "반지 픽업", v: "다라주얼리", dn: false, i: 4 },
    { id: 2, d: "2030-05-05", t: "12:30", c: "본식", x: "결혼식", v: "가나홀", dn: false },
    { id: 3, d: "", t: "", c: "신혼여행", x: "여행지 정하기", v: "", dn: false },
  ],
  vm: {}, cg: [{ id: 1, n: "사회자" }],
  cands: [{ id: 1, g: 1, n: "홍길동 사회자", a: 300000, m: "음원 편집 가능", o: false, u: "https://example.com/mc", pk: false }],
};
const EMPTY = { items: [], tasks: [], vendors: [], events: [], config: null };
const byKind = (rows, kind) => rows.filter(r => r.kind === kind);

test("parseImportSource: JSON과, 상태를 품은 HTML을 모두 읽는다", () => {
  assert.equal(parseImportSource(JSON.stringify(SRC)).ok, true);
  const html = `<html><script id="state" type="application/json">${JSON.stringify(SRC)}</script></html>`;
  assert.equal(parseImportSource(html).ok, true);
  assert.equal(parseImportSource("그냥 글").ok, false);
  assert.equal(parseImportSource(JSON.stringify({ foo: 1 })).ok, false);
});

test("buildImportEntries: 결제의 정산 금액은 받은 절반의 두 배, 결제 금액을 넘지 않는다", () => {
  const entries = buildImportEntries(SRC);
  const hall = entries.find(e => e.id === "art_i1");
  assert.deepEqual(hall.data.payments.map(p => [p.amount, p.settledAmount, p.settled]), [[2000000, 1000000, false]]);
  const band = entries.find(e => e.id === "art_i4");
  assert.deepEqual(band.data.payments.map(p => [p.amount, p.settledAmount, p.settled]), [[3000000, 3000000, true]]);
  assert.equal(hall.data.payer, "both");
});

test("buildImportEntries: 따로 계산하는 항목·직접 고른 상태·날짜 없는 일정", () => {
  const entries = buildImportEntries(SRC);
  const meal = entries.find(e => e.id === "art_i2");
  assert.equal(meal.data.excludeSettle, true);
  assert.equal(meal.data.status, "계약완료");              // 자동 상태(계약예정)와 달라서 남긴다
  assert.equal("status" in entries.find(e => e.id === "art_i1").data, false); // 자동과 같으면 쓰지 않는다
  assert.equal(entries.find(e => e.id === "art_t3").col, "wedding_tasks");    // 날짜 없는 일정 → 할 일
  assert.equal(entries.find(e => e.id === "art_e1").linkItem, 4);
  const cand = entries.find(e => e.id === "art_c1");
  assert.equal(cand.data.group, "사회자");
  assert.equal(cand.data.url, "https://example.com/mc");
  assert.deepEqual(entries.find(e => e.kind === "config").data, { date: "2030-05-05", time: "12:30", place: "가나홀" });
});

test("planImport: 비어 있는 앱에는 전부 새 항목이고, 쓰는 문서는 모두 art_ ID다", () => {
  const rows = planImport(buildImportEntries(SRC), EMPTY);
  assert.equal(rows.every(r => r.state === "new" && r.checked), true);
  const ops = buildImportOps(rows, rows.map(r => r.key));
  assert.equal(ops.length, rows.length);
  assert.equal(ops.filter(o => o.col !== "settings").every(o => o.id.startsWith("art_")), true);
  assert.equal(ops.find(o => o.id === "art_e1").data.itemId, "art_i4"); // 일정 → 같이 가져오는 항목에 연결
  assert.equal(ops.find(o => o.col === "settings").merge, true);
});

test("planImport: 같은 결제·비슷한 이름은 중복 의심, 같은 분류는 겹칠 수 있음 — 둘 다 기본으로 꺼 둔다", () => {
  const existing = {
    ...EMPTY,
    items: [
      { id: "x1", name: "예식장", category: "venue", planned: 2000000, payments: [{ label: "계약금", amount: 2000000, date: "2029-12-01" }], order: 0 },
      { id: "x2", name: "예물 반지", category: "jewelry", planned: 3000000, payments: [], order: 1 },
    ],
    events: [{ id: "e1", title: "반지 찾으러 가기", date: "2030-01-10", time: "14:00" }],
    vendors: [{ id: "v1", name: "가나홀", category: "venue", status: "chosen" }],
  };
  const rows = planImport(buildImportEntries(SRC), existing);
  const state = id => rows.find(r => r.id === id).state;
  assert.equal(state("art_i1"), "dup");      // 같은 결제
  assert.equal(state("art_i2"), "overlap");  // 같은 분류에 기존 항목
  assert.equal(state("art_i3"), "new");
  assert.equal(state("art_i4"), "dup");      // 같은 분류·같은 계획 금액
  assert.equal(state("art_e1"), "dup");      // 같은 날 같은 시각
  assert.equal(rows.find(r => r.kind === "vendor" && r.data.name === "가나홀").state, "dup");
  assert.equal(rows.filter(r => r.state !== "new").every(r => !r.checked), true);
  // 중복이라 건너뛴 항목에 걸린 일정은 겹친 기존 항목에 연결된다
  const ops = buildImportOps(rows, rows.filter(r => canImport(r)).map(r => r.key).filter(k => k !== rows.find(r => r.id === "art_i4").key));
  assert.equal(ops.find(o => o.id === "art_e1").data.itemId, "x2");
  // 새 항목의 순서는 기존 항목 뒤
  assert.equal(rows.find(r => r.id === "art_i3").data.order > 1, true);
});

test("planImport: 앱의 결혼식 날짜와 다르면 날짜를 건드리지 않고, 그 날짜에 맞춘 일정도 꺼 둔다", () => {
  const rows = planImport(buildImportEntries(SRC), { ...EMPTY, config: { date: "2030-06-06" } });
  const cfg = rows.find(r => r.kind === "config");
  assert.equal(cfg.state, "conflict");
  assert.equal(canImport(cfg), false);
  assert.equal(rows.find(r => r.id === "art_e2").state, "overlap");
  assert.equal(buildImportOps(rows, rows.map(r => r.key)).some(o => o.col === "settings"), false);
});

test("planImport: 앱에 날짜가 있으면 비어 있는 시간·장소만 채운다", () => {
  const rows = planImport(buildImportEntries(SRC), { ...EMPTY, config: { date: "2030-05-05", memo: "메모" } });
  const cfg = rows.find(r => r.kind === "config");
  assert.equal(cfg.state, "new");
  assert.deepEqual(cfg.data, { time: "12:30", place: "가나홀" });
});

test("planImport: 한 번 가져온 뒤 다시 하면 전부 이미 있음 — 쓸 것이 없다", () => {
  const first = planImport(buildImportEntries(SRC), EMPTY);
  const ops = buildImportOps(first, first.map(r => r.key));
  const after = { items: [], tasks: [], vendors: [], events: [], config: null };
  const KEY = { wedding_items: "items", wedding_tasks: "tasks", wedding_vendors: "vendors", wedding_events: "events" };
  for (const o of ops) {
    if (o.col === "settings") after.config = { ...o.data };
    else after[KEY[o.col]].push({ id: o.id, ...o.data });
  }
  const again = planImport(buildImportEntries(SRC), after);
  assert.deepEqual(countStates(again), { new: 0, overlap: 0, dup: 0, imported: again.length, conflict: 0 });
  assert.equal(buildImportOps(again, again.map(r => r.key)).length, 0);
});

test("planImport: 가져온 것 일부만 있어도, 나머지가 가져온 문서와 중복으로 묶이지 않는다", () => {
  const first = planImport(buildImportEntries(SRC), EMPTY);
  const one = buildImportOps(first, first.filter(r => r.id === "art_i1").map(r => r.key))[0];
  const rows = planImport(buildImportEntries(SRC), { ...EMPTY, items: [{ id: one.id, ...one.data }] });
  assert.equal(rows.find(r => r.id === "art_i1").state, "imported");
  assert.equal(rows.find(r => r.id === "art_i2").state, "new"); // 같은 분류지만 상대는 가져온 문서
});

test("similarName: 같거나 품거나 절반 넘게 겹치면 비슷하다", () => {
  assert.equal(similarName("청첩장", "청첩장, 모바일, 식권"), true);
  assert.equal(similarName("스튜디오 촬영", "스튜디오촬영"), true);
  assert.equal(similarName("항공", "답례품"), false);
});

test("정산: 미정산은 결제 − 정산, 따로 계산하는 항목은 빠진다", () => {
  const items = buildImportEntries(SRC).filter(e => e.kind === "item").map(e => ({ id: e.id, ...e.data }));
  const sum = settleSummary(items);
  assert.equal(sum.planned, 8000000);        // 식비 5,000,000은 따로
  assert.equal(sum.excludedPlanned, 5000000);
  assert.equal(sum.paid, 5000000);
  assert.equal(sum.settled, 4000000);
  assert.equal(sum.unsettled, 1000000);
  assert.equal(sum.toSend, 500000);          // 공동 항목은 절반
  assert.equal(sum.rows[0].unsettled > 0, true); // 미정산이 먼저
  const text = settleText(sum, n => n.toLocaleString("ko-KR"));
  assert.match(text, /미정산: 1,000,000원/);
  const totals = weddingTotals(items);
  assert.equal(totals.planned, 8000000);
  assert.equal(totals.excludedPlanned, 5000000);
});

test("진행 상태: 직접 고른 값이 먼저, 없으면 결제 내역으로", () => {
  assert.equal(autoItemStatus({ planned: 100, payments: [{ amount: 100 }] }), "결제완료");
  assert.equal(autoItemStatus({ planned: 100, payments: [{ amount: 10 }] }), "계약완료");
  assert.equal(autoItemStatus({ planned: 100, payments: [], vendor: "가나홀" }), "계약예정");
  assert.equal(autoItemStatus({ planned: 100, payments: [], vendorId: "v1" }), "계약예정");
  assert.equal(autoItemStatus({ planned: 100, payments: [] }), "미정");
  assert.equal(itemStatus({ planned: 100, payments: [], status: "진행중" }), "진행중");
  assert.equal(itemStatus({ planned: 100, payments: [], status: "없는 상태" }), "미정");
});

test("writeWeddingImport: 500건 초과 작업도 450건씩 분할 커밋한다", async () => {
  globalThis.__latency = 0;
  globalThis.__resetStore({ wedding_tasks: {} });
  const ops = Array.from({ length: 500 }, (_, i) => ({
    col: "wedding_tasks", id: `art_t${i}`,
    data: { title: `할 일 ${i}`, period: "anytime", done: false, memo: "", order: i },
  }));
  await writeWeddingImport(ops);
  assert.equal(globalThis.__store.wedding_tasks.size, 500);
});
