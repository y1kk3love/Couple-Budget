// ================================================================
// js/views/wedding.js — 결혼 준비 뷰 (셸: D-day 헤더 + 세그먼트 전환 + 예산)
// 기존 가계부와 완전 분리된 장부 — 월 이동과 무관, 탭 최초 진입 시 1회 로드.
// ================================================================

import state from "../state.js";
import { fmtMoney, fmtMoneyShort, escapeHtml, ownerName, emptyStateHTML, showToast, hasUnsavedInput, icon, todayStr, catBadge } from "../utils.js";
import { getWeddingCategory, WEDDING_CATEGORIES, WEDDING_STATUSES } from "../constants.js";
import {
  fetchWeddingConfig, fetchWeddingItems, fetchWeddingTasks, fetchWeddingVendors,
  fetchWeddingEvents, itemSpent, itemSettled, weddingTotals, itemStatus, splitTotals, splitStatus,
  saveWeddingItemOrders
} from "../weddingDb.js";
import {
  openWeddingSettingsModal, openWeddingItemModal, openWeddingEventModal,
  openWeddingTaskModal, openWeddingVendorModal
} from "../modals/weddingModal.js";
import { refreshAddButton } from "../app.js";
import { rollNumber, animateWidth, captureLayout, playLayout, setupDragReorder, animateNextRender } from "../motion.js";
import { renderChecklistSegment } from "./weddingChecklist.js";
import { renderVendorsSegment } from "./weddingVendors.js";
import { renderEventsSegment } from "./weddingEvents.js";
import { renderMemoSegment } from "./weddingMemo.js";
import { renderSettleSegment } from "./weddingSettle.js";
import { renderFilesSegment } from "./weddingFiles.js";
import { openWeddingFileModal } from "../modals/weddingFileModal.js";
import { fetchWeddingFiles } from "../weddingDb.js";

// 현재 세그먼트 — 재렌더·뷰 전환에도 유지 (모듈 레벨 UI 상태 패턴)
let segment = "budget"; // "budget" | "settle" | "events" | "checklist" | "vendors" | "files" | "memo"
// 예산 세그먼트 보기 방식 — null이면 항목 수로 정한다 (많으면 분류별). 직접 고르면 그 값을 따른다
let budgetMode   = null; // null | "order" | "category"
let statusFilter = "";   // "" = 전체, 아니면 진행 상태 이름
const MANY_ITEMS = 12;
// 분류별 보기에서 펼친 분류 ID — null이면 항목 수로 정한다 (많으면 모두 접음, 적으면 모두 펼침).
// 항목 40개를 모두 펼치면 휴대폰에서 화면 6.5개 길이라 원하는 분류를 찾기 어려웠다.
let openCats = null; // null | Set
const isCatOpen = id => (openCats ? openCats.has(id) : state.wedding.items.length <= MANY_ITEMS);
let loaded  = false;    // 최초 로드 완료 여부 — 전에는 이것만 있어 페이지를 새로 열기 전까지 다시 읽지 않았다
let stale   = false;    // 탭에 다시 들어왔음 — 캐시로 먼저 그리고 뒤에서 새로 읽는다

// 결혼 탭으로 전환할 때 app.js가 호출. 상대가 그 사이 바꾼 내용을 반영하기 위함 —
// 오래된 사본을 그대로 두면 결제 내역처럼 통째로 저장하는 필드가 상대의 수정을 지운다.
export function markWeddingStale() { stale = true; }

// 로그아웃 시 app.js(resetSessionUI)가 호출 — 다음 로그인 때 이전 세션 상태가 남지 않도록 초기화
export function resetWeddingViewState() {
  segment = "budget";
  budgetMode = null;
  statusFilter = "";
  openCats = null;
  loaded = false;
  stale = false;
}

const SEGMENTS = [
  { id: "budget",    label: "예산" },
  { id: "settle",    label: "정산" },
  { id: "events",    label: "일정" },
  { id: "checklist", label: "체크리스트", short: "할 일" }, // short: 좁은 화면에서 쓰는 이름 (일곱 칸이 한 줄에 들어가게)
  { id: "vendors",   label: "업체" },
  { id: "files",     label: "서류" },
  { id: "memo",      label: "메모" },
];
const ENABLED = new Set(["budget", "settle", "events", "checklist", "vendors", "files", "memo"]);

