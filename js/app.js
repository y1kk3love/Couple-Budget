// ================================================================
// js/app.js — 진입점 및 앱 초기화
// ================================================================

import state from "./state.js";
import { fmtMoney, showToast, showConfirm, todayStr, downloadCSV, escapeHtml, hasUnsavedInput, setupAmountHints, icon, ymKey } from "./utils.js";
import { getCategoryInfo } from "./constants.js";
import {
  fetchTransactions, fetchFixedItems,
  applyFixedItemsToMonth, calcAccumulatedBalance, fetchBudget,
  fetchBudgetPlans, fetchAllTransactions
} from "./db.js";
import { setupAuth }      from "./auth.js";
import { setupThemeToggle } from "./theme.js";
import { setupTxModal, openAddModal, resetTxSuggestPool } from "./modals/txModal.js";
import { setupFixedModal } from "./modals/fixedModal.js";
import { setupCsvModal }  from "./modals/csvModal.js";
import { setupBudgetModal, openBudgetModal } from "./modals/budgetModal.js";
import { renderCalendarView, calendarSelectedDate } from "./views/calendar.js";
import { renderListView, resetListViewState } from "./views/list.js";
import { renderStatsView, setupCategoryDetailModal } from "./views/stats.js";
import { renderFixedView }    from "./views/fixed.js";
import { renderPlanView, resetPlanEdit } from "./views/plan.js";
import { renderWeddingView, setWeddingSegment, markWeddingStale, weddingAddAction, resetWeddingViewState } from "./views/wedding.js";
import { resetMemoDraft } from "./views/weddingMemo.js";
import { setupWeddingModals } from "./modals/weddingModal.js";
import { setupWeddingImportModal } from "./modals/weddingImportModal.js";
import { setupWeddingFileModal, resetWeddingFileUI } from "./modals/weddingFileModal.js";
import { fetchWeddingEvents } from "./weddingDb.js";
import { startSync } from "./sync.js";
import { setupBackup } from "./backup.js";
import { saveSnapshot, applySnapshot, clearSnapshot, contentKey } from "./snapshot.js";
import {
  playEntrance, endEntrance, slideLabel, rollNumber, animateWidth, setupSegmentThumbs, setupSheetDrag, setupTouchFeedback,
  highlightRows, setupOverlayGuard, isOverlayDirty, setupBackToClose, layerOpened, layerClosed
} from "./motion.js";

// 다음 렌더 때 재생할 화면 등장 효과 — 0: 탭 전환(순차 등장), ±1: 월 이동(옆에서 밀려옴),
// null: 없음. 실시간 갱신·저장 후 다시 그릴 때는 움직이지 않도록 탐색할 때만 설정한다.
let pendingEntrance = null;
// 로그인 직후 첫 화면만 예전처럼 풍성하게(드문 순간) — 탭 전환은 짧게
let firstEntrance = false;

// ── 앱 초기화 ─────────────────────────────────────────────────

// 로그아웃 → 재로그인 시 onAuthStateChanged가 initApp을 다시 호출하므로,
// 이벤트 리스너는 최초 1회만 등록한다 (중복 등록 시 클릭당 여러 번 실행됨).
let listenersBound = false;

export async function initApp() {
  updateMonthLabel();
  pendingEntrance = 0; // 로그인 직후 첫 화면도 차례로 떠오르며 등장
  firstEntrance = true;
  // 리스너를 데이터 로드보다 먼저 건다 — 예전에는 로드 뒤에 걸어서, 첫 로드가 실패하면
  // (오프라인·색인 누락 등) 월 이동·탭 전환 버튼이 그 세션 내내 먹통이었다
  if (!listenersBound) {
    setupMonthNav();
    setupViewNav();
    setupMobileMenu();
    setupGlobalKeys();
    setupWeddingBanner();
    listenersBound = true;
  }
  // 실시간 동기화 시작 (로그아웃 시 auth.js가 멈춘다). 조회보다 먼저 걸어 두면
  // 누적 잔액용 전체 조회를 리스너의 첫 스냅샷이 대신한다.
  startSync();
  // 지난번에 본 이번 달 화면이 이 기기에 있으면 먼저 보여 주고, 그 사이 최신본을 읽는다
  if (showSaved()) setTimeout(renderSavedNote, SAVED_NOTE_MS);
  // 결혼 일정은 메인 화면 배너·달력 마커에 쓰여 로그인 시 1회 미리 로드
  // (다른 결혼 데이터는 탭 진입 시 로드 — 이 예외는 CLAUDE.md에 문서화)
  await loadAllData(fetchWeddingEvents());
}

