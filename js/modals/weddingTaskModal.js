// ================================================================
// js/modals/weddingTaskModal.js — 결혼 할 일 창 (체크리스트)
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, showConfirm, runWrite } from "../utils.js";
import { WEDDING_PERIODS } from "../constants.js";
import { saveWeddingTask, deleteWeddingTask, fetchWeddingTasks } from "../weddingDb.js";
import { renderWeddingView } from "../views/wedding.js";

let editingTaskId = null;
let openSeq       = 0;
const isOpenNow = () => { const el = document.getElementById("weddingTaskModal"); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };

export function openWeddingTaskModal(task) {
  openSeq++;
  editingTaskId = task?.id ?? null;

  document.getElementById("wdTaskModalTitle").textContent = task ? "할 일 수정" : "할 일 추가";
  document.getElementById("wdTaskDelete").classList.toggle("hidden", !task);
  document.getElementById("wdTaskId").value    = task?.id ?? "";
  document.getElementById("wdTaskTitle").value = task?.title ?? "";

  const sel = document.getElementById("wdTaskPeriod");
  sel.innerHTML = WEDDING_PERIODS.map(p => `<option value="${p.id}">${p.label}</option>`).join("");
  sel.value = task?.period ?? WEDDING_PERIODS[0].id;

  document.getElementById("wdTaskMemo").value = task?.memo ?? "";
  openOverlay(document.getElementById("weddingTaskModal"));
}

function closeTask() {
  closeOverlay(document.getElementById("weddingTaskModal"));
}

export function setupWeddingTaskModal() {
  document.getElementById("wdTaskClose").addEventListener("click", closeTask);
  document.getElementById("weddingTaskModal").addEventListener("click", e => {
    if (e.target.id === "weddingTaskModal") closeTask();
  });

  // 할 일 저장
  document.getElementById("wdTaskSave").addEventListener("click", async e => {
    const id = editingTaskId, seq = openSeq;
    const title = document.getElementById("wdTaskTitle").value.trim();
    if (!title) { showToast("할 일을 입력하세요"); return; }

    const data = {
      title,
      period: document.getElementById("wdTaskPeriod").value,
      memo:   document.getElementById("wdTaskMemo").value,
    };
    if (!id) {
      data.done  = false;
      data.order = 1000 + state.wedding.tasks.length; // 직접 추가한 항목은 템플릿 뒤에
    }

    if (!(await runWrite(e.currentTarget, () => saveWeddingTask(data, id)))) return;
    if (seq === openSeq && isOpenNow()) closeTask();
    showToast(id ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingTasks();
    animateNextRender();
    renderWeddingView();
  });

  // 할 일 삭제
  document.getElementById("wdTaskDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const id = editingTaskId, seq = openSeq;
    if (!id) return;
    if (!(await showConfirm("이 할 일을 삭제할까요?", { confirmText: "삭제" }))) return;
    if (seq !== openSeq || !isOpenNow()) return;
    if (!(await runWrite(btn, () => deleteWeddingTask(id), "삭제"))) return;
    closeTask();
    showToast("삭제되었습니다");
    await fetchWeddingTasks();
    animateNextRender();
    renderWeddingView();
  });
}
