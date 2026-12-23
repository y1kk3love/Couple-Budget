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
const CAT_DONUT_R = 46;
const CAT_DONUT_C = 2 * Math.PI * CAT_DONUT_R; // ≈ 289.027

export function renderStatsView() {
  const container = document.getElementById("view-stats");

  const expTxs = state.transactions.filter(t => t.type === "expense");
  const incTxs = state.transactions.filter(t => t.type === "income");

  container.innerHTML = `
    <div class="stats-grid">
      <div class="stats-card full" id="monthly-compare-card">
        <div class="stats-card-head">
          <h4>최근 ${MONTHLY_COMPARE_RANGE}개월 지출 추이</h4>
        </div>
        <div class="monthly-loading" aria-label="불러오는 중"><span class="skeleton tall"></span><span class="skeleton" style="width:60%"></span></div>
      </div>
      ${renderCategoryBars(expTxs)}
      ${renderFixedVsVariable(expTxs)}
      ${renderIncomeVsExpense(incTxs, expTxs)}
      ${renderOwnerSplit(expTxs)}
    </div>`;

  // 카테고리 막대 & 도넛 클릭/호버 연동
  bindCategoryChart(container);

  // 월별 비교는 비동기 fetch 후 채움
  fetchMonthlySummary(MONTHLY_COMPARE_RANGE).then(summary => {
    const card = document.getElementById("monthly-compare-card");
    if (!card) return; // 그 사이 다른 뷰로 전환됐다면 무시
    const { headerBadges, bodyHtml } = renderMonthlyChart(summary);
    card.innerHTML = `
      <div class="stats-card-head">
        <h4>최근 ${MONTHLY_COMPARE_RANGE}개월 지출 추이</h4>
        <div class="stats-badges">${headerBadges}</div>
      </div>
      ${bodyHtml}`;
    bindMonthlyInteractions(card, summary);
  }).catch(err => {
    // 조회가 실패하면 자리표시(스켈레톤)가 영영 남았다 — 실패했다고 알린다
    console.error("월별 합계 조회 실패:", err);
    const card = document.getElementById("monthly-compare-card");
    if (card) card.innerHTML = `
      <div class="stats-card-head"><h4>최근 ${MONTHLY_COMPARE_RANGE}개월 지출 추이</h4></div>
      <p class="stats-empty">불러오지 못했어요. 네트워크를 확인한 뒤 다시 열어 주세요.</p>`;
  });
}

// ── 1. 최근 6개월 카테고리별 지출 추이 ────────────────────────