// ── 로그아웃 정리 (auth.js가 호출) ─────────────────────────────
// 모듈 상태와 DOM은 로그아웃해도 남는다. 같은 브라우저에서 상대가 로그인했을 때
// 내가 쓰던 초안·입력이 보이거나 상대 이름으로 저장되지 않도록 비운다.
export function resetSessionUI() {
  clearSnapshot(); // 로그아웃한 기기에는 저장본을 남기지 않는다
  state.saved = null;
  state.transactions = [];
  state.transactionsYM = null;
  state.fixedItems = [];
  state.skippedFixedIds = new Set();
  state.budget = null;
  state.budgetDefault = null;
  state.budgetMonths = {};
  state.budgetPlans = [];
  state.budgetPlansReady = false;
  state.wedding = { config: null, items: [], tasks: [], vendors: [], events: [], files: [], loadError: false };
  loadError = null;
  loadedYM = null;
  resetPlanEdit();
  resetMemoDraft();
  resetWeddingFileUI(); // 고른 파일·열어 둔 서류를 놓아준다
  resetWeddingViewState();
  resetTxSuggestPool();
  resetListViewState();
  // 열린 모달은 각자의 닫기 버튼으로 닫아 모달별 정리 로직을 태운다 (확인 다이얼로그는 취소)
  document.querySelector(".confirm-overlay:not(.is-closing) .confirm-cancel")?.click();
  document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing) .modal-close").forEach(b => b.click());
}

// ── 상대 기기의 변경 반영 (sync.js가 호출) ─────────────────────
// state는 리스너가 이미 최신으로 바꿔 두었다. 입력 중인 화면은 다시 그리면 입력이 날아가므로
// 그 화면은 그대로 두고 요약·배너만 갱신한다 — 화면은 다음 렌더 때 최신으로 그려진다.
export function renderRemoteChange(changedIds = new Set()) {
  if (loadError) { loadAllData(); return; } // 로드 실패 중이었다면 연결이 돌아온 것 — 다시 로드
  const view = document.getElementById(`view-${state.currentView}`);
  if (view && hasUnsavedInput(view)) {
    if (!MONTHLESS_VIEWS[state.currentView]) renderSummary();
    renderWeddingBanner();
    return;
  }
  renderAll();
  // 상대가 방금 추가·수정한 행을 은은하게 표시 — 자리 이동은 하지 않는다(읽던 화면이 스스로 움직이지 않게).
  // 전체 기간 목록은 한 박자 늦게 그려지므로 다음 작업에서 찾는다 (requestAnimationFrame 대신 setTimeout)
  if (changedIds.size) setTimeout(() => highlightRows(view, changedIds), 0);
}

// 연결이 돌아왔을 때 (sync.js) — 실패로 끝난 로드가 있으면 다시 한다
export function retryFailedLoad() {
  if (loadError) loadAllData();
}

// ── 데이터 로드 ───────────────────────────────────────────────
// 월 이동을 연타하면 이전 달 로드가 나중에 끝나 최신 화면을 덮을 수 있어,
// 순번을 매겨 낡은 로드는 렌더하지 않는다 (fetchTransactions도 자체 방어함).
let loadSeq = 0;
// 마지막 로드 실패 원인 — 있으면 월 화면 대신 오류 안내와 "다시 시도"를 보인다.
// (빈 화면을 그리면 "내역이 하나도 없다"로 오해하게 된다)
let loadError = null;
// 서버본으로 다 읽은 달 ("YYYY-MM") — 읽는 도중의 섞인 내용을 저장하지 않도록 본다
let loadedYM = null;

