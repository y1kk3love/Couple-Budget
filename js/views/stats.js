// ================================================================
// js/views/stats.js — 통계 뷰
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay } from "../motion.js";
import { fmtMoney, fmtMoneyShort, escapeHtml, ownerName } from "../utils.js";
import { getCategoryInfo, CATEGORIES, OWNER_COLORS } from "../constants.js";
import { fetchMonthlySummary } from "../db.js";
import { setMonth } from "../app.js";
import { openEditModal } from "../modals/txModal.js";
import { ALLOWED_EMAILS } from "../../firebase.js";

const MONTHLY_COMPARE_RANGE = 6;

export function renderStatsView() {
  const container = document.getElementById("view-stats");

  const expTxs = state.transactions.filter(t => t.type === "expense");
  const incTxs = state.transactions.filter(t => t.type === "income");

  container.innerHTML = `
    <div class="stats-grid">
      <div class="stats-card full" id="monthly-compare-card">
        <h4>최근 ${MONTHLY_COMPARE_RANGE}개월 카테고리별 지출</h4>
        <div class="monthly-loading" aria-label="불러오는 중"><span class="skeleton tall"></span><span class="skeleton" style="width:60%"></span></div>
      </div>
      ${renderCategoryBars(expTxs)}
      ${renderFixedVsVariable(expTxs)}
      ${renderIncomeVsExpense(incTxs, expTxs)}
      ${renderOwnerSplit(expTxs)}
    </div>`;

  // 카테고리 막대 클릭 → 세부 내역 모달
  container.querySelectorAll(".cat-bar-item[data-cat-id]").forEach(el => {
    el.addEventListener("click", () => openCategoryDetail(el.dataset.catId));
  });

  // 월별 비교는 비동기 fetch 후 채움
  fetchMonthlySummary(MONTHLY_COMPARE_RANGE).then(summary => {
    const card = document.getElementById("monthly-compare-card");
    if (!card) return; // 그 사이 다른 뷰로 전환됐다면 무시
    card.innerHTML = `
      <h4>최근 ${MONTHLY_COMPARE_RANGE}개월 카테고리별 지출</h4>
      ${renderMonthlyChart(summary)}`;
    bindMonthlyClicks(card);
  }).catch(err => {
    // 조회가 실패하면 자리표시(스켈레톤)가 영영 남았다 — 실패했다고 알린다
    console.error("월별 합계 조회 실패:", err);
    const card = document.getElementById("monthly-compare-card");
    if (card) card.innerHTML = `
      <h4>최근 ${MONTHLY_COMPARE_RANGE}개월 카테고리별 지출</h4>
      <p class="stats-empty">불러오지 못했어요. 네트워크를 확인한 뒤 다시 열어 주세요.</p>`;
  });
}

function renderMonthlyChart(summary) {
  const max = Math.max(...summary.map(s => s.expense), 1);
  // 6개월 동안 한 번이라도 등장한 카테고리만 범례에 노출
  const usedCategoryIds = new Set();
  summary.forEach(s => Object.keys(s.expenseByCategory).forEach(id => usedCategoryIds.add(id)));
  const usedCategories = CATEGORIES.expense.filter(c => usedCategoryIds.has(c.id));

  const cols = summary.map((s, idx) => {
    const totalH = (s.expense / max) * 100;
    // 카테고리 정의 순서대로 쌓아 색상 패턴이 6개월 내내 일관됨
    const segments = CATEGORIES.expense
      .filter(c => s.expenseByCategory[c.id])
      .map(c => {
        const amt  = s.expenseByCategory[c.id];
        const segH = (amt / s.expense) * 100;
        return `<div class="mc-segment" style="height:${segH}%;background:${c.color}" title="${c.name} ${fmtMoney(amt)}원"></div>`;
      }).join("");

    const isCurrent = s.year === state.currentYear && s.month === state.currentMonth;
    return `
      <div class="mc-col${isCurrent ? " current" : ""}" style="--c:${idx}" data-year="${s.year}" data-month="${s.month}"
        role="button" tabindex="0" aria-label="${s.year}년 ${s.month}월로 이동">
        <div class="mc-stack-wrap">
          <div class="mc-stack" style="height:${totalH}%">${segments}</div>
        </div>
        <div class="mc-label">${s.month}월</div>
        <div class="mc-amounts">
          ${s.income > 0 ? `<span class="mc-inc">+${fmtMoneyShort(s.income)}</span>` : ""}
          <span class="mc-exp">-${fmtMoneyShort(s.expense)}</span>
        </div>
      </div>`;
  }).join("");

  const legend = usedCategories.map(c =>
    `<span><i class="mc-dot" style="background:${c.color}"></i>${c.name}</span>`
  ).join("");

  return `
    <div class="monthly-chart">
      <div class="mc-grid" style="grid-template-columns:repeat(${summary.length}, 1fr)">${cols}</div>
      <div class="mc-legend">${legend}</div>
    </div>`;
}

