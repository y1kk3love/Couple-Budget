// ================================================================
// js/modals/fixedModal.js — 고정비 추가 / 수정 모달
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, showConfirm, setupAmountPresets, runWrite } from "../utils.js";
import { CATEGORIES } from "../constants.js";
import {
  saveFixedItem, deleteFixedItem, fetchFixedItems, updateFixedItem,
  applyFixedItemsToMonth, fetchTransactions
} from "../db.js";
import { renderAll } from "../app.js";
import { blockedWhileSaved } from "../snapshot.js";

// ── 열기 ──────────────────────────────────────────────────────

export function openFixedEditModal(id) {
  if (blockedWhileSaved()) return;
  const item = id ? state.fixedItems.find(f => f.id === id) : null;

  document.getElementById("fixedEditTitle").textContent = id ? "고정비 수정" : "고정비 추가";
  document.getElementById("fixedDeleteBtn").classList.toggle("hidden", !id);
  document.getElementById("fixedEditId").value     = id ?? "";
  document.getElementById("fixedEditName").value   = item?.name   ?? "";
  document.getElementById("fixedEditAmount").value = item?.amount ?? "";

  // 시작 연월 — 기존 항목은 저장된 값, 신규는 이번 달로 기본값
  const defaultStart = `${state.currentYear}-${String(state.currentMonth).padStart(2, "0")}`;
  const savedStart   = item?.startYear && item?.startMonth
    ? `${item.startYear}-${String(item.startMonth).padStart(2, "0")}`
    : defaultStart;
  document.getElementById("fixedEditStart").value = savedStart;
  document.getElementById("fixedEditDay").value   = item?.day ?? 1;

  const type = item?.type ?? "expense";
  setFixedType(type);
  populateFixedCategorySelect(type);
  if (item) document.getElementById("fixedEditCategory").value = item.category;

  openOverlay(document.getElementById("fixedEditModal"));
}

// ── 내부 헬퍼 ─────────────────────────────────────────────────

function setFixedType(type) {
  if (type === getFixedTypeOrNull()) return; // 같은 종류를 다시 눌러도 고른 카테고리를 지우지 않는다
  document.querySelectorAll("#fixedTypeToggle .kind-btn").forEach(b => {
    const on = b.dataset.kind === type;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on);
  });
  populateFixedCategorySelect(type);
}

const getFixedTypeOrNull = () => document.querySelector("#fixedTypeToggle .kind-btn.active")?.dataset.kind ?? null;

function getFixedType() {
  return document.querySelector("#fixedTypeToggle .kind-btn.active").dataset.kind;
}

function populateFixedCategorySelect(type) {
  const sel = document.getElementById("fixedEditCategory");
  sel.innerHTML = CATEGORIES[type]
    .map(c => `<option value="${c.id}">${c.name}</option>`)
    .join("");
}

function closeModal() {
  closeOverlay(document.getElementById("fixedEditModal"));
}

// ── 이벤트 바인딩 ─────────────────────────────────────────────

export function setupFixedModal() {
  // 금액 빠른 입력 버튼
  document.querySelectorAll('.amount-presets[data-target="fixedEditAmount"]').forEach(setupAmountPresets);

  // 지출/수입 타입 토글
  document.querySelectorAll("#fixedTypeToggle .kind-btn").forEach(b =>
    b.addEventListener("click", () => setFixedType(b.dataset.kind))
  );

  // 닫기
  document.getElementById("fixedEditClose").addEventListener("click", closeModal);
  document.getElementById("fixedEditModal").addEventListener("click", e => {
    if (e.target === document.getElementById("fixedEditModal")) closeModal();
  });

  // 저장
  document.getElementById("fixedSaveBtn").addEventListener("click", async e => {
    const id     = document.getElementById("fixedEditId").value || null;
    const name   = document.getElementById("fixedEditName").value.trim();
    const amount = parseInt(document.getElementById("fixedEditAmount").value);

    const startVal                = document.getElementById("fixedEditStart").value;
    const [startYear, startMonth] = startVal.split("-").map(Number);

    if (!name)                     { showToast("항목명을 입력하세요"); return; }
    if (!amount || amount <= 0)    { showToast("금액을 입력하세요"); return; }
    if (!startYear || !startMonth) { showToast("시작 월을 선택하세요"); return; }

    const day = parseInt(document.getElementById("fixedEditDay").value) || 1;

    const data = {
      name,
      amount,
      type:       getFixedType(),
      category:   document.getElementById("fixedEditCategory").value,
      startYear,
      startMonth,
      day:        Math.min(Math.max(day, 1), 31),
    };

    // 쓰기 성공 후에만 모달을 닫는다 — 실패 시 입력값을 보존하고 알린다
    // 수정 전 값 — 실제로 바뀐 항목만 이번 달 이후 기록에 반영하려고 넘긴다 (db.syncFixedItemTransactions)
    const prev = id ? state.fixedItems.find(f => f.id === id) ?? null : null;
    const ok = await runWrite(e.currentTarget, async () => {
      if (id) await updateFixedItem(id, data, prev); // 기록 반영 → 고정비 저장 순서 (db.updateFixedItem)
      else    await saveFixedItem(data);
    });
    if (!ok) return;

    closeModal();
    showToast(id ? "수정되었습니다" : "고정비가 추가되었습니다");
    await fetchFixedItems();
    // 저장 즉시 이번 달에 반영 — 예전에는 월 이동/새로고침 전까지 보이지 않았다
    await applyFixedItemsToMonth(state.currentYear, state.currentMonth);
    await fetchTransactions();
    animateNextRender(); // 새·바뀐 행이 제자리로 (다시 그리기 바로 앞에서만 유효)
    renderAll();
  });

  // 삭제
  document.getElementById("fixedDeleteBtn").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const id = document.getElementById("fixedEditId").value;
    if (!id) return;
    if (!(await showConfirm("이 고정비를 삭제할까요?\n이번 달까지 기록된 내역은 유지되고,\n다음 달부터는 자동으로 기록되지 않습니다.", { confirmText: "삭제" }))) return;
    if (!(await runWrite(btn, () => deleteFixedItem(id), "삭제"))) return;
    closeModal();
    showToast("삭제되었습니다");
    await fetchFixedItems();
    await fetchTransactions(); // 미래 달을 보고 있었다면 지워진 복사본이 목록에서 빠지도록
    animateNextRender();
    renderAll();
  });
}