function renderMonthlyChart(summary) {
  const expenses = summary.map(s => s.expense);
  const nonZero  = expenses.filter(v => v > 0);
  const avgExp   = nonZero.length ? Math.round(nonZero.reduce((a, b) => a + b, 0) / nonZero.length) : 0;
  const max      = Math.max(...expenses, avgExp, 1);

  // 전월 대비 증감률 (마지막 두 달 기준, 직전 달 지출이 있을 때만)
  const cur  = summary.at(-1);
  const prev = summary.length >= 2 ? summary.at(-2) : null;
  let diffBadge = "";
  if (cur && prev && prev.expense > 0) {
    const diffPct = Math.round((cur.expense - prev.expense) / prev.expense * 100);
    const cls = diffPct > 0 ? "up" : diffPct < 0 ? "down" : "flat";
    const arrow = diffPct > 0 ? "▲" : diffPct < 0 ? "▼" : "−";
    diffBadge = `<span class="stats-chip ${cls}">전월 대비 ${arrow} ${Math.abs(diffPct)}%</span>`;
  }
  const avgBadge = avgExp > 0
    ? `<span class="stats-chip neutral"><i class="mc-avg-swatch" aria-hidden="true"></i>월평균 ${fmtMoneyShort(avgExp)}</span>`
    : "";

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
      <div class="mc-col${isCurrent ? " current" : ""}" style="--c:${idx}" data-idx="${idx}" data-year="${s.year}" data-month="${s.month}"
        role="button" tabindex="0" aria-label="${s.year}년 ${s.month}월 지출 ${fmtMoney(s.expense)}원, 눌러서 이동">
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

  // 월평균 기준 점선 (0 초과일 때 막대 위 레이어로 전 구간 표시, 왼쪽 끝에만 작은 '평균' 표식)
  const avgPct = avgExp > 0 ? Math.min(96, Math.max(8, (avgExp / max) * 100)) : 0;
  const avgLayer = avgExp > 0
    ? `<div class="mc-avg-layer" aria-hidden="true"><div class="mc-avg-line" style="bottom:${avgPct}%"><span class="mc-avg-tag">평균</span></div></div>`
    : "";

  const legend = usedCategories.map(c =>
    `<span class="mc-leg-pill"><i class="mc-dot" style="background:${c.color}"></i>${c.name}</span>`
  ).join("");

  return {
    headerBadges: `${avgBadge}${diffBadge}`,
    bodyHtml: `
      <div class="monthly-chart">
        <div class="mc-plot">
          <div class="mc-guides" aria-hidden="true">
            <span class="mc-guide" style="bottom:100%"></span>
            <span class="mc-guide" style="bottom:50%"></span>
            <span class="mc-guide" style="bottom:0%"></span>
          </div>
          <div class="mc-grid" style="grid-template-columns:repeat(${summary.length}, 1fr)">${cols}</div>
          ${avgLayer}
        </div>
        <div class="mc-detail-bar" id="mcDetailBar" aria-live="polite">
          ${renderMonthBrief(summary.find(s => s.year === state.currentYear && s.month === state.currentMonth) ?? cur)}
        </div>
        <div class="mc-legend">${legend}</div>
      </div>`,
  };
}

// 호버/포커스한 달(기본: 보고 있는 달)의 핵심 수치 + 상위 카테고리 Top 3 한 줄 요약
function renderMonthBrief(s) {
  if (!s) return "";
  const net = s.income - s.expense;
  const netCls = net > 0 ? "income" : net < 0 ? "expense" : "neutral";
  const netSign = net > 0 ? "+" : net < 0 ? "-" : "";
  const top3 = Object.entries(s.expenseByCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, amt]) => {
      const cat = getCategoryInfo(id, "expense");
      return `<span class="mc-brief-cat"><i class="mc-dot" style="background:${cat.color}"></i>${escapeHtml(cat.name)} <strong>${fmtMoneyShort(amt)}</strong></span>`;
    }).join("");

  return `
    <div class="mc-brief-left">
      <strong class="mc-brief-ym">${s.year}년 ${s.month}월</strong>
      <span class="mc-brief-net ${netCls}">수지 ${netSign}${fmtMoneyShort(net)}</span>
    </div>
    <div class="mc-brief-cats">${top3 || `<span class="mc-brief-empty">지출 내역 없음</span>`}</div>`;
}

