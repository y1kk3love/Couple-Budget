// ================================================================
// js/weddingCalc.js — 결혼 준비 탭의 계산 (순수 함수, Node 테스트 대상)
// Firebase·DOM을 가져오지 않는다. weddingDb.js가 다시 내보내므로 기존 import는 그대로 동작한다.
// ================================================================

import { WEDDING_STATUSES } from "./constants.js";

// ── 파생 합계 — payments 배열이 지출의 유일한 원본 ─────────────

export function itemSpent(item) {
  return (item.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));

// ── 각자 몫 (선택 필드 split) ─────────────────────────────────
// 결제 한 건을 사람별로 나눠 적은 기록: split: [{ who(이메일), share(그 사람 몫), paid(그중 낸 돈) }].
// 예전에는 정산 금액 하나에 두 사람 것을 합쳐 적어서, 한 사람만 자기 몫을 낸 상태를 구분할 수 없었다.
// split이 없는 결제는 전과 똑같이 settledAmount/settled로 읽는다 — 기존 기록을 바꾸지 않는다.

// 읽기용 정리본. 몫은 0…결제 금액, 낸 돈은 0…몫. split이 없으면 null.
export function paymentSplit(p) {
  if (!Array.isArray(p?.split) || !p.split.length) return null;
  const amount = Number(p.amount) || 0;
  return p.split.map(s => {
    const share = clamp(s?.share, 0, amount);
    return { who: String(s?.who ?? ""), share, paid: clamp(s?.paid, 0, share) };
  });
}

// 기본 나눔 — 똑같이 나누고, 나누어떨어지지 않는 나머지는 앞사람부터 1원씩
export function defaultSplit(amount, people) {
  const total = Math.max(0, Math.round(Number(amount) || 0));
  const n = people.length || 1;
  const base = Math.floor(total / n);
  return people.map((who, i) => ({ who, share: base + (i < total - base * n ? 1 : 0), paid: 0 }));
}

// 한 사람의 몫을 고친다. 두 사람이면 나머지가 상대 몫이 된다 (몫의 합 = 결제 금액). 낸 돈은 새 몫을 넘지 않게 줄인다.
export function splitWithShare(split, amount, index, share) {
  const total = Math.max(0, Number(amount) || 0);
  const mine  = clamp(Math.round(Number(share) || 0), 0, total);
  return split.map((s, i) => {
    const next = i === index ? mine : split.length === 2 ? total - mine : s.share;
    return { ...s, share: next, paid: clamp(s.paid, 0, next) };
  });
}

// 한 사람이 낸 돈을 고친다 (0…그 사람 몫)
export function splitWithPaid(split, index, paid) {
  return split.map((s, i) => i === index ? { ...s, paid: clamp(Math.round(Number(paid) || 0), 0, s.share) } : s);
}

// 나눠 적은 내용을 결제에 기록한다. settledAmount·settled도 함께 맞춘다 —
// 합계만 읽는 화면(예산 줄의 그래프)과 아직 예전 코드를 쓰는 브라우저가 같은 숫자를 보게.
export function applySplit(payment, split) {
  const amount = Number(payment.amount) || 0;
  payment.split = split.map(s => ({ who: s.who, share: s.share, paid: s.paid }));
  payment.settledAmount = Math.min(amount, split.reduce((t, s) => t + s.paid, 0));
  payment.settled = amount > 0 && payment.settledAmount >= amount;
  return payment;
}

// 결제 한 건의 정산된 금액 — 나눠 적은 결제는 각자 낸 돈의 합, 아니면 settledAmount(부분 정산)가 원본이며,
// 그 필드가 없는 과거 기록은 settled 체크(true = 전액)로 해석. 결제 금액을 넘지 않게 클램프.
export function paymentSettled(p) {
  const amount = Number(p.amount) || 0;
  const split = paymentSplit(p);
  if (split) return Math.min(amount, split.reduce((t, s) => t + s.paid, 0));
  const raw = p.settledAmount ?? (p.settled ? amount : 0);
  return Math.max(0, Math.min(amount, Number(raw) || 0));
}

