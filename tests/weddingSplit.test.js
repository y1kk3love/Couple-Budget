// 결제를 각자 몫으로 나눠 적는 계산 (js/weddingCalc.js) — 꾸며 낸 자료로만 검사한다
// 실행: npm test
import test from "node:test";
import assert from "node:assert/strict";
import {
  paymentSplit, defaultSplit, splitWithShare, splitWithPaid, applySplit, splitTotals, splitStatus,
  paymentSettled, itemSettled, settleSummary, settleText,
} from "../js/weddingCalc.js";

const A = "a@example.com", B = "b@example.com";

test("split이 없는 결제는 전과 똑같이 읽는다", () => {
  assert.equal(paymentSplit({ amount: 300, settledAmount: 100 }), null);
  assert.equal(paymentSplit({ amount: 300, split: [] }), null);
  assert.equal(paymentSettled({ amount: 300, settledAmount: 100 }), 100);
  assert.equal(paymentSettled({ amount: 300, settled: true }), 300);   // 과거 기록
  assert.equal(paymentSettled({ amount: 300 }), 0);
});

test("defaultSplit: 반반, 홀수 금액의 1원은 앞사람에게", () => {
  assert.deepEqual(defaultSplit(3000000, [A, B]), [{ who: A, share: 1500000, paid: 0 }, { who: B, share: 1500000, paid: 0 }]);
  assert.deepEqual(defaultSplit(101, [A, B]).map(s => s.share), [51, 50]);
});

test("splitWithShare: 한 사람 몫을 고치면 나머지가 상대 몫, 낸 돈은 몫을 넘지 않는다", () => {
  let split = defaultSplit(3000000, [A, B]);
  split = splitWithPaid(split, 0, 1500000);
  split = splitWithShare(split, 3000000, 0, 1300000);
  assert.deepEqual(split, [{ who: A, share: 1300000, paid: 1300000 }, { who: B, share: 1700000, paid: 0 }]);
  split = splitWithShare(split, 3000000, 1, 9999999);   // 결제 금액을 넘는 몫
  assert.deepEqual(split.map(s => s.share), [0, 3000000]);
  assert.equal(split[0].paid, 0);
});

test("splitWithPaid: 0과 자기 몫 사이로 맞춘다", () => {
  const split = defaultSplit(1000, [A, B]);
  assert.equal(splitWithPaid(split, 1, 700)[1].paid, 500);
  assert.equal(splitWithPaid(split, 1, -5)[1].paid, 0);
  assert.equal(splitWithPaid(split, 1, 200)[0].paid, 0);  // 다른 사람은 그대로
});

test("applySplit: settledAmount·settled를 낸 돈의 합에 맞춘다", () => {
  const p = { label: "계약금", amount: 3000000, date: "2030-01-01" };
  applySplit(p, splitWithPaid(defaultSplit(p.amount, [A, B]), 0, 1500000));
  assert.equal(p.settledAmount, 1500000);
  assert.equal(p.settled, false);
  assert.equal(paymentSettled(p), 1500000);
  applySplit(p, splitWithPaid(paymentSplit(p), 1, 1500000));
  assert.equal(p.settled, true);
  assert.deepEqual(Object.keys(p.split[0]), ["who", "share", "paid"]);
});

test("paymentSettled: 나눠 적은 결제는 settledAmount보다 split을 따른다", () => {
  const p = { amount: 1000, settledAmount: 1000, settled: true, split: [{ who: A, share: 500, paid: 500 }, { who: B, share: 500, paid: 0 }] };
  assert.equal(paymentSettled(p), 500);
  assert.equal(itemSettled({ payments: [p, { amount: 200, settledAmount: 50 }] }), 550);
});

test("paymentSplit: 이상한 값은 범위 안으로 읽는다 (쓰지는 않는다)", () => {
  const p = { amount: 1000, split: [{ who: A, share: 5000, paid: "9999" }, { who: B, share: -3, paid: 10 }] };
  assert.deepEqual(paymentSplit(p), [{ who: A, share: 1000, paid: 1000 }, { who: B, share: 0, paid: 0 }]);
  assert.equal(p.split[0].share, 5000);
});

test("정산 요약: 사람별 남은 몫과, 나눠 적지 않은 미정산을 따로 센다", () => {
  const items = [
    { id: "i1", name: "예식장", planned: 5000000, payer: "both", payments: [
      { label: "계약금", amount: 3000000, date: "2030-01-01", split: [{ who: A, share: 1500000, paid: 1500000 }, { who: B, share: 1500000, paid: 0 }] },
      { label: "중도금", amount: 1000000, date: "2030-02-01", settledAmount: 400000 },
    ] },
    { id: "i2", name: "반지", planned: 2000000, payer: "both", payments: [
      { label: "잔금", amount: 2000000, date: "2030-03-01", split: [{ who: A, share: 800000, paid: 800000 }, { who: B, share: 1200000, paid: 700000 }] },
    ] },
    { id: "i3", name: "식비", planned: 9000000, excludeSettle: true, payments: [
      { label: "식대", amount: 100, split: [{ who: A, share: 50, paid: 0 }, { who: B, share: 50, paid: 0 }] },
    ] },
  ];
  const sum = settleSummary(items);
  assert.equal(sum.paid, 6000000);
  assert.equal(sum.settled, 1500000 + 400000 + 1500000);
  assert.equal(sum.unsettled, 6000000 - 3400000);
  assert.equal(sum.unsplit, 600000);             // 중도금의 미정산
  assert.equal(sum.toSend, 300000);              // 나눠 적지 않은 것만 반반
  assert.deepEqual(sum.people, [
    { who: A, share: 2300000, paid: 2300000, left: 0 },
    { who: B, share: 2700000, paid: 700000, left: 2000000 },   // 따로 계산하는 항목은 빠진다
  ]);
  assert.equal(sum.unsplit + sum.people.reduce((t, p) => t + p.left, 0), sum.unsettled);
  const name = who => (who === A ? "가" : "나");
  const text = settleText(sum, n => n.toLocaleString("ko-KR"), name);
  assert.match(text, /각자 남은 몫 — 가: 다 냄 · 나: 2,000,000원 남음/);
  assert.match(text, /예식장 계약금 3,000,000원 \(정산 1,500,000원\) → 미정산 1,500,000원 \(가 다 냄, 나 1,500,000원 남음\)/);
  assert.match(text, /나눠 적지 않은 600,000원은 공동 항목을 반반으로 나누면 300,000원/);
});

test("splitTotals·splitStatus: 항목 한 줄에 쓰는 사람별 상태", () => {
  const pays = [
    { amount: 1000, split: [{ who: A, share: 500, paid: 500 }, { who: B, share: 500, paid: 100 }] },
    { amount: 400, settledAmount: 400 },
  ];
  const t = splitTotals(pays);
  assert.deepEqual(t.map(p => splitStatus(p)), ["다 냄", "400원 남음"]);
  assert.equal(splitStatus({ share: 0, paid: 0 }), "");
  assert.deepEqual(splitTotals([{ amount: 400, settledAmount: 400 }]), []);
});