// 항목을 저장한 뒤 그 항목이 든 분류를 펼친다 — 접힌 채면 방금 저장한 항목이 어디로 갔는지 보이지 않는다
export function openWeddingCategory(id) {
  if (isCatOpen(id)) return;
  openCats = new Set(openCats ?? []).add(id);
}

// 외부(메인 화면 배너)에서 특정 세그먼트를 열도록 지정할 때 사용
export function setWeddingSegment(seg) {
  if (ENABLED.has(seg)) segment = seg;
}

// 결혼 탭에서 헤더 "내역 추가"·하단 + 버튼이 할 일 — 지금 세그먼트에 맞는 추가.
// 예전에는 결혼 탭에서도 가계부 거래 입력창이 열렸다. app.js가 라벨과 클릭 동작에 쓴다.
export function weddingAddAction() {
  switch (segment) {
    case "budget":
    case "settle":    return { label: "예산 항목 추가", run: () => openWeddingItemModal(null) }; // 결제는 예산 항목 안에 적는다
    case "events":    return { label: "일정 추가",      run: () => openWeddingEventModal(null) };
    case "checklist": return { label: "할 일 추가",     run: () => openWeddingTaskModal(null) };
    case "vendors":   return { label: "업체 추가",      run: () => openWeddingVendorModal(null) };
    case "files":     return { label: "서류 올리기",    run: () => openWeddingFileModal(null) };
    case "memo":      return { label: "메모 쓰기",      run: () => {
      const t = document.getElementById("wdMemoText");
      t?.scrollIntoView({ block: "center" });
      t?.focus();
    } };
    default:          return null;
  }
}

// ── D-day 계산 (자정 기준 날짜 차이) ──────────────────────────

export function dDayInfo(dateStr, today = new Date()) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((target - t0) / 86400000);
  const label = diff > 0 ? `D-${diff}` : diff === 0 ? "D-day" : `D+${-diff}`;
  const dow = "일월화수목금토"[target.getDay()];
  return { label, pretty: `${y}년 ${m}월 ${d}일 (${dow})` };
}

// ── 렌더 ──────────────────────────────────────────────────────

export function renderWeddingView() {
  const container = document.getElementById("view-wedding");
  refreshAddButton(); // 세그먼트가 바뀌면 추가 버튼 라벨도 바뀐다

  if (!loaded) {
    stale = false;
    container.innerHTML = `
      <div aria-label="결혼 준비 데이터를 불러오는 중">
        <div class="skeleton-card"><span class="skeleton" style="width:25%;height:28px"></span><span class="skeleton" style="width:45%"></span><span class="skeleton"></span></div>
        ${[60, 75, 50].map(w => `<div class="skeleton-card"><span class="skeleton" style="width:${w}%"></span><span class="skeleton" style="width:90%"></span></div>`).join("")}
      </div>`;
    ensureLoaded().then(() => {
      if (state.currentView === "wedding") renderWeddingView(); // 뷰 이탈 시 무시
    });
    return;
  }

  if (stale) {
    stale = false;
    ensureLoaded().then(() => {
      if (state.currentView !== "wedding") return;
      // 메모 등을 입력하는 중이면 다시 그리지 않는다 (입력이 날아감) — 새 데이터는 다음 렌더에 반영
      if (hasUnsavedInput(container)) return;
      renderWeddingView();
    });
  }

  const layout = captureLayout(container); // 저장·삭제 직후면 행이 새 자리로 (motion.animateNextRender)
  container.innerHTML = `${renderHeader()}${renderSegBar()}<div id="wdSegBody"></div>`;
  renderSegmentBody(container.querySelector("#wdSegBody"));
  bindEvents(container);
  playLayout(container, layout);
  // 총지출이 바뀌면 숫자가 굴러가고 막대가 새 폭으로 이어서 움직인다
  const spentEl = container.querySelector("[data-count-key=\"wd-spent\"]");
  if (spentEl) rollNumber(spentEl, "wd-spent", Number(spentEl.dataset.count), v => `${fmtMoney(v)}원`);
  const totalFill = container.querySelector(".wd-total-fill");
  if (totalFill) animateWidth(totalFill, "wd-total-bar", parseFloat(totalFill.style.width));
}

