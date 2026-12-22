// ================================================================
// js/snapshot.js — 마지막으로 본 이번 달 화면을 이 기기에 저장해 두고, 다음에 열 때 먼저 보여 준다
//
// 보여 주기 전용이다. 여기서 꺼낸 값으로 쓰기를 판단하지 않는다:
//  · state.transactionsYM을 비워 둔다 → 고정비 자동 기록(applyFixedItemsToMonth)이 저장본을 믿고 쓰지 않는다
//  · state.saved가 있는 동안 수정 창을 열지 않는다(blockedWhileSaved) → 옛 값으로 상대의 수정을 덮지 않는다
//
// Firestore의 기기 캐시(persistentLocalCache)를 쓰지 않은 이유: 열어 본 계약서 조각까지 기기에 쌓이고,
// 쓰기 직전 확인도 옛 사본으로 답할 수 있고, 며칠 전 오프라인에서 한 저장이 나중에 되살아난다.
//
// 결혼 예산·메모·서류는 담지 않는다. 로그아웃하면 지우고, 다른 계정이면 보여 주지 않는다.
// ================================================================

import { firebaseConfig } from "../firebase.js";
import state from "./state.js";
import { ymKey, showToast } from "./utils.js";

const VERSION = 1;
export const SNAPSHOT_KEY = `couple-budget-saved-${firebaseConfig.projectId}`; // 목업(projectId "mock")과 섞이지 않게

const viewedYM = () => ymKey(state.currentYear, state.currentMonth);
const thisYM   = () => { const d = new Date(); return ymKey(d.getFullYear(), d.getMonth() + 1); };

// 이번 달 화면(달력·목록·통계·고정비·요약·배너)을 그리는 데 쓰는 값
function contents() {
  const ym = viewedYM();
  return {
    transactions:  state.transactions,
    fixedItems:    state.fixedItems,
    budgetDefault: state.budgetDefault,
    budgetMonths:  state.budgetMonths,
    events:        state.wedding.events.filter(e => String(e.date ?? "").startsWith(ym)),
  };
}

/** 지금 화면에 보이는 내용의 서명 — 저장본과 서버본이 같으면 다시 그리지 않는다 (필드 순서는 무시) */
export function contentKey() {
  return JSON.stringify(contents(), (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v);
}

/** 이번 달을 서버본으로 다 그린 뒤 호출한다 (app.js renderSummary). accum: 이전 달까지의 누적 잔액 */
export function saveSnapshot(accum) {
  const ym = viewedYM();
  if (!state.currentUser?.email || state.saved || ym !== thisYM() || state.transactionsYM !== ym) return;
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
      v: VERSION, email: state.currentUser.email, ym, at: Date.now(), accum, ...contents(),
    }));
  } catch { /* 저장소가 막혔거나 가득 참 — 다음에 열 때 예전처럼 기다린다 */ }
}

export function clearSnapshot() {
  try { localStorage.removeItem(SNAPSHOT_KEY); } catch { /* 저장소가 막혀 있으면 저장된 것도 없다 */ }
}

/** 저장본을 state에 넣는다. 내 것이 아니거나 보고 있는 달이 아니면 false */
export function applySnapshot() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SNAPSHOT_KEY)); } catch { /* 막혔거나 깨진 값 */ }
  if (!s) return false;
  const usable = s.v === VERSION && s.email === state.currentUser?.email && s.ym === thisYM()
    && [s.transactions, s.fixedItems, s.events].every(Array.isArray);
  if (!usable) { clearSnapshot(); return false; } // 다른 계정·지난달·예전 형식
  if (s.ym !== viewedYM()) return false;

  state.transactions   = s.transactions;
  state.transactionsYM = null; // 서버에서 읽은 목록이 아니다
  state.fixedItems     = s.fixedItems;
  state.budgetDefault  = s.budgetDefault ?? null;
  state.budgetMonths   = s.budgetMonths ?? {};
  state.budget         = state.budgetMonths[s.ym] ?? state.budgetDefault;
  state.wedding.events = s.events;
  state.saved = { at: Number(s.at) || 0, accum: typeof s.accum === "number" ? s.accum : null };
  return true;
}

/** 수정 창을 여는 곳에서 먼저 부른다 — 저장해 둔 화면이면 알리고 true */
export function blockedWhileSaved() {
  if (!state.saved) return false;
  showToast("최신 내용을 불러온 뒤에 수정할 수 있어요");
  return true;
}