// 사람별 합계 — 나눠 적은 결제만 모은다. 반환: [{ who, share, paid, left }] (처음 나온 순서), 없으면 []
export function splitTotals(payments) {
  const by = new Map();
  for (const p of payments ?? []) {
    for (const s of paymentSplit(p) ?? []) {
      const t = by.get(s.who) ?? { who: s.who, share: 0, paid: 0, left: 0 };
      t.share += s.share; t.paid += s.paid; t.left += s.share - s.paid;
      by.set(s.who, t);
    }
  }
  return [...by.values()];
}

// 정산된 결제 금액 합 — 항목 모달에서 결제별로 입력한 정산 금액
export function itemSettled(item) {
  return (item.payments ?? []).reduce((s, p) => s + paymentSettled(p), 0);
}

// excluded: 정산 제외 항목(축의금으로 내는 식대 등)의 계획·지출 — 총예산에 넣지 않고 따로 보여 준다.
// 표시가 없는 기존 항목은 전과 똑같이 합산된다.
export function weddingTotals(items) {
  const totals = { planned: 0, spent: 0, byPayer: {}, excludedPlanned: 0, excludedSpent: 0 };
  for (const it of items) {
    const spent = itemSpent(it);
    if (it.excludeSettle) {
      totals.excludedPlanned += Number(it.planned) || 0;
      totals.excludedSpent   += spent;
      continue;
    }
    totals.planned += Number(it.planned) || 0;
    totals.spent   += spent;
    const key = it.payer ?? "both";
    totals.byPayer[key] = (totals.byPayer[key] ?? 0) + spent;
  }
  return totals;
}

// ── 진행 상태 ─────────────────────────────────────────────────
// 항목에 직접 고른 상태(status)가 있으면 그것, 없으면 결제 내역으로 정한다:
// 계획만큼 다 냈으면 결제완료, 일부라도 냈으면 계약완료, 업체가 적혀 있거나 연결돼 있으면 계약예정, 아니면 미정.

export function autoItemStatus(item) {
  const planned = Number(item.planned) || 0;
  const spent   = itemSpent(item);
  if (planned > 0 && spent >= planned) return "결제완료";
  if (spent > 0) return "계약완료";
  return (item.vendor ?? "").trim() || item.vendorId ? "계약예정" : "미정"; // vendorId: 업체 탭에서 확정해 연결한 항목
}

export function itemStatus(item) {
  return WEDDING_STATUSES.includes(item.status) ? item.status : autoItemStatus(item);
}

// ── 정산 ──────────────────────────────────────────────────────
// 기준 숫자는 미정산 = 결제 금액 − 정산된 금액 (예산 행에 보이는 것과 같은 계산).
// 각자 몫을 나눠 적은 결제(split)는 사람별로 남은 몫을 따로 모은다 (people).
// toSend는 나눠 적지 않은 결제에만 쓰는 참고값이다: 미정산 가운데 공동 항목은 절반, 한 사람이 부담하는 항목은 전액으로 본 금액.
// 정산 칸을 "받은 돈"으로 적는지 "정산이 끝난 결제 금액"으로 적는지는 쓰는 사람마다 달라서,
// 화면에서는 "반반으로 나누면"이라는 조건을 붙여 보여 준다.

export const settleShare = item => (item.payer ?? "both") === "both" ? 0.5 : 1;