async function ensureLoaded() {
  state.wedding.loadError = false; // 일시적 오류가 탭을 영구히 막지 않도록 매 로드마다 초기화
  await Promise.all([
    fetchWeddingConfig(), fetchWeddingItems(), fetchWeddingTasks(),
    fetchWeddingVendors(), fetchWeddingEvents(),
    fetchWeddingFiles(), // 서류는 정보만 (내용은 열 때 읽는다). 실패해도 다른 칸은 그대로 쓴다
  ]);
  loaded = true;
}

// ── 헤더 (D-day + 총예산 진행 + 사람별 부담) ──────────────────

function renderHeader() {
  const cfg = state.wedding.config;
  // 읽지 못한 것을 "날짜를 정하지 않음"으로 보이면, 다시 설정하다가 있던 값을 지울 수 있다
  if (!cfg && state.wedding.loadError) {
    return `
      <div class="wd-header static">
        <div class="wd-dday">결혼 준비</div>
        <div class="wd-date">날짜를 불러오지 못했어요</div>
      </div>`;
  }
  if (!cfg?.date) {
    return `
      <div class="wd-header" id="wdHeader" role="button" tabindex="0" title="눌러서 설정">
        <div class="wd-dday">결혼 준비</div>
        <div class="wd-date">결혼식 날짜를 설정해주세요 — 눌러서 시작</div>
      </div>`;
  }

  const { label, pretty } = dDayInfo(cfg.date);
  const totals = weddingTotals(state.wedding.items);
  // 예식 시간·장소 (설정에 있을 때만)
  const when = [cfg.time, cfg.place].filter(Boolean).map(escapeHtml).join(" · ");

  // 총예산 = 예산 항목들의 계획 금액 합 (별도 저장값 아님 — 목록과 항상 일치)
  // 진행 바 색 규칙은 기존 예산 카드와 동일: 80% 경고, 초과 빨강
  let budgetLine = "";
  if (totals.planned > 0) {
    const pct    = Math.round(totals.spent / totals.planned * 100);
    const barPct = Math.min(100, pct);
    const over   = totals.spent > totals.planned;
    const color  = over ? "var(--expense)" : pct >= 80 ? "var(--warn)" : "var(--pink-text)";
    const chipCls = over ? "up" : pct >= 80 ? "warn" : "pink";
    budgetLine = `
      <div class="wd-budget-line">
        <span>지출 <strong data-count="${escapeHtml(totals.spent)}" data-count-key="wd-spent">${fmtMoney(totals.spent)}원</strong> / 총예산 ${fmtMoney(totals.planned)}원</span>
        <span class="stats-chip ${chipCls}">${pct}%</span>
      </div>
      <div class="pbar wd-total-pbar"><div class="pfill wd-total-fill" style="width:${barPct}%;background:${color}"></div></div>`;
  } else if (totals.spent > 0) {
    budgetLine = `<div class="wd-budget-line"><span>지금까지 지출 <strong>${fmtMoney(totals.spent)}원</strong></span></div>`;
  }

  // 사람별 부담 요약 (payer 이메일 → 표시 이름, "both" → 공동)
  const payerSum = Object.entries(totals.byPayer)
    .filter(([, v]) => v > 0)
    .map(([key, v]) => `<span class="wd-payer-pill">${escapeHtml(key === "both" ? "공동" : ownerName(key))} <strong>${fmtMoneyShort(v)}</strong></span>`)
    .join("");

  // 검증 시트 바로가기 — 설정에 저장된 링크가 있을 때만 (http/https만 렌더)
  const sheetOk = /^https?:\/\//.test(cfg.sheetUrl ?? "");
  const sheetLink = sheetOk
    ? `<a class="wd-sheet-link" href="${escapeHtml(cfg.sheetUrl)}" target="_blank" rel="noopener" title="검증 시트 열기 (새 탭)">${icon("link", 14)}검증 시트</a>`
    : "";

  return `
    <div class="wd-header" id="wdHeader" role="button" tabindex="0" title="눌러서 날짜·검증 시트 설정 변경" aria-label="${escapeHtml(label)}, ${escapeHtml(pretty)} — 눌러서 설정 변경">
      ${sheetLink}
      <span class="wd-header-edit" aria-hidden="true">설정 ›</span>
      <div class="wd-dday">${icon("heart", 20)}${label}</div>
      <div class="wd-date">${pretty}${when ? ` · ${when}` : ""}</div>
      ${budgetLine}
      ${totals.excludedPlanned > 0 ? `<div class="wd-excluded-line">따로 계산하는 항목 ${fmtMoney(totals.excludedPlanned)}원은 총예산에 넣지 않았어요</div>` : ""}
      ${payerSum ? `<div class="wd-payer-sum">${payerSum}</div>` : ""}
    </div>`;
}

