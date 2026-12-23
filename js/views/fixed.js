// ================================================================
// js/views/fixed.js — 고정비 뷰
// ================================================================

import state from "../state.js";
import { fmtMoney, escapeHtml, catBadge } from "../utils.js";
import { getCategoryInfo } from "../constants.js";
import { openFixedEditModal } from "../modals/fixedModal.js";
import { captureLayout, playLayout } from "../motion.js";

export function renderFixedView() {
  const container = document.getElementById("view-fixed");
  const layout = captureLayout(container); // 저장·삭제 직후면 행이 새 자리로 (motion.animateNextRender)

  const rows = state.fixedItems.map(item => renderFixedRow(item)).join("");

  container.innerHTML = `
    ${renderFixedSummary()}
    <div class="section-header">
      <h3>고정비 목록</h3>
      <span class="section-sub">${state.fixedItems.length ? `총 ${state.fixedItems.length}건 · 매달 자동 기록` : "매달 자동으로 기록됩니다"}</span>
    </div>
    <div class="fixed-list">
      ${rows}
      <button class="add-fixed-btn" id="addFixedBtn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <line x1="12" y1="5" x2="12" y2="19"/>
          <line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        고정비 추가
      </button>
    </div>`;

  // 항목 클릭 → 수정 모달
  container.querySelectorAll(".fixed-item[data-id]").forEach(el => {
    el.addEventListener("click", () => openFixedEditModal(el.dataset.id));
  });

  // 추가 버튼
  document.getElementById("addFixedBtn").addEventListener("click", () => openFixedEditModal(null));

  playLayout(container, layout);
}

// 매달 나가고 들어오는 고정 금액 요약 카드 (통계 카드 톤 통일)
function renderFixedSummary() {
  const items = state.fixedItems;
  if (!items.length) return "";
  const expItems = items.filter(i => i.type !== "income");
  const incItems = items.filter(i => i.type === "income");
  const exp = expItems.reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const inc = incItems.reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const applied = items.filter(i => state.transactions.some(t => t.fromFixed && t.fixedId === i.id)).length;
  const total = exp + inc;
  const expPct = total > 0 ? Math.round(exp / total * 100) : 0;
  const incPct = total > 0 ? 100 - expPct : 0;

  return `
    <div class="fixed-summary">
      <div class="stats-card-head">
        <h4>매달 고정 현금 흐름</h4>
        <div class="stats-badges">
          ${applied > 0 ? `<span class="stats-chip down">${state.currentMonth}월 ${applied}건 반영</span>` : ""}
          <span class="stats-chip neutral">총 ${items.length}건</span>
        </div>
      </div>
      ${total > 0 ? `
      <div class="seg-bar" aria-hidden="true">
        <div class="pfill seg-fill" style="width:${expPct}%;background:var(--expense)"></div>
        <div class="pfill seg-fill" style="width:${incPct}%;background:var(--income)"></div>
      </div>` : ""}
      <div class="split-tiles">
        <div class="split-tile">
          <div class="split-tile-top">
            <span class="split-tile-name"><i class="owner-dot" style="background:var(--expense)"></i>고정 지출</span>
            <span class="fixed-tile-cnt">${expItems.length}건</span>
          </div>
          <div class="split-tile-amt ive-exp">${exp > 0 ? `-${fmtMoney(exp)}원` : "0원"}</div>
        </div>
        <div class="split-tile">
          <div class="split-tile-top">
            <span class="split-tile-name"><i class="owner-dot" style="background:var(--income)"></i>고정 수입</span>
            <span class="fixed-tile-cnt">${incItems.length}건</span>
          </div>
          <div class="split-tile-amt ive-inc">${inc > 0 ? `+${fmtMoney(inc)}원` : "0원"}</div>
        </div>
      </div>
    </div>`;
}

function renderFixedRow(item) {
  const cat       = getCategoryInfo(item.category, item.type);
  const amtCls    = item.type === "income" ? "income" : "";
  const sign      = item.type === "income" ? "+" : "-";

  return `
    <div class="fixed-item" data-id="${escapeHtml(item.id)}" data-flip-key="${escapeHtml(item.id)}" role="button" tabindex="0">
      ${catBadge(item.category, cat.color)}
      <div class="fixed-info">
        <div class="fixed-name">${escapeHtml(item.name)} ${renderStatusTag(item)}</div>
        <div class="fixed-meta">${escapeHtml(cat.name)} · ${item.type === "income" ? "수입" : "지출"}${item.startYear ? ` · ${escapeHtml(item.startYear)}년 ${escapeHtml(item.startMonth)}월부터` : ""}</div>
      </div>
      <div class="fixed-amount ${amtCls}">${sign}${fmtMoney(item.amount)}</div>
    </div>`;
}

// 이번 달(현재 보고 있는 달) 기준 적용 상태 표시
function renderStatusTag(item) {
  if (state.skippedFixedIds.has(item.id)) {
    return `<span class="tag skipped">${state.currentMonth}월 건너뜀</span>`;
  }
  if (state.transactions.some(t => t.fromFixed && t.fixedId === item.id)) {
    return `<span class="tag applied">${state.currentMonth}월 반영</span>`;
  }
  const future = item.startYear &&
    item.startYear * 100 + item.startMonth > state.currentYear * 100 + state.currentMonth;
  return future ? `<span class="tag future">적용 전</span>` : "";
}