// alongside: 함께 기다릴 조회 (로그인 직후의 결혼 일정)
async function loadAllData(alongside = null) {
  const seq = ++loadSeq;
  const year = state.currentYear, month = state.currentMonth;
  try {
    await Promise.all([
      fetchTransactions(),
      fetchFixedItems(),
      fetchBudget(),
      fetchBudgetPlans(),
      alongside,
    ]);
    if (seq !== loadSeq) return; // 그 사이 더 최신 로드가 시작됨
    await applyFixedItemsToMonth(year, month);
    await fetchTransactions(); // 고정비 적용 후 재조회
  } catch (err) {
    if (seq !== loadSeq) return;
    console.error("데이터 로드 실패:", err);
    loadError = err;
    if (showSaved()) return; // 이번 달이면 마지막으로 본 내용이라도 보여 준다
    state.saved = null;
    showToast("데이터를 불러오지 못했어요");
    renderAll();
    return;
  }
  if (seq !== loadSeq) return;
  const wasSaved = state.saved;
  loadError = null;
  loadedYM = ymKey(year, month);
  state.saved = null;
  if (wasSaved && pendingEntrance === null) {
    const view = document.getElementById(`view-${state.currentView}`);
    // 저장본과 같으면 화면을 그대로 둔다 — 다시 그리면 떠오르던 카드가 끊긴다. 입력 중이어도 건드리지 않는다
    if (contentKey() === shownKey || hasUnsavedInput(view)) {
      renderSavedNote();
      if (!MONTHLESS_VIEWS[state.currentView]) renderSummary();
      renderWeddingBanner();
      return;
    }
    endEntrance(view);
  }
  renderAll();
}

// ── 저장해 둔 화면 (snapshot.js) ──────────────────────────────

const SAVED_NOTE_MS = 3000; // 최신본이 금방 오면 안내를 띄우지 않는다
let shownKey = null;        // 저장본으로 그린 화면의 서명

function showSaved() {
  if (!applySnapshot()) return false;
  shownKey = contentKey();
  renderAll();
  return true;
}

