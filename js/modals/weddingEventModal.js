// ================================================================
// js/modals/weddingEventModal.js — 결혼 일정 창
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, showConfirm, escapeHtml, todayStr, runWrite } from "../utils.js";
import { saveWeddingEvent, deleteWeddingEvent, fetchWeddingEvents } from "../weddingDb.js";
import { renderWeddingView } from "../views/wedding.js";

let editingEventId = null;
let editingEvent   = null; // 연 시점의 일정 — 연결한 예산 항목(itemId)이 원래 있었는지 본다
let openSeq        = 0;    // 창을 열 때마다 +1 — 확인 창 대기 후 대상이 바뀌었으면 중단
const isOpenNow = () => { const el = document.getElementById("weddingEventModal"); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };

// prefillDate: 미니 달력에서 날짜를 눌러 추가할 때 미리 채울 날짜
export function openWeddingEventModal(event, prefillDate = null) {
  openSeq++;
  editingEventId = event?.id ?? null;
  editingEvent   = event ?? null;

  // 연결할 예산 항목 — 지워진 항목에 연결돼 있던 일정은 선택지로 남겨, 다른 내용만 수정할 때 조용히 끊지 않는다
  const linkSel = document.getElementById("wdEventItem");
  const known = !event?.itemId || state.wedding.items.some(it => it.id === event.itemId);
  linkSel.innerHTML = `<option value="">연결 안 함</option>`
    + state.wedding.items.map(it => `<option value="${escapeHtml(it.id)}">${escapeHtml(it.name)}</option>`).join("")
    + (known ? "" : `<option value="${escapeHtml(event.itemId)}">(지워진 항목)</option>`);
  linkSel.value = event?.itemId ?? "";

  document.getElementById("wdEventModalTitle").textContent = event ? "일정 수정" : "일정 추가";
  document.getElementById("wdEventDelete").classList.toggle("hidden", !event);
  document.getElementById("wdEventId").value    = event?.id ?? "";
  document.getElementById("wdEventTitle").value = event?.title ?? "";
  document.getElementById("wdEventDate").value  = event?.date ?? prefillDate ?? todayStr();
  document.getElementById("wdEventTime").value  = event?.time ?? "";
  document.getElementById("wdEventMemo").value  = event?.memo ?? "";
  openOverlay(document.getElementById("weddingEventModal"));
}

function closeEvent() {
  closeOverlay(document.getElementById("weddingEventModal"));
}

export function setupWeddingEventModal() {
  document.getElementById("wdEventClose").addEventListener("click", closeEvent);
  document.getElementById("weddingEventModal").addEventListener("click", e => {
    if (e.target.id === "weddingEventModal") closeEvent();
  });

  // 일정 저장
  document.getElementById("wdEventSave").addEventListener("click", async e => {
    const id = editingEventId, orig = editingEvent, seq = openSeq;
    const title = document.getElementById("wdEventTitle").value.trim();
    const date  = document.getElementById("wdEventDate").value;
    if (!title) { showToast("일정을 입력하세요"); return; }
    if (!date)  { showToast("날짜를 선택하세요"); return; }

    const data = {
      title,
      date,
      time: document.getElementById("wdEventTime").value || null,
      memo: document.getElementById("wdEventMemo").value,
    };
    const itemId = document.getElementById("wdEventItem").value;
    if (itemId) data.itemId = itemId;
    else if (orig && "itemId" in orig) data.itemId = null;

    if (!(await runWrite(e.currentTarget, () => saveWeddingEvent(data, id)))) return;
    if (seq === openSeq && isOpenNow()) closeEvent();
    showToast(id ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingEvents();
    animateNextRender();
    renderWeddingView();
  });

  // 일정 삭제
  document.getElementById("wdEventDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const id = editingEventId, seq = openSeq;
    if (!id) return;
    if (!(await showConfirm("이 일정을 삭제할까요?", { confirmText: "삭제" }))) return;
    if (seq !== openSeq || !isOpenNow()) return;
    if (!(await runWrite(btn, () => deleteWeddingEvent(id), "삭제"))) return;
    closeEvent();
    showToast("삭제되었습니다");
    await fetchWeddingEvents();
    animateNextRender();
    renderWeddingView();
  });
}
