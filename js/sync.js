// ================================================================
// js/sync.js — 실시간 동기화 (상대가 다른 기기에서 바꾼 내용을 새로고침 없이 반영)
// 로그인 동안 Firestore 리스너를 걸어 state를 최신으로 유지하고, 상대의 변경이면
// 화면을 다시 그린다. 내 쓰기의 즉시 반영 이벤트(hasPendingWrites)는 다시 그리지 않는다 —
// 내 저장 흐름이 스스로 재조회·렌더하기 때문.
// 리스너가 실패해도(rules 미게시 등) 그 데이터만 실시간 반영이 멈추고 조회 방식은 그대로 동작한다.
// ================================================================

import { db } from "../firebase.js";
import { onSnapshot, collection, doc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import state from "./state.js";
import {
  watchTransactions, unwatchTransactions,
  applyFixedItemDocs, applyBudgetDoc, applyBudgetPlanDocs,
  applyFixedItemsToMonth, fetchTransactions
} from "./db.js";
import {
  applyWeddingConfig, applyWeddingItemDocs, applyWeddingTaskDocs,
  applyWeddingVendorDocs, applyWeddingEventDocs, applyWeddingFileDocs
} from "./weddingDb.js";
import { markSynced, clearSynced } from "./reads.js";
import { renderRemoteChange, retryFailedLoad } from "./app.js";

let unsubs = [];
let renderTimer = null;
let pendingIds = new Set(); // 이번에 모은 상대의 변경 문서 ID — 다시 그린 뒤 그 행을 반짝인다

// 여러 리스너가 한꺼번에 알려도 한 번만 그리도록 잠깐 모았다가 렌더
function scheduleRender(ids = []) {
  for (const id of ids) pendingIds.add(id);
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const changed = pendingIds;
    pendingIds = new Set();
    renderRemoteChange(changed);
  }, 120);
}

// 컬렉션 스냅샷에서 추가·수정된 문서 ID (문서 하나를 구독하는 설정 스냅샷엔 없다)
const changedIds = snap => typeof snap.docChanges === "function"
  ? snap.docChanges().filter(c => c.type !== "removed").map(c => c.doc.id)
  : [];

// ref를 구독해 apply로 state에 반영. 첫 스냅샷(이미 조회한 내용)과 내 쓰기는 다시 그리지 않는다.
// afterRemote: 상대의 변경을 반영한 뒤 렌더 전에 할 추가 작업
function listen(ref, apply, afterRemote = null) {
  let first = true;
  let lastData = null; // 문서 하나를 구독할 때 직전 내용 (컬렉션은 docChanges로 안다)
  const unsub = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
    // 서버에서 확인되지 않은 첫 스냅샷은 비어 있거나 일부일 수 있다 (오프라인) — 있던 내용을 지우지 않게 서버본을 기다린다
    if (first && snap.metadata.fromCache) return;
    const isCol = typeof snap.docChanges === "function";
    const data  = isCol ? null : JSON.stringify(snap.data() ?? null);
    const same  = isCol ? !snap.docChanges().length : data === lastData;
    lastData = data;
    if (first) {
      first = false;
      markSynced(ref.path);
      apply(snap);
      return;
    }
    if (same) return; // 저장 확인 같은 상태만 바뀜
    apply(snap);
    if (snap.metadata.hasPendingWrites) return;
    const ids = changedIds(snap);
    if (afterRemote) afterRemote().catch(err => console.warn("실시간 반영 후처리 실패:", err)).finally(() => scheduleRender(ids));
    else scheduleRender(ids);
  }, err => {
    clearSynced(ref.path);
    console.warn("실시간 동기화 중단:", ref.path, err.code ?? err);
  });
  unsubs.push(unsub);
}

// 로그인 시 1회 (initApp). 이미 동작 중이면 무시
export function startSync() {
  if (unsubs.length) return;

  watchTransactions(scheduleRender, retryFailedLoad);
  unsubs.push(unwatchTransactions);

  // 상대가 고정비를 추가·수정하면 보고 있는 달에도 바로 반영되도록 적용 후 목록 갱신
  listen(collection(db, "fixed_items"), snap => applyFixedItemDocs(snap.docs), async () => {
    await applyFixedItemsToMonth(state.currentYear, state.currentMonth);
    await fetchTransactions();
  });
  listen(doc(db, "settings", "budget"), snap => applyBudgetDoc(snap.exists() ? snap.data() : {}));
  listen(collection(db, "budget_plans"), snap => applyBudgetPlanDocs(snap.docs));

  listen(doc(db, "settings", "wedding"), snap => applyWeddingConfig(snap.exists() ? snap.data() : null));
  listen(collection(db, "wedding_items"),   snap => applyWeddingItemDocs(snap.docs));
  listen(collection(db, "wedding_tasks"),   snap => applyWeddingTaskDocs(snap.docs));
  listen(collection(db, "wedding_vendors"), snap => applyWeddingVendorDocs(snap.docs));
  listen(collection(db, "wedding_events"),  snap => applyWeddingEventDocs(snap.docs));
  listen(collection(db, "wedding_guests"),  snap => applyWeddingFileDocs(snap.docs));
}

// 로그아웃 시 (auth.js) — 다음 로그인 때 다시 건다
export function stopSync() {
  unsubs.forEach(u => u());
  unsubs = [];
  clearSynced();
  clearTimeout(renderTimer);
  pendingIds = new Set();
}
