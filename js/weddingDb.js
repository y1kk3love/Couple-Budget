// ================================================================
// js/weddingDb.js — 결혼 준비 탭 Firestore 읽기/쓰기
// 기존 db.js와 분리 — 월 스코프·집계 캐시와 무관한 독립 장부.
// fetch는 rules 미게시 시에도 앱이 죽지 않도록 오류를 삼키고
// state.wedding.loadError로 표시한다 (budget_plans와 같은 전략).
// ================================================================

import { db } from "../firebase.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, getDoc, setDoc, writeBatch, Bytes
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import state from "./state.js";
import { readDocs, readDoc } from "./reads.js";
import { WEDDING_PERIODS, WEDDING_CHECKLIST_TEMPLATE } from "./constants.js";
import { checkFile, safeMime, splitBytes, joinBytes, chunkId, fileFromDoc, sortFiles } from "./weddingFileCalc.js";

// ── 설정 (settings/wedding) ───────────────────────────────────

// apply*: 스냅샷 → state 반영. 조회(fetch*)와 실시간 리스너(sync.js)가 같은 정렬·변환을 쓰도록 분리
export function applyWeddingConfig(data) {
  state.wedding.config = data ?? null;
}

export async function fetchWeddingConfig() {
  try {
    const snap = await readDoc(doc(db, "settings", "wedding"));
    applyWeddingConfig(snap.exists() ? snap.data() : null);
  } catch { state.wedding.loadError = true; }
}

// 메모 최신본 — 저장 직전 상대의 수정 여부 확인용 (오류는 호출부로 던진다)
export async function readWeddingMemo() {
  const snap = await readDoc(doc(db, "settings", "wedding"));
  return snap.exists() ? (snap.data().memo ?? "") : "";
}

export async function saveWeddingConfig(data) {
  await setDoc(doc(db, "settings", "wedding"), data, { merge: true });
  state.wedding.config = { ...(state.wedding.config ?? {}), ...data };
}

// ── 예산 항목 (wedding_items) ─────────────────────────────────

export function applyWeddingItemDocs(docs) {
  state.wedding.items = docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function fetchWeddingItems() {
  try {
    applyWeddingItemDocs((await readDocs(collection(db, "wedding_items"), "wedding_items")).docs);
  } catch { state.wedding.loadError = true; }
}

// 항목 하나의 최신본 — 저장 직전 상대의 수정 여부 확인용 (없으면 null, 오류는 호출부로)
export async function readWeddingItem(id) {
  const snap = await readDoc(doc(db, "wedding_items", id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function saveWeddingItem(data, id = null) {
  if (id) await updateDoc(doc(db, "wedding_items", id), data);
  else    await addDoc(collection(db, "wedding_items"), data);
}

export async function deleteWeddingItem(id) {
  await deleteDoc(doc(db, "wedding_items", id));
}

// 드래그 정렬 결과 저장 — DOM 순서(orderedIds)대로 order를 다시 매기되,
// 실제로 바뀐 항목만 batch에 담아 커밋한다.
export async function saveWeddingItemOrders(orderedIds) {
  const batch = writeBatch(db);
  let changed = 0;
  orderedIds.forEach((id, i) => {
    const item = state.wedding.items.find(x => x.id === id);
    if (item && (item.order ?? 0) !== i) {
      batch.update(doc(db, "wedding_items", id), { order: i });
      changed++;
    }
  });
  if (changed) await batch.commit();
}

// ── 체크리스트 (wedding_tasks) ────────────────────────────────

const periodOrder = id => WEDDING_PERIODS.findIndex(p => p.id === id);

export function applyWeddingTaskDocs(docs) {
  state.wedding.tasks = docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) =>
      (periodOrder(a.period) - periodOrder(b.period)) || ((a.order ?? 0) - (b.order ?? 0)));
}

export async function fetchWeddingTasks() {
  try {
    applyWeddingTaskDocs((await readDocs(collection(db, "wedding_tasks"), "wedding_tasks")).docs);
  } catch { state.wedding.loadError = true; }
}

export async function saveWeddingTask(data, id = null) {
  if (id) await updateDoc(doc(db, "wedding_tasks", id), data);
  else    await addDoc(collection(db, "wedding_tasks"), data);
}

export async function deleteWeddingTask(id) {
  await deleteDoc(doc(db, "wedding_tasks", id));
}

export async function toggleWeddingTask(id, done) {
  await updateDoc(doc(db, "wedding_tasks", id), { done });
}

// 표준 템플릿 시딩 — 문서 ID 고정(tpl_n) + setDoc → 두 명이 동시에 눌러도 중복 없음.
// 버튼은 빈 목록일 때만 보이지만 화면의 목록이 오래됐을 수 있다 — 그 사이 상대가 불러와
// 체크해 둔 항목을 done:false로 되돌리지 않도록, 서버에 할 일이 하나라도 있으면 쓰지 않는다.
// 반환: 실제로 불러왔으면 true, 이미 있어서 건너뛰었으면 false
export async function seedWeddingChecklist() {
  const existing = await readDocs(collection(db, "wedding_tasks")); // 오프라인이면 여기서 실패한다 — 빈 목록으로 알고 쓰지 않는다
  if (!existing.empty) return false;
  await Promise.all(WEDDING_CHECKLIST_TEMPLATE.map((t, i) =>
    setDoc(doc(db, "wedding_tasks", `tpl_${i}`),
      { title: t.title, period: t.period, done: false, memo: "", order: i })
  ));
  return true;
}

// ── 업체 후보 (wedding_vendors) ───────────────────────────────

export function applyWeddingVendorDocs(docs) {
  state.wedding.vendors = docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.category ?? "").localeCompare(b.category ?? "") || (a.name ?? "").localeCompare(b.name ?? "", "ko"));
}