function bindMonthlyInteractions(card, summary) {
  const detail = card.querySelector("#mcDetailBar");
  const grid   = card.querySelector(".mc-grid");
  const cols   = [...card.querySelectorAll(".mc-col[data-year]")];
  const currentCol = cols.find(c => c.classList.contains("current"));
  const showFor = idx => {
    const s = summary[idx];
    if (s && detail) detail.innerHTML = renderMonthBrief(s);
    grid?.classList.add("has-hover");
    cols.forEach((c, i) => c.classList.toggle("hovering", i === idx));
  };
  const reset = () => {
    grid?.classList.remove("has-hover");
    cols.forEach(c => c.classList.remove("hovering"));
    if (currentCol && detail) detail.innerHTML = renderMonthBrief(summary[Number(currentCol.dataset.idx)]);
  };

  cols.forEach(col => {
    const idx = Number(col.dataset.idx);
    col.addEventListener("mouseenter", () => showFor(idx));
    col.addEventListener("focus", () => showFor(idx));
    col.addEventListener("blur", reset);
    col.addEventListener("click", () => {
      setMonth(parseInt(col.dataset.year), parseInt(col.dataset.month));
    });
  });
  grid?.addEventListener("mouseleave", reset);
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

// ── 2. 카테고리별 지출 (미니 도넛 + 순위 막대) ─────────────────

function renderCategoryDonut(sorted, total) {
  if (!sorted.length || total <= 0) return "";

  const gap = sorted.length > 1 ? 2.2 : 0;
  let off = 0;
  const segs = sorted.map(([catId, amt]) => {
    const cat = getCategoryInfo(catId, "expense");
    const rawLen = (amt / total) * CAT_DONUT_C;
    const len = Math.max(1.5, rawLen - gap);
    const pct = Math.round(amt / total * 100);
    const seg = `<circle class="cat-donut-seg" cx="60" cy="60" r="${CAT_DONUT_R}" stroke="${cat.color}"
      stroke-dasharray="${len} ${CAT_DONUT_C}" stroke-dashoffset="${-off}"
      data-cat-id="${escapeHtml(catId)}" data-cat-name="${escapeHtml(cat.name)}"
      data-cat-amt="${escapeHtml(fmtMoneyShort(amt))}" data-cat-pct="${pct}" />`;
    off += rawLen;
    return seg;
  }).join("");

  const top = sorted[0];
  const topCat = getCategoryInfo(top[0], "expense");
  const topPct = Math.round(top[1] / total * 100);

  return `
    <div class="cat-overview">
      <div class="cat-donut" data-total="${escapeHtml(fmtMoneyShort(total))}">
        <svg width="124" height="124" viewBox="0 0 120 120" aria-hidden="true">
          <g transform="rotate(-90 60 60)" fill="none" stroke-width="15">
            <circle cx="60" cy="60" r="${CAT_DONUT_R}" stroke="var(--surface2)"/>
            ${segs}
          </g>
        </svg>
        <div class="cat-donut-center">
          <span class="cat-donut-lbl" id="catDonutLbl">총 지출</span>
          <span class="cat-donut-val" id="catDonutVal">${fmtMoneyShort(total)}</span>
        </div>
      </div>
      <div class="cat-overview-meta">
        <div class="cat-ov-row">
          <span class="cat-ov-k">가장 큰 지출</span>
          <strong class="cat-ov-v"><i class="mc-dot" style="background:${topCat.color}"></i>${escapeHtml(topCat.name)} ${topPct}%</strong>
        </div>
        <div class="cat-ov-row">
          <span class="cat-ov-k">지출 항목</span>
          <strong class="cat-ov-v">${sorted.length}개 카테고리</strong>
        </div>
        <p class="cat-ov-hint">항목을 누르면 상세 내역이 열려요</p>
      </div>
    </div>`;
}

function renderCategoryBars(expTxs) {
  const catMap = expTxs.reduce((acc, t) => {
    acc[t.category] = (acc[t.category] ?? 0) + t.amount;
    return acc;
  }, {});

  const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
  const max    = sorted[0]?.[1] ?? 1;
  const total  = sorted.reduce((s, [, amt]) => s + amt, 0);

  const bars = sorted.map(([catId, amt], idx) => {
    const cat = getCategoryInfo(catId, "expense");
    const pctOfMax = Math.round(amt / max * 100);
    const sharePct = total ? Math.round(amt / total * 100) : 0;
    return `
      <div class="cat-bar-item clickable" data-cat-id="${escapeHtml(catId)}" data-cat-name="${escapeHtml(cat.name)}"
        data-cat-amt="${escapeHtml(fmtMoneyShort(amt))}" data-cat-pct="${sharePct}" role="button" tabindex="0"
        aria-label="${escapeHtml(cat.name)} ${fmtMoney(amt)}원 (${sharePct}%), 세부 내역 보기">
        <div class="cat-bar-row">
          <span class="cat-bar-label">
            <span class="cat-rank${idx < 3 ? " top" : ""}">${idx + 1}</span>
            <i class="mc-dot" style="background:${cat.color}"></i>${escapeHtml(cat.name)}
          </span>
          <span class="cat-bar-val">${fmtMoney(amt)}원 <span class="cat-bar-pct">${sharePct}%</span><span class="cat-bar-go" aria-hidden="true">›</span></span>
        </div>
        <div class="pbar stats-pbar">
          <div class="pfill" style="width:${pctOfMax}%;background:${cat.color}"></div>
        </div>
      </div>`;
  }).join("") || `<p class="stats-empty">지출 내역이 없어요</p>`;

  return `
    <div class="stats-card full cats">
      <div class="stats-card-head">
        <h4>카테고리별 지출</h4>
        ${total > 0 ? `<span class="stats-chip neutral">${fmtMoney(total)}원</span>` : ""}
      </div>
      ${renderCategoryDonut(sorted, total)}
      <div class="cat-bars-list">${bars}</div>
    </div>`;
}

function bindCategoryChart(container) {
  const card  = container.querySelector(".stats-card.cats");
  if (!card) return;
  const items = [...card.querySelectorAll(".cat-bar-item[data-cat-id]")];
  const segs  = [...card.querySelectorAll(".cat-donut-seg[data-cat-id]")];
  const donut = card.querySelector(".cat-donut");
  const lbl   = card.querySelector("#catDonutLbl");
  const val   = card.querySelector("#catDonutVal");

  const highlight = catId => {
    const active = items.find(i => i.dataset.catId === catId);
    card.classList.toggle("cat-focus", !!catId);
    items.forEach(i => i.classList.toggle("is-hot", i.dataset.catId === catId));
    segs.forEach(s => s.classList.toggle("is-hot", s.dataset.catId === catId));
    if (lbl && val && donut) {
      if (active) {
        lbl.textContent = `${active.dataset.catName} ${active.dataset.catPct}%`;
        val.textContent = active.dataset.catAmt;
      } else {
        lbl.textContent = "총 지출";
        val.textContent = donut.dataset.total;
      }
    }
  };

  items.forEach(el => {
    el.addEventListener("click", () => openCategoryDetail(el.dataset.catId));
    el.addEventListener("mouseenter", () => highlight(el.dataset.catId));
    el.addEventListener("focus", () => highlight(el.dataset.catId));
    el.addEventListener("blur", () => highlight(null));
  });
  card.querySelector(".cat-bars-list")?.addEventListener("mouseleave", () => highlight(null));
  segs.forEach(seg => {
    seg.addEventListener("click", () => openCategoryDetail(seg.dataset.catId));
    seg.addEventListener("mouseenter", () => highlight(seg.dataset.catId));
  });
  donut?.addEventListener("mouseleave", () => highlight(null));
}

// ── 3. 고정비 vs 변동비 (통합 분할 비율 바) ────────────────────

function renderFixedVsVariable(expTxs) {
  const fixedAmt = expTxs.filter(t => t.kind === "fixed").reduce((s, t) => s + t.amount, 0);
  const varAmt   = expTxs.filter(t => t.kind !== "fixed").reduce((s, t) => s + t.amount, 0);
  const total    = fixedAmt + varAmt;
  // 지출이 없는 달은 둘 다 0% — 예전에는 나머지 계산(100 - 0) 때문에 "변동비 0원 (100%)"에 막대가 꽉 찼다
  const fixedPct = total ? Math.round(fixedAmt / total * 100) : 0;
  const varPct   = total ? 100 - fixedPct : 0;

  return `
    <div class="stats-card">
      <div class="stats-card-head">
        <h4>고정비 vs 변동비</h4>
      </div>
      <div class="seg-bar" aria-hidden="true">
        <div class="pfill seg-fill" style="width:${fixedPct}%;background:var(--fixed-text)"></div>
        <div class="pfill seg-fill" style="width:${varPct}%;background:var(--warn)"></div>
      </div>
      <div class="split-tiles">
        <div class="split-tile">
          <div class="split-tile-top">
            <span class="split-tile-name"><i class="owner-dot" style="background:var(--fixed-text)"></i>고정비</span>
            <strong class="split-tile-pct">${fixedPct}%</strong>
          </div>
          <div class="split-tile-amt">${fmtMoney(fixedAmt)}원</div>
        </div>
        <div class="split-tile">
          <div class="split-tile-top">
            <span class="split-tile-name"><i class="owner-dot" style="background:var(--warn)"></i>변동비</span>
            <strong class="split-tile-pct">${varPct}%</strong>
          </div>
          <div class="split-tile-amt">${fmtMoney(varAmt)}원</div>
        </div>
      </div>
    </div>`;
}

// ── 4. 입력한 사람별 지출 (통합 분할 비율 바) ──────────────────
// owner 필드가 있는 거래가 하나라도 있을 때만 표시.
// owner가 없는 거래(과거 데이터·고정비 자동생성)는 '함께'로 묶는다.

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
  const total = Object.values(totals).reduce((s, v) => s + v, 0);
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);

  const segFills = entries.map(([email, amt]) => {
    const pct = total ? Math.round(amt / total * 100) : 0;
    return `<div class="pfill seg-fill" style="width:${pct}%;background:${ownerColor(email)}"></div>`;
  }).join("");

  const rows = entries.map(([email, amt]) => {
    const label = email ? ownerName(email) : "함께";
    const pct   = total ? Math.round(amt / total * 100) : 0;
    const color = ownerColor(email);
    return `
      <div class="owner-row">
        <span class="cat-bar-label"><i class="owner-dot" style="background:${color}"></i>${escapeHtml(label)}</span>
        <span class="cat-bar-val">${fmtMoney(amt)}원 <span class="cat-bar-pct">${pct}%</span></span>
      </div>`;
  }).join("");

  return `
    <div class="stats-card">
      <div class="stats-card-head">
        <h4>입력한 사람별 지출</h4>
      </div>
      <div class="seg-bar" aria-hidden="true">${segFills}</div>
      <div class="owner-rows">${rows}</div>
    </div>`;
}