// ── 세그먼트 바 ───────────────────────────────────────────────

function renderSegBar() {
  const btns = SEGMENTS.map(s => {
    const enabled = ENABLED.has(s.id);
    return `<button class="scope-btn ${segment === s.id ? "active" : ""}" data-seg="${s.id}" ${s.short ? `aria-label="${s.label}"` : ""}
      aria-pressed="${segment === s.id}" ${enabled ? "" : `disabled title="준비 중"`}>${
      s.short ? `<span class="seg-full">${s.label}</span><span class="seg-short" aria-hidden="true">${s.short}</span>` : s.label}</button>`;
  }).join("");
  return `<div class="scope-toggle wd-seg">${btns}</div>`;
}

function renderSegmentBody(body) {
  if (state.wedding.loadError) {
    body.innerHTML = `<p class="wd-empty-note">데이터를 불러오지 못했어요. 인터넷 연결을 확인하고 이 탭에 다시 들어와 주세요. 계속 안 되면 firestore.rules에 결혼 컬렉션(wedding_*)이 게시되어 있는지 확인해주세요.</p>`;
    return;
  }
  switch (segment) {
    case "budget":    body.innerHTML = renderBudgetSegment(); break;
    case "settle":    renderSettleSegment(body); break;
    case "checklist": renderChecklistSegment(body); break;
    case "vendors":   renderVendorsSegment(body); break;
    case "files":     renderFilesSegment(body); break;
    case "events":    renderEventsSegment(body); break;
    case "memo":      renderMemoSegment(body); break;
    default:          body.innerHTML = "";
  }
}

// ── 예산 세그먼트 ─────────────────────────────────────────────

// 진행 상태 → 꼬리표 색 (기존 .tag 색을 그대로 쓴다)
const STATUS_TAG = { "미정": "skipped", "계약예정": "variable", "계약완료": "fixed", "진행중": "fixed", "결제완료": "applied", "최종완료": "applied" };

const budgetView = () => budgetMode ?? (state.wedding.items.length > MANY_ITEMS ? "category" : "order");

// 이 항목에 연결된 다가오는 일정 중 가장 가까운 것
function nextEventOf(itemId, today) {
  return state.wedding.events.find(e => e.itemId === itemId && e.date >= today) ?? null; // events는 날짜순
}