// 지금 보는 것이 저장본임을 알리는 한 줄 — 최신본을 못 읽었거나, 읽는 데 오래 걸릴 때
function renderSavedNote() {
  const el = document.getElementById("savedNote");
  el.classList.toggle("hidden", !state.saved);
  if (!state.saved) { el.innerHTML = ""; return; }
  const d = new Date(state.saved.at);
  const when = `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  el.innerHTML = loadError
    ? `<span>연결이 끊겨 ${when}에 본 내용이에요. 지금은 수정할 수 없어요.</span><button type="button" id="savedRetryBtn">다시 시도</button>`
    : `<span>${when}에 본 내용이에요. 최신 내용을 불러오는 중…</span>`;
  el.querySelector("#savedRetryBtn")?.addEventListener("click", e => {
    e.currentTarget.disabled = true;
    loadAllData();
  });
}

// 로드 실패 안내 — 월 이동이나 "다시 시도"로 다시 로드한다
function renderLoadError(container) {
  const hint = loadError?.code === "failed-precondition"
    ? "Firestore 복합 색인이 없어요. README의 '복합 인덱스' 안내대로 색인을 만든 뒤 다시 시도해주세요."
    : "네트워크 연결을 확인한 뒤 다시 시도해주세요.";
  container.innerHTML = `
    <div class="empty-state">
      <span class="empty-icon">${icon("alert", 32)}</span>
      <p>데이터를 불러오지 못했어요</p>
      <p class="load-error-hint">${hint}</p>
      <button class="save-btn load-retry-btn" id="loadRetryBtn">다시 시도</button>
    </div>`;
  container.querySelector("#loadRetryBtn").addEventListener("click", e => {
    e.currentTarget.disabled = true;
    loadAllData();
  });
}

// ── 전체 렌더 (외부에서도 호출 가능) ─────────────────────────

export function renderAll() {
  applyViewChrome();
  // 월과 무관한 화면에서는 요약 바가 숨겨져 있으므로 계산하지 않는다 (돌아오면 다시 그림)
  const failed = loadError && !state.saved;
  document.querySelector(".main-content").classList.toggle("load-failed", !!failed);
  if (loadError || !state.saved) renderSavedNote(); // 읽는 중이면 SAVED_NOTE_MS 뒤에 띄운다
  if (!MONTHLESS_VIEWS[state.currentView] && !failed) renderSummary();
  renderWeddingBanner();
  // 월 데이터 로드가 실패한 상태면 월 화면 대신 안내 (예산안·결혼은 각자 따로 읽으므로 그대로 그림)
  if (failed && !MONTHLESS_VIEWS[state.currentView]) {
    renderLoadError(document.getElementById(`view-${state.currentView}`));
  } else {
    switch (state.currentView) {
      case "calendar": renderCalendarView(); break;
      case "list":     renderListView();     break;
      case "stats":    renderStatsView();    break;
      case "fixed":    renderFixedView();    break;
      case "plan":     renderPlanView();     break;
      case "wedding":  renderWeddingView();  break;
    }
  }
  if (pendingEntrance !== null) {
    playEntrance(document.getElementById(`view-${state.currentView}`), pendingEntrance, { first: firstEntrance });
    pendingEntrance = null;
    firstEntrance = false;
  }
}

// ── 화면별 상단 영역 ──────────────────────────────────────────
// 예산안·결혼은 월과 무관한 화면이라 이번 달 요약·월 이동·결혼 일정 배너를 숨기고
// 그 자리에 화면 제목을 보인다 (CSS: .main-content.monthless)

const MONTHLESS_VIEWS = { plan: "예산안", wedding: "결혼 준비" };

function applyViewChrome() {
  const title = MONTHLESS_VIEWS[state.currentView] ?? "";
  document.querySelector(".main-content").classList.toggle("monthless", !!title);
  document.getElementById("viewTitle").textContent = title;
  refreshAddButton();
}

// ── 추가 버튼 (헤더 "내역 추가" · 모바일 하단 +) ─────────────────
// 결혼 탭에서는 지금 세그먼트의 추가(예산 항목·일정·할 일·업체)를, 그 밖에서는 가계부 거래 입력을 연다.

function currentAddAction() {
  return state.currentView === "wedding" ? weddingAddAction() : null;
}

export function refreshAddButton() {
  const label = currentAddAction()?.label ?? "내역 추가";
  document.querySelector("#addTxBtn span").textContent = label;
  document.getElementById("mobAddBtn").setAttribute("aria-label", label);
}

function onAddClick() {
  const action = currentAddAction();
  if (action) action.run();
  // 달력에서는 고른 날짜로 연다 (날짜를 누르고 +를 누르면 그 날짜에 추가)
  else openAddModal(state.currentView === "calendar" ? calendarSelectedDate() : null);
}

// ── 요약 카드 ─────────────────────────────────────────────────

let summarySeq = 0;

async function renderSummary() {
  const seq = ++summarySeq;
  const totalIncome  = state.transactions
    .filter(t => t.type === "income")
    .reduce((s, t) => s + t.amount, 0);
  const totalExpense = state.transactions
    .filter(t => t.type === "expense")
    .reduce((s, t) => s + t.amount, 0);
  const balance = totalIncome - totalExpense;
  // 누적 잔액은 전체 거래를 읽어야 해서 오프라인이면 실패한다 — 요약 바 전체가 멈추지 않게 그 칸만 비운다
  let accum = state.saved?.accum ?? null; // 저장해 둔 화면이면 그때의 값
  if (!state.saved) {
    try {
      accum = await calcAccumulatedBalance();
    } catch (err) {
      console.error("누적 잔액 계산 실패:", err);
    }
  }
  if (seq !== summarySeq) return; // 더 최신 렌더가 시작됨 — 낡은 결과로 덮지 않는다
  // 이번 달을 서버본으로 다 읽었으면 다음에 열 때 먼저 보여 줄 수 있게 이 기기에 남긴다
  if (accum !== null && !loadError && loadedYM === ymKey(state.currentYear, state.currentMonth)) saveSnapshot(accum);
  const accumTotal = (accum ?? 0) + balance;

  const balanceClass = balance > 0 ? "income" : balance < 0 ? "expense" : "neutral";
  const accumClass   = accumTotal > 0 ? "income" : accumTotal < 0 ? "expense" : "neutral";
  const balanceSign  = balance > 0 ? "+" : balance < 0 ? "-" : "";
  const accumSign    = accumTotal > 0 ? "+" : accumTotal < 0 ? "-" : "";

  // 이번 달 잔액 상태 칩 (저축률 / 적자)
  let heroChip = "";
  if (totalIncome > 0 && balance >= 0) {
    const savePct = Math.round(balance / totalIncome * 100);
    heroChip = `<span class="stats-chip down">저축률 ${savePct}%</span>`;
  } else if (balance < 0) {
    heroChip = `<span class="stats-chip up">지출 우세</span>`;
  }
  const duoTop = Math.max(totalIncome, totalExpense, 1);
  const duoIncW = totalIncome > 0 ? Math.max(4, Math.round(totalIncome / duoTop * 100)) : 0;
  const duoExpW = totalExpense > 0 ? Math.max(4, Math.round(totalExpense / duoTop * 100)) : 0;

  // 토스식 위계: 이번달 잔액을 주인공으로 크게, 수입·지출은 한 카드에 2줄로.
  // 순서: 잔액 → 예산 → 수입·지출 → 누적 — 가장 행동을 부르는 예산 카드를 둘째로.
  // 예전에는 예산이 마지막이라 모바일 가로 스크롤에서 화면 밖(네 번째 칸)에 숨어 있었다
  // data-count*: 금액이 바뀌면 이전 값에서 굴러가며 바뀐다 (토스). 월 이동·저장·상대 변경 모두
  const bar = document.getElementById("summaryBar");
  bar.innerHTML = `
    <div class="sum-card hero">
      <div class="sum-card-head">
        <div class="lbl">${state.currentMonth}월 잔액</div>
        ${heroChip}
      </div>
      <div class="val ${balanceClass}" ${lenStyle(balance)} data-count="${escapeHtml(balance)}" data-count-key="sum-balance" data-count-fmt="signed">${balanceSign}${fmtMoney(balance)}원</div>
      <div class="sub">수입 − 지출</div>
    </div>
    ${renderBudgetCard(totalExpense)}
    <div class="sum-card duo">
      <div class="duo-row"><span class="lbl"><i class="sum-dot income" aria-hidden="true"></i>수입</span><span class="duo-val income" data-count="${escapeHtml(totalIncome)}" data-count-key="sum-income" data-count-fmt="plus">${totalIncome > 0 ? "+" : ""}${fmtMoney(totalIncome)}원</span></div>
      <div class="duo-row"><span class="lbl"><i class="sum-dot expense" aria-hidden="true"></i>지출</span><span class="duo-val expense" data-count="${escapeHtml(totalExpense)}" data-count-key="sum-expense" data-count-fmt="minus">${totalExpense > 0 ? "-" : ""}${fmtMoney(totalExpense)}원</span></div>
      <div class="duo-meters" aria-hidden="true">
        <span class="duo-bar"><i style="width:${duoIncW}%;background:var(--income)"></i></span>
        <span class="duo-bar"><i style="width:${duoExpW}%;background:var(--expense)"></i></span>
      </div>
    </div>
    <div class="sum-card">
      <div class="sum-card-head">
        <div class="lbl">누적 잔액</div>
      </div>
      ${accum === null
        ? `<div class="val neutral">—</div><div class="sub">불러오지 못함</div>`
        : `<div class="val ${accumClass}" ${lenStyle(accumTotal)} data-count="${escapeHtml(accumTotal)}" data-count-key="sum-accum" data-count-fmt="signed">${accumSign}${fmtMoney(accumTotal)}원</div>
      <div class="sub">${accum !== 0 ? "이전 달 포함" : "첫 달"}</div>`}
    </div>`;

  bar.querySelectorAll("[data-count]").forEach(el =>
    rollNumber(el, el.dataset.countKey, Number(el.dataset.count), COUNT_FORMATS[el.dataset.countFmt])
  );
  const budgetFill = bar.querySelector(".budget-pbar .pfill");
  if (budgetFill) animateWidth(budgetFill, "sum-budget-bar", parseFloat(budgetFill.style.width));

  // 예산 카드 클릭 → 설정 모달 (innerHTML 재생성이므로 매번 다시 바인딩)
  document.getElementById("budgetCard").addEventListener("click", openBudgetModal);
}

// 휴대폰에서는 카드 두 장이 화면을 나눠 쓴다 — 금액의 글자 수(--len)로 글자 크기를 정해, 천만 원대도 줄바꿈·잘림 없이
// 카드 폭에 맞춘다 (style.css 모바일 블록). 부호와 "원"까지 센다.
const lenStyle = v => `style="--len:${fmtMoney(v).length + 2}"`;

// 굴러가는 숫자의 표기 — 렌더한 문자열과 같은 규칙 (부호 + 금액 + 원)
const COUNT_FORMATS = {
  signed: v => `${v > 0 ? "+" : v < 0 ? "-" : ""}${fmtMoney(v)}원`, // 잔액: +/- 둘 다
  plus:   v => `${v > 0 ? "+" : ""}${fmtMoney(v)}원`,               // 수입
  minus:  v => `${v > 0 ? "-" : ""}${fmtMoney(v)}원`,               // 지출
  neg:    v => `${v < 0 ? "-" : ""}${fmtMoney(v)}원`,               // 예산 남음/초과
};

// ── 예산 카드 ─────────────────────────────────────────────────

function renderBudgetCard(totalExpense) {
  if (state.budget == null) {
    return `
      <div class="sum-card budget-card unset" id="budgetCard" role="button" tabindex="0" title="눌러서 월 예산 설정">
        <div class="lbl">예산</div>
        <div class="val neutral budget-unset-val">설정하기</div>
        <div class="sub">눌러서 월 예산 설정</div>
      </div>`;
  }

  const pct       = Math.round(totalExpense / state.budget * 100);
  const barPct    = Math.min(100, pct);
  const remaining = state.budget - totalExpense;
  const over      = remaining < 0;
  const warn      = !over && pct >= 80;
  const barColor  = over ? "var(--expense)" : warn ? "var(--warn)" : "var(--income)";
  const valClass  = over ? "expense" : warn ? "warn" : "income";

  const ym         = `${state.currentYear}-${String(state.currentMonth).padStart(2, "0")}`;
  const isOverride = state.budgetMonths?.[ym] != null;
  // 초과했을 때도 무엇의 몇 %인지 적는다 — 예전에는 제목과 설명이 둘 다 "예산 초과"라 예산이 얼마였는지 알 수 없었다.
  // .sub-long은 좁은 화면에서 숨긴다 ("2,500,000원 중 82%")
  const subText    = `<span class="sub-long">예산 </span>${fmtMoney(state.budget)}원${over ? "의" : " 중"} ${pct}%<span class="sub-long"> 사용</span>`
    + (isOverride ? " · 이번 달 전용" : "");

  const chipCls    = over ? "up" : warn ? "warn" : "down";

  return `
    <div class="sum-card budget-card" id="budgetCard" role="button" tabindex="0" title="눌러서 월 예산 수정">
      <div class="sum-card-head">
        <div class="lbl">예산 ${over ? "초과" : "남음"}</div>
        <span class="stats-chip ${chipCls}">${pct}%</span>
      </div>
      <div class="val ${valClass}" ${lenStyle(remaining)} data-count="${escapeHtml(remaining)}" data-count-key="sum-budget" data-count-fmt="neg">${over ? "-" : ""}${fmtMoney(remaining)}원</div>
      <div class="pbar budget-pbar"><div class="pfill" style="width:${barPct}%;background:${barColor}"></div></div>
      <div class="sub">${subText}</div>
    </div>`;
}

// ── 결혼 일정 배너 ────────────────────────────────────────────
// 보고 있는 달에 오늘 이후 결혼 일정이 있으면 요약 바 아래 한 줄로 알린다.
// 클릭 → 결혼 탭 일정 세그먼트. 결혼 탭 안에서는 중복이라 숨긴다.

function renderWeddingBanner() {
  const el = document.getElementById("weddingBanner");
  const ym = `${state.currentYear}-${String(state.currentMonth).padStart(2, "0")}`;
  const today = todayStr();
  const upcoming = (state.wedding.events ?? [])
    .filter(e => e.date.startsWith(ym) && e.date >= today);

  if (!upcoming.length || state.currentView === "wedding") {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }

  const list = upcoming.slice(0, 3).map(e => {
    const [, m, d] = e.date.split("-").map(Number);
    return `${escapeHtml(e.title)} ${m}/${d}`;
  }).join(" · ");
  const more = upcoming.length > 3 ? ` 외 ${upcoming.length - 3}건` : "";

  el.innerHTML = `<span class="wd-banner-ico">${icon("heart", 15)}</span><span class="wd-banner-text">이번 달 결혼 일정 ${upcoming.length}건 — ${list}${more}</span><span class="wd-banner-go" aria-hidden="true">›</span>`;
  el.classList.remove("hidden");
}

function setupWeddingBanner() {
  document.getElementById("weddingBanner").addEventListener("click", () => {
    setWeddingSegment("events");
    switchView("wedding");
  });
}

// ── 월 이동 ───────────────────────────────────────────────────

function setupMonthNav() {
  document.getElementById("prevMonth").addEventListener("click", () => changeMonth(-1));
  document.getElementById("nextMonth").addEventListener("click", () => changeMonth(+1));
  // 월 라벨 클릭 → 이번 달로 복귀
  document.getElementById("currentMonthLabel").addEventListener("click", () => {
    const now = new Date();
    setMonth(now.getFullYear(), now.getMonth() + 1);
  });
}

async function changeMonth(delta) {
  state.currentMonth += delta;
  if (state.currentMonth < 1)  { state.currentMonth = 12; state.currentYear--; }
  if (state.currentMonth > 12) { state.currentMonth = 1;  state.currentYear++; }
  pendingEntrance = Math.sign(delta); // 넘긴 방향에서 새 달이 밀려 들어온다 (iOS 달력)
  updateMonthLabel(Math.sign(delta));
  await loadAllData();
}

export async function setMonth(year, month) {
  if (year === state.currentYear && month === state.currentMonth) return;
  const dir = Math.sign((year * 12 + month) - (state.currentYear * 12 + state.currentMonth));
  state.currentYear  = year;
  state.currentMonth = month;
  pendingEntrance = dir;
  updateMonthLabel(dir);
  await loadAllData();
}

function updateMonthLabel(dir = 0) {
  const label = document.getElementById("currentMonthLabel");
  label.textContent = `${state.currentYear}년 ${state.currentMonth}월`;
  slideLabel(label, dir);
}

// ── 뷰 전환 ───────────────────────────────────────────────────

function setupViewNav() {
  const allNavBtns = document.querySelectorAll("[data-view]");

  allNavBtns.forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });
}

// 스크롤하는 상자는 데스크톱에서는 .view-container, 휴대폰에서는 .main-content다 (style.css)
function scrollToTop() {
  document.querySelectorAll(".main-content, .view-container").forEach(el => { el.scrollTop = 0; });
}

function switchView(view) {
  state.currentView = view;
  // 새 화면은 맨 위부터 — 예전에는 긴 목록 아래쪽에서 탭을 옮기면 옮긴 화면도 중간부터 보였다
  scrollToTop();
  // 결혼 탭은 월 로드와 무관하게 따로 읽으므로, 들어올 때마다 최신본을 다시 받게 표시
  if (view === "wedding") markWeddingStale();

  // 뷰 컨테이너 전환
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.getElementById(`view-${view}`).classList.add("active");

  // 사이드바 / 모바일 탭 활성화 상태
  document.querySelectorAll("[data-view]").forEach(b => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); // 화면 낭독기에 현재 탭 알림
  });

  pendingEntrance = 0; // 새 화면의 카드·행이 차례로 떠오른다
  renderAll();
}

// ── 입력한 창 닫힘 확인 ───────────────────────────────────────
// 배경 누르기·Esc·시트 끌어내리기처럼 실수로 닫히기 쉬운 경로에서, 입력한 내용이 있으면 먼저 묻는다.
// (X 버튼과 저장·삭제 뒤의 닫힘은 묻지 않는다 — motion.js의 설명 참고)
let discardAsking = false;
async function confirmDiscard(overlay) {
  if (discardAsking) return;
  discardAsking = true;
  try {
    const ok = await showConfirm("입력한 내용을 버리고 닫을까요?", { confirmText: "버리기", cancelText: "계속 입력" });
    if (ok) overlay.querySelector(".modal-close")?.click();
  } finally {
    discardAsking = false;
  }
}

// ── 전역 키보드 (접근성) ──────────────────────────────────────

function setupGlobalKeys() {
  document.addEventListener("keydown", e => {
    // Esc → 열려 있는 모달 닫기 (확인 다이얼로그는 utils.js에서 자체 처리)
    if (e.key === "Escape" && !document.querySelector(".confirm-overlay:not(.is-closing)")) {
      const open = document.querySelector(".modal-overlay:not(.hidden):not(.is-closing)");
      // 입력한 내용이 있으면 버릴지 먼저 묻는다 (motion.setupOverlayGuard)
      if (open && isOverlayDirty(open)) { confirmDiscard(open); return; }
      // 각 모달의 닫기 버튼을 눌러 모달별 정리 로직(초기화 등)을 그대로 태운다
      open?.querySelector(".modal-close")?.click();
      return;
    }
    // Tab — 열린 창 안에서만 돈다 (뒤에 가려진 화면으로 빠져나가지 않게)
    if (e.key === "Tab") {
      const open = [...document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing)")].pop();
      if (open) {
        const items = [...open.querySelectorAll("button, input:not([type=hidden]), select, textarea, a[href], [tabindex='0']")]
          .filter(el => !el.disabled && el.offsetParent !== null);
        if (items.length) {
          const first = items[0], last = items[items.length - 1];
          if (!open.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
          else if (e.shiftKey && (document.activeElement === first || document.activeElement === open.querySelector(".modal"))) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      return;
    }
    // role="button"인 div/행을 Enter·Space로 활성화 (키보드 접근성)
    if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLElement
        && e.target.getAttribute("role") === "button") {
      e.preventDefault();
      e.target.click();
    }
  });
}

// ── 모바일 사이드바 토글 ──────────────────────────────────────

function setupMobileMenu() {
  const sidebar = document.querySelector(".sidebar");
  // 서랍도 뒤로가기로 닫힌다 (motion.layerOpened/layerClosed)
  const setDrawer = open => {
    if (sidebar.classList.contains("open") === open) return;
    sidebar.classList.toggle("open", open);
    if (open) layerOpened(); else layerClosed();
  };

  document.getElementById("mobileMenuBtn").addEventListener("click", () => setDrawer(!sidebar.classList.contains("open")));

  // 서랍 안의 항목을 누르면 닫기
  sidebar.addEventListener("click", () => {
    if (window.innerWidth <= 768) setDrawer(false);
  });
  // 서랍 밖(어두운 막)을 누르면 닫기
  document.getElementById("sidebarScrim").addEventListener("click", () => setDrawer(false));

  // 뒤로가기 → 열린 창을 닫는다. 열린 창이 없으면 서랍을 닫는다
  setupBackToClose(() => {
    const wasOpen = sidebar.classList.contains("open");
    sidebar.classList.remove("open");
    return wasOpen;
  });
}

// ── CSV 내보내기 ──────────────────────────────────────────────
// 전체 기간 거래를 CSV로 다운로드 (엑셀 호환 UTF-8 BOM).

async function exportAllCsv() {
  if (!state.currentUser) return;
  let txs;
  try {
    txs = await fetchAllTransactions();
  } catch (err) {
    console.error("내보내기 조회 실패:", err);
    showToast("내역을 불러오지 못해 내보내지 못했어요");
    return;
  }
  if (!txs.length) { showToast("내보낼 내역이 없습니다"); return; }

  const rows = [["날짜", "이름", "금액", "구분", "카테고리", "고정/변동", "메모", "작성자"]];
  txs.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach(t => rows.push([
    t.date,
    t.name,
    t.amount,
    t.type === "income" ? "수입" : "지출",
    getCategoryInfo(t.category, t.type).name,
    t.kind === "fixed" ? "고정" : "변동",
    t.memo ?? "",
    t.owner ?? "",
  ]));

  downloadCSV(`우리가계부_${todayStr()}.csv`, rows);
  showToast(`${txs.length}건을 내보냈습니다`);
}

// ── 라벨과 입력칸 연결 (접근성) ───────────────────────────────
// 모달의 라벨 31개 중 2개만 입력칸과 연결돼 있어, 화면 낭독기가 금액 칸을 이름 없이 읽었다.
// 같은 .form-row 안의 첫 입력칸에 연결한다 (라벨을 눌러도 그 칸에 포커스가 간다).
function linkFormLabels() {
  document.querySelectorAll(".form-row > label:not([for])").forEach(label => {
    const field = label.parentElement.querySelector("input:not([type=hidden]), select, textarea");
    if (field?.id) label.htmlFor = field.id;
  });
}

// ── 앱 부트스트랩 ─────────────────────────────────────────────

setupAuth();
setupThemeToggle();
setupSegmentThumbs(); // 세그먼트 컨트롤 슬라이딩 배경 (어느 화면이든 자동)
setupSheetDrag();     // 모바일 바텀시트 끌어서 닫기
setupTouchFeedback(); // 아이폰에서도 :active 눌림 효과가 보이도록
setupOverlayGuard(confirmDiscard); // 입력한 창을 배경 누르기·Esc·끌어내리기로 닫을 때 확인
document.getElementById("csvExportBtn").addEventListener("click", exportAllCsv);
document.getElementById("sideExportBtn").addEventListener("click", exportAllCsv); // 모바일 햄버거 메뉴
document.getElementById("addTxBtn").addEventListener("click", onAddClick);
document.getElementById("mobAddBtn").addEventListener("click", onAddClick);
setupTxModal();
setupFixedModal();
setupCsvModal();
setupBudgetModal();
setupWeddingModals();
setupWeddingImportModal();
setupWeddingFileModal();
setupCategoryDetailModal();
setupBackup();
setupAmountHints(); // 금액 입력칸 아래 읽기 표시 (3,500만원)
// 여기까지 왔으면 모든 모듈이 정상 로드됐다 — index.html의 "불러오지 못했어요" 안내를 끈다
linkFormLabels();
window.__appBooted = true;
document.getElementById("bootError")?.classList.add("hidden");