export async function fetchWeddingVendors() {
  try {
    applyWeddingVendorDocs((await readDocs(collection(db, "wedding_vendors"), "wedding_vendors")).docs);
  } catch { state.wedding.loadError = true; }
}

// 신규 저장 시 생성된 문서 ID를 반환한다 (확정 → 예산 항목 연결에 필요)
export async function saveWeddingVendor(data, id = null) {
  if (id) { await updateDoc(doc(db, "wedding_vendors", id), data); return id; }
  const ref = await addDoc(collection(db, "wedding_vendors"), data);
  return ref.id;
}

export async function deleteWeddingVendor(id) {
  await deleteDoc(doc(db, "wedding_vendors", id));
}

// ── 일정 (wedding_events) ─────────────────────────────────────
// 체촌·옷 픽업 같은 날짜 확정 약속. 메인 화면 배너·달력 마커에도 쓰여서
// 다른 결혼 데이터와 달리 로그인 시 1회 미리 로드된다 (app.js initApp).

export function applyWeddingEventDocs(docs) {
  state.wedding.events = docs
    .map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

export async function fetchWeddingEvents() {
  try {
    applyWeddingEventDocs((await readDocs(collection(db, "wedding_events"), "wedding_events")).docs);
  } catch { state.wedding.loadError = true; }
}

export async function saveWeddingEvent(data, id = null) {
  if (id) await updateDoc(doc(db, "wedding_events", id), data);
  else    await addDoc(collection(db, "wedding_events"), data);
}

export async function deleteWeddingEvent(id) {
  await deleteDoc(doc(db, "wedding_events", id));
}

// ── 서류 — 계약서 사진·PDF (js/weddingFileCalc.js, views/weddingFiles.js) ──
// 파일 전용 저장소(Firebase Storage)는 카드 등록이 필요한 요금제에서만 쓸 수 있어, 파일을 조각으로 나눠
// Firestore 문서에 담는다. 보안 규칙을 고치지 않으려고 이미 허용돼 있는 두 곳을 쓴다:
//  · 정보(이름·크기·조각 수…) → wedding_guests/file_<id>   (kind: "file"). 화면에서 내려간 하객 목록의 자리다 —
//    거기 남아 있을 수 있는 예전 문서는 kind가 없어 서류로 읽히지 않고, 이 코드가 건드리지도 않는다.
//  · 내용 조각              → settings/wfile_<fileId>_<n> (kind: "wfile", data: Bytes).
//    settings는 budget·wedding 두 문서만 이름으로 읽고 컬렉션 전체를 읽는 곳이 없어서, 조각이 로그인·실시간
//    동기화·백업 때 함께 내려받아지지 않는다. ⚠ settings 컬렉션 전체를 읽는 코드를 만들지 말 것.
// 실시간 리스너는 두지 않는다 — 탭에 다시 들어올 때 목록을 새로 읽는다.

const FILES_COL = "wedding_guests";
const CHUNKS_COL = "settings";

export function applyWeddingFileDocs(docs) {
  state.wedding.files = sortFiles(docs.map(d => fileFromDoc(d.id, d.data())).filter(Boolean));
  state.wedding.filesError = false;
}

export async function fetchWeddingFiles() {
  try {
    const snap = await readDocs(collection(db, FILES_COL), FILES_COL);
    applyWeddingFileDocs(snap.docs);
  } catch (err) {
    // 서류 칸만 비운다 — 이 컬렉션을 읽지 못해도 결혼 탭의 다른 칸은 그대로 쓴다
    console.warn("서류 목록을 읽지 못했습니다", err?.code ?? err);
    state.wedding.files = [];
    state.wedding.filesError = err?.code || "unknown"; // 화면이 원인에 맞는 안내를 고른다
    return;
  }
}

// 올리기 — 조각을 차례로 쓰고(문서 하나씩: 한 번의 요청은 10MiB까지), 마지막에 정보 문서를 쓴다.
// 정보 문서가 있어야 목록에 보이므로, 도중에 실패한 파일은 보이지 않는다. 그때 이미 쓴 조각은 치운다.
// onProgress(done, total): 조각 하나를 쓸 때마다.
export async function uploadWeddingFile({ bytes, name, mime, itemId, memo, owner }, onProgress) {
  const type = safeMime(mime, name);
  const bad = checkFile({ size: bytes.length, type, name });
  if (bad) throw new Error(bad);

  const id = "file_" + doc(collection(db, FILES_COL)).id; // 새 ID — 기존 문서와 겹치지 않는다
  const parts = splitBytes(bytes);
  const written = [];
  try {
    for (let i = 0; i < parts.length; i++) {
      const ref = doc(db, CHUNKS_COL, chunkId(id, i));
      await setDoc(ref, { kind: "wfile", fileId: id, i, data: Bytes.fromUint8Array(parts[i]) });
      written.push(ref);
      onProgress?.(i + 1, parts.length);
    }
    const meta = { kind: "file", name, mime: type, size: bytes.length, chunks: parts.length, owner: owner ?? null, createdAt: new Date().toISOString() };
    if (itemId) meta.itemId = itemId;
    if (memo) meta.memo = memo;
    await setDoc(doc(db, FILES_COL, id), meta);
    return fileFromDoc(id, meta);
  } catch (err) {
    // 뒷정리는 기다리지 않는다 — 연결이 끊긴 상태면 삭제도 끝나지 않아 실패 안내가 뜨지 않는다
    Promise.all(written.map(ref => deleteDoc(ref))).catch(() => { /* 남은 조각은 보이지 않고 자리만 차지한다 */ });
    throw err;
  }
}

// 내용 읽기 — 조각을 ID로 바로 읽어 순서대로 잇는다. 하나라도 없으면 깨진 파일을 주지 않고 실패한다.
export async function readWeddingFileBytes(file) {
  const snaps = await Promise.all(
    Array.from({ length: file.chunks }, (_, i) => readDoc(doc(db, CHUNKS_COL, chunkId(file.id, i)))));
  const parts = snaps.map(s => (s.exists() ? s.data().data : null));
  if (parts.some(p => !p || typeof p.toUint8Array !== "function")) {
    const err = new Error("파일 내용 일부를 찾지 못했어요");
    err.code = "file-incomplete";
    throw err;
  }
  return joinBytes(parts.map(p => p.toUint8Array()));
}

// 이름·연결 항목·메모 고치기 — 넘긴 필드만 바꾼다 (내용 조각과 올린 사람·날짜는 그대로)
export async function updateWeddingFile(id, patch) {
  await updateDoc(doc(db, FILES_COL, id), patch);
}

// 지우기 — 그 파일의 정보와 조각만, 한 번에(전부 지워지거나 전부 남는다)
export async function deleteWeddingFile(file) {
  const batch = writeBatch(db);
  batch.delete(doc(db, FILES_COL, file.id));
  for (let i = 0; i < file.chunks; i++) batch.delete(doc(db, CHUNKS_COL, chunkId(file.id, i)));
  await batch.commit();
}

// ── 파생 합계·상태·정산 계산 — js/weddingCalc.js (순수 함수) ──
export {
  itemSpent, paymentSettled, itemSettled, weddingTotals,
  paymentSplit, defaultSplit, splitWithShare, splitWithPaid, applySplit, splitTotals, splitStatus,
  itemStatus, autoItemStatus, settleSummary, settleText, settleShare
} from "./weddingCalc.js";

// ── 다른 곳에서 정리한 자료 가져오기 (js/weddingImport.js, weddingImportModal.js) ──

// 지금 서버에 있는 결혼 데이터 전체 — 가져올 자료와 대조하는 용도. state를 건드리지 않고,
// 읽지 못하면 던진다(모르는 채로 쓰면 중복이 생긴다).
export async function readWeddingAll() {
  const [items, tasks, vendors, events, cfg] = await Promise.all([
    readDocs(collection(db, "wedding_items")),
    readDocs(collection(db, "wedding_tasks")),
    readDocs(collection(db, "wedding_vendors")),
    readDocs(collection(db, "wedding_events")),
    readDoc(doc(db, "settings", "wedding")),
  ]);
  const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return {
    items: rows(items), tasks: rows(tasks), vendors: rows(vendors), events: rows(events),
    config: cfg.exists() ? cfg.data() : null,
  };
}

// 가져오기 실행 — ops: [{ col, id, data, merge? }]. Firestore writeBatch 상한(500) 여유를 두고 450건씩 분할 커밋한다.
// 새 문서만 만든다(호출부가 직전에 다시 읽어 이미 있는 ID를 뺀다). merge는 settings/wedding에 빈 필드를 채울 때만.
export async function writeWeddingImport(ops) {
  if (!ops.length) return;
  const CHUNK = 450;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + CHUNK)) {
      if (op.merge) batch.set(doc(db, op.col, op.id), op.data, { merge: true });
      else          batch.set(doc(db, op.col, op.id), op.data);
    }
    await batch.commit();
  }
}