function renderBudgetRow(it, { drag, today }) {
  const cat       = getWeddingCategory(it.category);
  const spent     = itemSpent(it);
  const settled   = itemSettled(it);
  const unsettled = spent - settled;
  const pctSpent   = it.planned > 0 ? Math.min(100, Math.round(spent / it.planned * 100)) : 0;
  const pctSettled = it.planned > 0 ? Math.min(100, Math.round(settled / it.planned * 100)) : 0;
  const over  = it.planned > 0 && spent > it.planned;
  const color = over ? "var(--expense)" : cat.color;
  const payer = it.payer === "both" ? "공동" : ownerName(it.payer);
  const status = itemStatus(it);
  // 한 행 안의 금액은 모두 같은 형식(1,000,000원)으로 — 예전에는 전체·축약(100만) 표기가 섞였다.
  // 카테고리 이름은 항목 이름과 다를 때만 붙인다 ("예식장 · 예식장" 반복 방지)
  const catMeta = cat.name !== it.name ? ` · ${escapeHtml(cat.name)}` : "";
  // 정산 줄: 전액 정산이면 '정산 완료', 아니면 정산된 금액(있을 때만)과 미정산 금액
  let settleLine = "";
  if (it.excludeSettle) {
    settleLine = "";
  } else if (spent > 0 && unsettled <= 0) {
    settleLine = `<span class="wd-settled">정산 완료</span>`;
  } else if (spent > 0) {
    settleLine = [
      settled > 0 ? `<span class="wd-settled">정산 ${fmtMoney(settled)}원</span>` : "",
      `<span class="wd-unsettled">미정산 ${fmtMoney(unsettled)}원</span>`,
    ].filter(Boolean).join(" · ");
  }
  // 각자 몫을 나눠 적은 결제가 있으면 사람별 상태를 한 줄 더 — "선민 다 냄 · 경진 500,000원 남음"
  const who = it.excludeSettle ? [] : splitTotals(it.payments).filter(p => p.share > 0);
  const whoLine = who.map(p =>
    `<span class="${p.left > 0 ? "wd-unsettled" : "wd-settled"}">${escapeHtml(ownerName(p.who))} ${splitStatus(p, fmtMoney)}</span>`).join(" · ");
  // 업체·메모·다음 일정 — 있을 때만 한 줄
  const next = nextEventOf(it.id, today);
  const nextTxt = next ? `${Number(next.date.slice(5, 7))}/${Number(next.date.slice(8))} ${next.title}` : "";
  const info = [it.vendor, it.memo].filter(Boolean).map(escapeHtml).join(" · ");
  const infoLine = info || nextTxt
    ? `<div class="fixed-meta wd-item-info">${info}${info && nextTxt ? " · " : ""}${nextTxt ? `<span class="wd-item-next">${icon("calendar", 12)}${escapeHtml(nextTxt)}</span>` : ""}</div>`
    : "";
  // 오른쪽 숫자: 계획 대비 사용률 (지출액은 메타 줄에 이미 있어 반복하지 않는다)
  const usedPct = it.planned > 0 ? Math.round(spent / it.planned * 100) : null;
  const pctCls  = over ? "over" : spent === 0 ? "zero" : "";
  // 그래프 두 겹: 채운 색 = 정산 완료, 빗금 = 아직 미정산인 지출
  return `
      <div class="fixed-item" data-wd-item="${escapeHtml(it.id)}" data-flip-key="${escapeHtml(it.id)}" role="button" tabindex="0">
        ${drag ? `<span class="pe-drag wd-item-drag" title="드래그로 순서 변경">⠿</span>` : ""}
        ${catBadge(it.category, cat.color)}
        <div class="fixed-info">
          <div class="fixed-name">${escapeHtml(it.name)} <span class="tag ${it.payer === "both" ? "fixed" : "variable"}">${escapeHtml(payer)}</span><span class="tag ${STATUS_TAG[status]}">${status}</span>${it.excludeSettle ? `<span class="tag skipped">따로 계산</span>` : ""}</div>
          <div class="wd-item-plan">${fmtMoney(spent)}원 / ${fmtMoney(it.planned ?? 0)}원${catMeta}</div>
          <div class="pbar wd-pbar-layered" style="margin-top:5px" title="채운 색: 정산 완료 · 빗금: 미정산">
            <div class="pfill wd-fill-spent" style="width:${pctSpent}%;background:${color}"></div>
            <div class="pfill" style="width:${pctSettled}%;background:${color}"></div>
          </div>
          ${settleLine ? `<div class="wd-settle-line">${settleLine}</div>` : ""}
          ${whoLine ? `<div class="wd-settle-line wd-who-line">${whoLine}</div>` : ""}
          ${infoLine}
        </div>
        <div class="wd-item-pct ${pctCls}" title="계획 대비 사용">${usedPct == null ? "" : `${usedPct}%`}</div>
      </div>`;
}