// ── 5. 수입 vs 지출 (순수지·저축률 배지 + 두툼한 비교 막대) ────

function renderIncomeVsExpense(incTxs, expTxs) {
  const totalInc = incTxs.reduce((s, t) => s + t.amount, 0);
  const totalExp = expTxs.reduce((s, t) => s + t.amount, 0);
  const top      = Math.max(totalInc, totalExp);
  const incPct   = top ? Math.round(totalInc / top * 100) : 0;
  const expPct   = top ? Math.round(totalExp / top * 100) : 0;

  const net = totalInc - totalExp;
  let badge = "";
  if (totalInc > 0 || totalExp > 0) {
    if (totalInc > 0 && net >= 0) {
      const saveRate = Math.round(net / totalInc * 100);
      badge = `<span class="stats-chip down">저축률 ${saveRate}%</span>`;
    } else if (net < 0) {
      badge = `<span class="stats-chip up">${fmtMoneyShort(net)} 초과</span>`;
    }
  }

  return `
    <div class="stats-card">
      <div class="stats-card-head">
        <h4>수입 vs 지출</h4>
        ${badge}
      </div>
      <div class="ive-bars">
        <div class="ive-row">
          <div class="cat-bar-row">
            <span class="cat-bar-label"><i class="owner-dot" style="background:var(--income)"></i>수입</span>
            <span class="cat-bar-val ive-inc">${fmtMoney(totalInc)}원</span>
          </div>
          <div class="pbar stats-pbar thick">
            <div class="pfill" style="width:${incPct}%;background:var(--income)"></div>
          </div>
        </div>
        <div class="ive-row">
          <div class="cat-bar-row">
            <span class="cat-bar-label"><i class="owner-dot" style="background:var(--expense)"></i>지출</span>
            <span class="cat-bar-val ive-exp">${fmtMoney(totalExp)}원</span>
          </div>
          <div class="pbar stats-pbar thick">
            <div class="pfill" style="width:${expPct}%;background:var(--expense)"></div>
          </div>
        </div>
      </div>
    </div>`;
}