function bindMonthlyClicks(card) {
  card.querySelectorAll(".mc-col[data-year]").forEach(col => {
    col.addEventListener("click", () => {
      const y = parseInt(col.dataset.year);
      const m = parseInt(col.dataset.month);
      setMonth(y, m);
    });
  });
}

// ── 카테고리 상세 모달 ────────────────────────────────────────

function openCategoryDetail(catId) {
  const cat = getCategoryInfo(catId, "expense");
  const txs = state.transactions
    .filter(t => t.type === "expense" && t.category === catId)
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = txs.reduce((s, t) => s + t.amount, 0);

  document.getElementById("categoryDetailTitle").innerHTML = `
    <span class="cd-cat-dot" style="background:${cat.color}"></span>
    <span>${escapeHtml(cat.name)}</span>
    <span class="cd-total">-${fmtMoney(total)}원</span>`;

  const body = document.getElementById("categoryDetailBody");
  if (!txs.length) {
    body.innerHTML = `<p class="cd-empty">내역이 없어요</p>`;
  } else {
    body.innerHTML = txs.map(t => {
      const memo = t.memo && t.memo !== t.name ? `<span class="cd-memo">${escapeHtml(t.memo)}</span>` : "";
      const kind = t.kind === "fixed" ? `<span class="tag fixed">고정</span>` : "";
      return `
        <div class="cd-row" data-tx-id="${escapeHtml(t.id)}" role="button" tabindex="0">
          <span class="cd-date">${escapeHtml(t.date.slice(5).replace("-", "/"))}</span>
          <span class="cd-name">${escapeHtml(t.name)}${kind}${memo}</span>
          <span class="cd-amt">-${fmtMoney(t.amount)}원</span>
        </div>`;
    }).join("");
    body.querySelectorAll(".cd-row[data-tx-id]").forEach(el => {
      el.addEventListener("click", () => {
        closeCategoryDetail();
        openEditModal(el.dataset.txId);
      });
    });
  }

  openOverlay(document.getElementById("categoryDetailModal"));
}

function closeCategoryDetail() {
  closeOverlay(document.getElementById("categoryDetailModal"));
}

export function setupCategoryDetailModal() {
  document.getElementById("categoryDetailClose").addEventListener("click", closeCategoryDetail);
  document.getElementById("categoryDetailModal").addEventListener("click", e => {
    if (e.target.id === "categoryDetailModal") closeCategoryDetail();
  });
}

function renderCategoryBars(expTxs) {
  const catMap = expTxs.reduce((acc, t) => {
    acc[t.category] = (acc[t.category] ?? 0) + t.amount;
    return acc;
  }, {});

  const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
  const max    = sorted[0]?.[1] ?? 1;
  const total  = sorted.reduce((s, [, amt]) => s + amt, 0) || 1;

  const bars = sorted.map(([catId, amt]) => {
    const cat = getCategoryInfo(catId, "expense");
    const pct = Math.round(amt / max * 100);
    return `
      <div class="cat-bar-item clickable" data-cat-id="${escapeHtml(catId)}" role="button" tabindex="0"
        aria-label="${escapeHtml(cat.name)} 세부 내역 보기">
        <div class="cat-bar-row">
          <span class="cat-bar-label">${escapeHtml(cat.name)}</span>
          <span class="cat-bar-val">${fmtMoney(amt)}원 <span class="cat-bar-pct">${Math.round(amt / total * 100)}%</span><span class="cat-bar-go" aria-hidden="true">›</span></span>
        </div>
        <div class="pbar">
          <div class="pfill" style="width:${pct}%;background:${cat.color}"></div>
        </div>
      </div>`;
  }).join("") || `<p class="stats-empty">지출 내역이 없어요</p>`;

  return `
    <div class="stats-card full cats">
      <h4>카테고리별 지출</h4>
      ${bars}
    </div>`;
}