function renderBudgetSegment() {
  const items = state.wedding.items;
  const today = todayStr();
  const mode  = budgetView();

  // 진행 상태별 개수 — 누르면 그 상태만 본다. 지금 고른 상태의 항목이 없어지면 전체로 돌아간다
  const counts = Object.fromEntries(WEDDING_STATUSES.map(st => [st, 0]));
  for (const it of items) counts[itemStatus(it)]++;
  if (statusFilter && !counts[statusFilter]) statusFilter = "";
  const shown = statusFilter ? items.filter(it => itemStatus(it) === statusFilter) : items;

  const toolbar = items.length ? `
    <div class="sort-bar wd-budget-bar">
      <div class="sort-keys" role="group" aria-label="진행 상태로 보기">
        <button class="sort-key-btn ${statusFilter === "" ? "active" : ""}" data-wd-status="" aria-pressed="${statusFilter === ""}">전체 ${items.length}</button>
        ${WEDDING_STATUSES.filter(st => counts[st]).map(st => `
          <button class="sort-key-btn ${statusFilter === st ? "active" : ""}" data-wd-status="${st}" aria-pressed="${statusFilter === st}">${st} ${counts[st]}</button>`).join("")}
      </div>
      <div class="scope-toggle" id="wdBudgetMode">
        <button class="scope-btn ${mode === "category" ? "active" : ""}" data-wd-mode="category" aria-pressed="${mode === "category"}">분류별</button>
        <button class="scope-btn ${mode === "order" ? "active" : ""}" data-wd-mode="order" aria-pressed="${mode === "order"}">순서대로</button>
      </div>
    </div>` : "";

  // 드래그 정렬은 전체를 순서대로 볼 때만 — 일부만 보이는 상태에서 순서를 다시 매기면 안 보이는 항목과 번호가 겹친다
  const drag = mode === "order" && !statusFilter;
  let body;
  if (mode === "category") {
    // 분류 정의 순서대로, 목록에 없는 분류 값은 뒤에
    const catIds = [...new Set([...WEDDING_CATEGORIES.map(c => c.id), ...shown.map(it => it.category)])];
    body = catIds.map(id => {
      const list = shown.filter(it => it.category === id);
      if (!list.length) return "";
      const cat     = getWeddingCategory(id);
      const planned = list.reduce((sum, it) => sum + (Number(it.planned) || 0), 0);
      const spent   = list.reduce((sum, it) => sum + itemSpent(it), 0);
      const settled = list.reduce((sum, it) => sum + itemSettled(it), 0);
      // 상태로 걸러 볼 때는 찾는 항목이 바로 보이게 모두 펼친다 (접기 버튼 없음)
      const fold = !statusFilter;
      const open = !fold || isCatOpen(id);
      const over = planned > 0 && spent > planned;
      const color = over ? "var(--expense)" : cat.color;
      const width = v => (planned > 0 ? Math.min(100, Math.round(v / planned * 100)) : 0);
      const title = `<span class="wd-cat-name"><i class="plan-dot" style="background:${cat.color}"></i>${escapeHtml(cat.name)} <span class="wd-cat-count">${list.length}</span></span>
            <span class="date-total${over ? " over" : ""}">${fmtMoney(spent)}원 / ${fmtMoney(planned)}원</span>`;
      const head = fold
        ? `<div class="wd-cat-head" data-wd-cat="${escapeHtml(id)}" role="button" tabindex="0" aria-expanded="${open}">
            ${title}<span class="wd-cat-chev">${icon("chevron", 16)}</span>
          </div>`
        : `<div class="wd-cat-head static">${title}</div>`;
      // 접혀 있을 때는 합계 막대로 진행을 보여 준다 (펼치면 항목마다 막대가 있어 뺀다)
      const inner = open
        ? list.map(it => renderBudgetRow(it, { drag: false, today })).join("")
        : `<div class="pbar wd-pbar-layered wd-cat-bar"><div class="pfill wd-fill-spent" style="width:${width(spent)}%;background:${color}"></div><div class="pfill" style="width:${width(settled)}%;background:${color}"></div></div>`;
      return `
        <div class="list-group wd-cat-group ${open ? "open" : ""}" data-flip-key="wdcat/${escapeHtml(id)}" ${open ? "" : `data-holds="${escapeHtml(list.map(it => it.id).join(" "))}"`}>
          ${head}
          ${inner}
        </div>`;
    }).join("");
  } else {
    body = shown.map(it => renderBudgetRow(it, { drag, today })).join("");
  }

  const empty = items.length ? "" : emptyStateHTML("아직 예산 항목이 없어요", "wallet");
  // 막대 읽는 법 — 예전에는 마우스를 올려야 보이는 설명(title)뿐이라 폰에서는 빗금의 뜻을 알 수 없었다
  const legend = items.some(it => itemSpent(it) > 0)
    ? `<div class="wd-legend" aria-hidden="true"><span><i class="solid"></i>정산 완료</span><span><i class="hatch"></i>아직 정산 안 함</span></div>`
    : "";
  // 모두 펼치기/접기 — 분류 카드가 둘 이상이고 걸러 보는 중이 아닐 때
  const usedCats = [...new Set(items.map(it => it.category))];
  const allOpen  = usedCats.every(isCatOpen);
  const foldAll  = mode === "category" && !statusFilter && usedCats.length > 1
    ? `<button class="wd-fold-all" id="wdFoldAll">${allOpen ? "모두 접기" : "모두 펼치기"}</button>`
    : "";
  return `
    ${toolbar}
    ${legend || foldAll ? `<div class="wd-legend-row">${legend}${foldAll}</div>` : ""}
    <div class="fixed-list">
      ${body}${empty}
      <button class="add-fixed-btn" id="wdItemAddBtn">+ 예산 항목 추가</button>
    </div>`;
}