// 반환: { planned, paid, unpaid, settled, unsettled, toSend, people, unsplit, rows, excluded, excludedPlanned }
//  people: 나눠 적은 결제의 사람별 { who, share, paid, left }
//  unsplit: 나눠 적지 않은 결제의 미정산 합 (누구 몫인지 알 수 없는 금액)
//  rows: 결제 건별 { item, index, payment, amount, settled, unsettled, share, toSend, split } — 미정산이 먼저, 그 안에서는 날짜순
//  excluded: 정산 제외 항목들
export function settleSummary(items) {
  const sum = { planned: 0, paid: 0, unpaid: 0, settled: 0, unsettled: 0, toSend: 0, people: [], unsplit: 0, rows: [], excluded: [], excludedPlanned: 0 };
  const split = [];
  for (const item of items) {
    const planned = Number(item.planned) || 0;
    if (item.excludeSettle) {
      sum.excluded.push(item);
      sum.excludedPlanned += planned;
      continue;
    }
    const share = settleShare(item);
    const spent = itemSpent(item);
    sum.planned += planned;
    sum.paid    += spent;
    sum.unpaid  += Math.max(0, planned - spent);
    (item.payments ?? []).forEach((payment, index) => {
      const amount    = Number(payment.amount) || 0;
      const settled   = paymentSettled(payment);
      const unsettled = amount - settled;
      const parts     = paymentSplit(payment);
      const toSend    = parts ? 0 : unsettled * share;
      sum.settled   += settled;
      sum.unsettled += unsettled;
      sum.toSend    += toSend;
      if (parts) split.push(payment); else sum.unsplit += unsettled;
      sum.rows.push({ item, index, payment, amount, settled, unsettled, share, toSend, split: parts });
    });
  }
  const byDate = (a, b) => (a.payment.date || "9999").localeCompare(b.payment.date || "9999");
  sum.rows.sort((a, b) => ((a.unsettled > 0 ? 0 : 1) - (b.unsettled > 0 ? 0 : 1)) || byDate(a, b));
  sum.toSend = Math.round(sum.toSend);
  sum.people = splitTotals(split);
  return sum;
}

// 한 사람의 상태를 짧게 — "다 냄" 또는 "500,000원 남음". 몫이 없는 사람은 빈 문자열
export function splitStatus(s, fmt = n => Math.round(n).toLocaleString("ko-KR")) {
  if (s.share <= 0) return "";
  return s.paid >= s.share ? "다 냄" : `${fmt(s.share - s.paid)}원 남음`;
}

// 카카오톡 등에 붙여 넣을 정산 안내문. nameOf: 이메일 → 표시 이름
export function settleText(sum, fmt = n => Math.round(n).toLocaleString("ko-KR"), nameOf = who => who) {
  const open = sum.rows.filter(r => r.unsettled > 0);
  const lines = open.map(r => {
    const label = r.payment.label && r.payment.label !== r.item.name ? ` ${r.payment.label}` : "";
    const done  = r.settled > 0 ? ` (정산 ${fmt(r.settled)}원)` : "";
    const who   = r.split
      ? ` (${r.split.filter(s => s.share > 0).map(s => `${nameOf(s.who)} ${splitStatus(s, fmt)}`).join(", ")})`
      : "";
    return `- ${r.item.name}${label} ${fmt(r.amount)}원${done} → 미정산 ${fmt(r.unsettled)}원${who}`;
  });
  const people = sum.people.filter(p => p.share > 0)
    .map(p => `${nameOf(p.who)}: ${p.left > 0 ? `${fmt(p.left)}원 남음` : "다 냄"}`);
  // 나눠 적지 않은 미정산에만 "반반이면" 참고값을 붙인다
  const half = sum.unsplit > 0 && sum.toSend > 0
    ? (people.length
      ? ` (나눠 적지 않은 ${fmt(sum.unsplit)}원은 공동 항목을 반반으로 나누면 ${fmt(sum.toSend)}원)`
      : ` (공동 항목을 반반으로 나누면 ${fmt(sum.toSend)}원)`)
    : "";
  const head = `미정산: ${fmt(sum.unsettled)}원${half}`;
  return [
    "[결혼 준비 정산]",
    head,
    ...(people.length ? [`각자 남은 몫 — ${people.join(" · ")}`] : []),
    `결제 ${fmt(sum.paid)}원 · 정산 완료 ${fmt(sum.settled)}원`,
    "",
    "미정산 내역",
    ...(lines.length ? lines : ["- 없음"]),
  ].join("\n");
}
