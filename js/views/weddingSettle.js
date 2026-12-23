// ================================================================
// js/views/weddingSettle.js — 결혼 정산 세그먼트
// 예산 항목 안에 흩어진 결제를 한곳에 모아, 지금 얼마를 정산해야 하는지 보여 준다.
// 따로 저장하는 값은 없다 — 항목의 payments에서 그때그때 계산한다 (weddingCalc.settleSummary).
// wedding.js(셸)가 세그먼트 컨테이너를 넘겨 호출한다.
// ================================================================

import state from "../state.js";
import { escapeHtml, fmtMoney, emptyStateHTML, showToast, icon, ownerName } from "../utils.js";
import { settleSummary, settleText, splitStatus } from "../weddingDb.js";
import { openWeddingItemModal } from "../modals/weddingModal.js";

const md = date => (date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8))}` : "날짜 없음");

export function renderSettleSegment(container) {
  const sum = settleSummary(state.wedding.items);

  if (!sum.rows.length && !sum.excluded.length) {
    container.innerHTML = emptyStateHTML("아직 결제 내역이 없어요 — 예산 항목에 결제를 적으면 여기에 모여요", "wallet");
    return;
  }

  const line = (label, value, strong = false) => `
    <div class="wd-settle-row${strong ? " strong" : ""}"><span>${label}</span><span class="wd-settle-val">${fmtMoney(value)}원</span></div>`;

  const payRow = r => {
    const label = r.payment.label && r.payment.label !== r.item.name ? ` · ${escapeHtml(r.payment.label)}` : "";
    const done  = r.unsettled <= 0;
    const status = done
      ? `<span class="wd-settled">정산 완료</span>`
      : `${r.settled > 0 ? `<span class="wd-settled">정산 ${fmtMoney(r.settled)}원</span> · ` : ""}<span class="wd-unsettled">미정산 ${fmtMoney(r.unsettled)}원</span>`;
    // 각자 몫을 나눠 적은 결제 — 누가 다 냈고 누가 남았는지
    const who = !done && r.split
      ? `<div class="wd-settle-line">${r.split.filter(s => s.share > 0).map(s =>
          `<span class="${s.paid >= s.share ? "wd-settled" : "wd-unsettled"}">${escapeHtml(ownerName(s.who))} ${splitStatus(s, fmtMoney)}</span>`).join(" · ")}</div>`
      : "";
    return `
      <div class="wd-settle-pay${done ? " done" : ""}" data-wd-settle-item="${escapeHtml(r.item.id)}" role="button" tabindex="0">
        <div class="fixed-info">
          <div class="fixed-name">${escapeHtml(r.item.name)}${label}</div>
          <div class="wd-settle-line">${escapeHtml(md(r.payment.date))} · ${status}</div>${who}
        </div>
        <div class="fixed-amount quote">${fmtMoney(r.amount)}원</div>
      </div>`;
  };

  // 사람별 남은 몫 (각자 나눠 적은 결제) — 나눠 적지 않은 미정산에만 "반반이면" 참고값을 붙인다
  const people = sum.people.filter(p => p.share > 0);
  const halfHint = sum.unsplit > 0 && sum.toSend > 0
    ? ` ${people.length ? "나눠 적지 않은 결제는 " : ""}공동 항목을 반반으로 나누면 보낼 돈은 <strong>${fmtMoney(sum.toSend)}원</strong>이에요.`
    : "";

  const open = sum.rows.filter(r => r.unsettled > 0);
  const done = sum.rows.filter(r => r.unsettled <= 0);
  const group = (title, rows, right = "") => rows.length ? `
    <div class="list-group">
      <div class="list-date-header"><span>${title}</span><span class="date-total">${right}</span></div>
      ${rows.join("")}
    </div>` : "";

  const excludedRows = sum.excluded.map(it => `
    <div class="wd-settle-pay" data-wd-settle-item="${escapeHtml(it.id)}" role="button" tabindex="0">
      <div class="fixed-info">
        <div class="fixed-name">${escapeHtml(it.name)}</div>
        ${it.memo ? `<div class="fixed-meta">${escapeHtml(it.memo)}</div>` : ""}
      </div>
      <div class="fixed-amount quote">${fmtMoney(it.planned ?? 0)}원</div>
    </div>`);

  const settlePct = sum.paid > 0 ? Math.min(100, Math.round(sum.settled / sum.paid * 100)) : 0;

  container.innerHTML = `
    <div class="wd-settle-card">
      <div class="wd-settle-head">
        <div class="stats-card-head" style="margin-bottom:4px">
          <span class="wd-settle-label">아직 정산 안 된 금액</span>
          ${sum.paid > 0 ? `<span class="stats-chip ${sum.unsettled <= 0 ? "down" : "pink"}">정산률 ${settlePct}%</span>` : ""}
        </div>
        <strong class="wd-settle-big">${fmtMoney(sum.unsettled)}원</strong>
      </div>
      ${sum.paid > 0 ? `<div class="pbar stats-pbar" style="margin:8px 0 10px"><div class="pfill" style="width:${settlePct}%;background:var(--income)"></div></div>` : ""}
      <p class="field-hint">결제한 금액에서 정산된 금액을 뺀 값이에요.${halfHint}</p>
      ${people.length ? `<div class="split-tiles wd-settle-tiles">${people.map(p => `
      <div class="split-tile wd-settle-person">
        <div class="split-tile-top"><span class="split-tile-name">${escapeHtml(ownerName(p.who))} 남은 몫</span></div>
        <div class="split-tile-amt ${p.left > 0 ? "wd-unsettled" : "wd-settled"}">${p.left > 0 ? `${fmtMoney(p.left)}원` : "다 냄"}</div>
      </div>`).join("")}</div>` : ""}
      ${people.length && sum.unsplit > 0 ? `
      <div class="wd-settle-row wd-settle-person"><span>나눠 적지 않은 미정산</span><span class="wd-settle-val">${fmtMoney(sum.unsplit)}원</span></div>` : ""}
      ${line("총예산", sum.planned)}
      ${line("결제한 금액", sum.paid)}
      ${line("아직 결제 전", sum.unpaid)}
      ${line("정산 완료", sum.settled, true)}
      <button type="button" class="filter-reset-btn wd-settle-copy" id="wdSettleCopy">${icon("copy", 14)}정산 내용 복사</button>
    </div>
    ${group(`미정산 결제 ${open.length}건`, open.map(payRow), `${fmtMoney(sum.unsettled)}원`)}
    ${group(`정산 끝난 결제 ${done.length}건`, done.map(payRow), `${fmtMoney(done.reduce((s, r) => s + r.amount, 0))}원`)}
    ${group("따로 계산하는 항목 (정산 제외)", excludedRows, `${fmtMoney(sum.excludedPlanned)}원`)}`;

  // 결제 줄을 누르면 그 예산 항목이 열린다 (정산 금액은 거기서 고친다)
  container.querySelectorAll("[data-wd-settle-item]").forEach(el =>
    el.addEventListener("click", () => {
      const it = state.wedding.items.find(i => i.id === el.dataset.wdSettleItem);
      if (it) openWeddingItemModal(it);
    })
  );

  container.querySelector("#wdSettleCopy").addEventListener("click", async () => {
    const text = settleText(settleSummary(state.wedding.items), fmtMoney, ownerName);
    try {
      await navigator.clipboard.writeText(text);
      showToast("정산 내용을 복사했어요. 메신저에 붙여 넣으세요");
    } catch {
      showToast("복사하지 못했어요. 브라우저에서 복사 권한을 확인해 주세요");
    }
  });
}