// ── 이벤트 ────────────────────────────────────────────────────

function bindEvents(container) {
  container.querySelector("#wdHeader")?.addEventListener("click", openWeddingSettingsModal);
  // 시트 링크 클릭이 헤더 클릭(설정 모달)으로 번지지 않게 분리
  container.querySelector(".wd-sheet-link")?.addEventListener("click", e => e.stopPropagation());

  container.querySelectorAll(".scope-btn[data-seg]").forEach(b =>
    b.addEventListener("click", () => {
      if (b.disabled || b.dataset.seg === segment) return;
      segment = b.dataset.seg;
      renderWeddingView();
    })
  );

  // 예산: 진행 상태로 걸러 보기, 분류별/순서대로
  container.querySelectorAll("[data-wd-status]").forEach(b =>
    b.addEventListener("click", () => {
      statusFilter = b.dataset.wdStatus;
      animateNextRender();
      renderWeddingView();
    })
  );
  container.querySelectorAll("[data-wd-mode]").forEach(b =>
    b.addEventListener("click", () => {
      if (b.dataset.wdMode === budgetView()) return;
      budgetMode = b.dataset.wdMode;
      renderWeddingView();
    })
  );

  // 분류 접기·펼치기 — 다시 그린 뒤 누른 자리에 포커스를 돌려준다 (키보드로 이어서 쓸 수 있게)
  const refold = (next, focusSel) => {
    openCats = next;
    animateNextRender();
    renderWeddingView();
    container.querySelector(focusSel)?.focus({ preventScroll: true });
  };
  const catIdsNow = () => [...new Set(state.wedding.items.map(it => it.category))];
  container.querySelectorAll("[data-wd-cat]").forEach(h =>
    h.addEventListener("click", () => {
      const id = h.dataset.wdCat;
      const next = new Set(catIdsNow().filter(isCatOpen));
      if (!next.delete(id)) next.add(id);
      refold(next, `[data-wd-cat="${CSS.escape(id)}"]`);
    })
  );
  container.querySelector("#wdFoldAll")?.addEventListener("click", () => {
    const cats = catIdsNow();
    refold(new Set(cats.every(isCatOpen) ? [] : cats), "#wdFoldAll");
  });

  container.querySelector("#wdItemAddBtn")?.addEventListener("click", () => openWeddingItemModal(null));
  container.querySelectorAll("[data-wd-item]").forEach(el =>
    el.addEventListener("click", () => {
      const it = state.wedding.items.find(i => i.id === el.dataset.wdItem);
      if (it) openWeddingItemModal(it);
    })
  );
  bindItemDrag(container);
}

// 예산 항목 드래그 정렬 — 들어 올린 행이 손가락을 따라오고 나머지가 비켜난다 (motion.setupDragReorder,
// 예산안 편집 행과 같은 함수). 놓으면 바뀐 order만 저장한다.
function bindItemDrag(container) {
  const list = container.querySelector(".fixed-list");
  if (!list || !list.querySelector(".wd-item-drag")) return; // 분류별·상태별 보기에서는 순서를 바꾸지 않는다

  setupDragReorder(list, {
    rowSelector: "[data-wd-item]",
    handleSelector: ".wd-item-drag",
    onDrop: async rows => {
      const orderedIds = rows.map(r => r.dataset.wdItem);
      try {
        await saveWeddingItemOrders(orderedIds);
      } catch (err) {
        console.error("순서 저장 실패:", err);
        showToast("순서 저장에 실패했습니다. 네트워크를 확인해주세요");
      }
      await fetchWeddingItems(); // 성공 시 새 순서, 실패 시 원래 순서로 복원
      renderWeddingView();
    },
  });
}
