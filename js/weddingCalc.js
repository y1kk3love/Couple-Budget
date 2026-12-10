// ================================================================
// js/weddingCalc.js — 결혼 준비 탭의 계산 (순수 함수, Node 테스트 대상)
// Firebase·DOM을 가져오지 않는다. weddingDb.js가 다시 내보내므로 기존 import는 그대로 동작한다.
// ================================================================

import { WEDDING_STATUSES } from "./constants.js";

// ── 파생 합계 — payments 배열이 지출의 유일한 원본 ─────────────

export function itemSpent(item) {
  return (item.payments ?? []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
}

// 결제 한 건의 정산된 금액 — settledAmount(부분 정산)가 원본이며,
// 그 필드가 없는 과거 기록은 settled 체크(true = 전액)로 해석. 결제 금액을 넘지 않게 클램프.
export function paymentSettled(p) {
  const amount = Number(p.amount) || 0;
  const raw = p.settledAmount ?? (p.settled ? amount : 0);
  return Math.max(0, Math.min(amount, Number(raw) || 0));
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
// toSend는 참고값이다: 미정산 가운데 공동 항목은 절반, 한 사람이 부담하는 항목은 전액으로 본 금액.
// 정산 칸을 "받은 돈"으로 적는지 "정산이 끝난 결제 금액"으로 적는지는 쓰는 사람마다 달라서,
// 화면에서는 "반반으로 나누면"이라는 조건을 붙여 보여 준다.

export const settleShare = item => (item.payer ?? "both") === "both" ? 0.5 : 1;

// 반환: { planned, paid, unpaid, settled, unsettled, toSend, rows, excluded, excludedPlanned }
//  rows: 결제 건별 { item, index, payment, amount, settled, unsettled, share, toSend } — 미정산이 먼저, 그 안에서는 날짜순
//  excluded: 정산 제외 항목들
export function settleSummary(items) {
  const sum = { planned: 0, paid: 0, unpaid: 0, settled: 0, unsettled: 0, toSend: 0, rows: [], excluded: [], excludedPlanned: 0 };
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
      sum.settled   += settled;
      sum.unsettled += unsettled;
      sum.toSend    += unsettled * share;
      sum.rows.push({ item, index, payment, amount, settled, unsettled, share, toSend: unsettled * share });
    });
  }
  const byDate = (a, b) => (a.payment.date || "9999").localeCompare(b.payment.date || "9999");
  sum.rows.sort((a, b) => ((a.unsettled > 0 ? 0 : 1) - (b.unsettled > 0 ? 0 : 1)) || byDate(a, b));
  sum.toSend = Math.round(sum.toSend);
  return sum;
}

// 카카오톡 등에 붙여 넣을 정산 안내문
export function settleText(sum, fmt = n => Math.round(n).toLocaleString("ko-KR")) {
  const open = sum.rows.filter(r => r.unsettled > 0);
  const lines = open.map(r => {
    const label = r.payment.label && r.payment.label !== r.item.name ? ` ${r.payment.label}` : "";
    const done  = r.settled > 0 ? ` (정산 ${fmt(r.settled)}원)` : "";
    return `- ${r.item.name}${label} ${fmt(r.amount)}원${done} → 미정산 ${fmt(r.unsettled)}원`;
  });
  return [
    "[결혼 준비 정산]",
    `미정산: ${fmt(sum.unsettled)}원 (공동 항목을 반반으로 나누면 ${fmt(sum.toSend)}원)`,
    `결제 ${fmt(sum.paid)}원 · 정산 완료 ${fmt(sum.settled)}원`,
    "",
    "미정산 내역",
    ...(lines.length ? lines : ["- 없음"]),
  ].join("\n");
}