function renderFixedVsVariable(expTxs) {
  const fixedAmt = expTxs.filter(t => t.kind === "fixed").reduce((s, t) => s + t.amount, 0);
  const varAmt   = expTxs.filter(t => t.kind !== "fixed").reduce((s, t) => s + t.amount, 0);
  const total    = fixedAmt + varAmt;
  // 지출이 없는 달은 둘 다 0% — 예전에는 나머지 계산(100 - 0) 때문에 "변동비 0원 (100%)"에 막대가 꽉 찼다
  const fixedPct = total ? Math.round(fixedAmt / total * 100) : 0;
  const varPct   = total ? 100 - fixedPct : 0;

  return `
    <div class="stats-card">
      <h4>고정비 vs 변동비</h4>
      <div style="margin-bottom:10px">
        <div class="cat-bar-row" style="margin-bottom:5px">
          <span class="cat-bar-label">고정비</span>
          <span class="cat-bar-val">${fmtMoney(fixedAmt)}원 (${fixedPct}%)</span>
        </div>
        <div class="pbar">
          <div class="pfill" style="width:${fixedPct}%;background:var(--fixed-text)"></div>
        </div>
      </div>
      <div>
        <div class="cat-bar-row" style="margin-bottom:5px">
          <span class="cat-bar-label">변동비</span>
          <span class="cat-bar-val">${fmtMoney(varAmt)}원 (${varPct}%)</span>
        </div>
        <div class="pbar">
          <div class="pfill" style="width:${varPct}%;background:var(--var-text)"></div>
        </div>
      </div>
    </div>`;
}

// ── 사람별 지출 ───────────────────────────────────────────────
// owner 필드가 있는 거래가 하나라도 있을 때만 표시.
// owner가 없는 거래(과거 데이터·고정비 자동생성)는 '함께'로 묶는다.

// 사람마다 고정된 색 — 예전에는 금액 순위로 색을 매겨, 달마다 같은 사람의 색이 바뀌었다.
// 허용 계정 순서대로 OWNER_COLORS[0], [1], 작성자 없음('함께')은 회색 [2]
function ownerColor(email) {
  if (!email) return OWNER_COLORS[2];
  const i = ALLOWED_EMAILS.indexOf(email);
  return OWNER_COLORS[i === 0 || i === 1 ? i : 3];
}

function renderOwnerSplit(expTxs) {
  if (!expTxs.some(t => t.owner)) return "";

  const totals = {};
  expTxs.forEach(t => {
    const key = t.owner ?? "";
    totals[key] = (totals[key] ?? 0) + t.amount;
  });
  const total = Object.values(totals).reduce((s, v) => s + v, 0) || 1;

  const bars = Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([email, amt]) => {
    const label = email ? ownerName(email) : "함께";
    const pct   = Math.round(amt / total * 100);
    const color = ownerColor(email);
    return `
      <div class="cat-bar-item">
        <div class="cat-bar-row">
          <span class="cat-bar-label"><i class="owner-dot" style="background:${color}"></i>${escapeHtml(label)}</span>
          <span class="cat-bar-val">${fmtMoney(amt)}원 (${pct}%)</span>
        </div>
        <div class="pbar">
          <div class="pfill" style="width:${pct}%;background:${color}"></div>
        </div>
      </div>`;
  }).join("");

  return `
    <div class="stats-card">
      <h4>입력한 사람별 지출</h4>
      ${bars}
    </div>`;
}

function renderIncomeVsExpense(incTxs, expTxs) {
  const totalInc = incTxs.reduce((s, t) => s + t.amount, 0);
  const totalExp = expTxs.reduce((s, t) => s + t.amount, 0);
  // 막대는 둘 중 큰 쪽을 100%로 — 예전에는 수입 막대가 항상 꽉 차서, 수입이 0원인 달에도 가득했다
  const top      = Math.max(totalInc, totalExp);
  const incPct   = top ? Math.round(totalInc / top * 100) : 0;
  const expPct   = top ? Math.round(totalExp / top * 100) : 0;

  return `
    <div class="stats-card">
      <h4>수입 vs 지출</h4>
      <div style="display:flex;flex-direction:column;gap:10px">
        <div>
          <div class="cat-bar-row" style="margin-bottom:5px">
            <span class="cat-bar-label">수입</span>
            <span class="cat-bar-val" style="color:var(--income)">${fmtMoney(totalInc)}원</span>
          </div>
          <div class="pbar">
            <div class="pfill" style="width:${incPct}%;background:var(--income)"></div>
          </div>
        </div>
        <div>
          <div class="cat-bar-row" style="margin-bottom:5px">
            <span class="cat-bar-label">지출</span>
            <span class="cat-bar-val" style="color:var(--expense)">${fmtMoney(totalExp)}원</span>
          </div>
          <div class="pbar">
            <div class="pfill" style="width:${expPct}%;background:var(--expense)"></div>
          </div>
        </div>
      </div>
    </div>`;
}
