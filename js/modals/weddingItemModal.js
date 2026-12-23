// ================================================================
// js/modals/weddingItemModal.js — 결혼 예산 항목 창 (결제 내역은 weddingPayments.js)
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, showConfirm, setupAmountPresets, escapeHtml, ownerName, runWrite } from "../utils.js";
import { WEDDING_CATEGORIES, WEDDING_STATUSES } from "../constants.js";
import { saveWeddingItem, deleteWeddingItem, fetchWeddingItems, readWeddingItem, autoItemStatus } from "../weddingDb.js";
import { putOptional, categoryOptions } from "./weddingModalShared.js";
import { loadPayments, currentPayments, commitPayInput } from "./weddingPayments.js";
import { renderWeddingView, openWeddingCategory } from "../views/wedding.js";
import { ALLOWED_EMAILS } from "../../firebase.js";

let editingItemId   = null;
let editingItem     = null; // 연 시점의 항목 — 새로 생긴 선택 필드(업체·상태·정산 제외)를 원래 없던 문서에 빈 값으로 쓰지 않기 위해
// 모달을 연 시점의 항목 서명 — 저장 직전 서버본과 비교해 그 사이 상대가 고쳤는지 판단한다.
// payments를 통째로 저장하므로, 확인 없이 덮어쓰면 상대가 추가한 결제가 조용히 사라진다.
let baseItemSig = null;
let openSeq     = 0; // 창을 열 때마다 +1 — 확인 창 대기 중 창이 바뀌었으면 중단
const isOpenNow = () => { const el = document.getElementById("weddingItemModal"); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };

// 충돌 판단에 쓰는 필드 (order는 드래그 정렬로 바뀌지만 이 모달이 쓰지 않으므로 제외)
const ITEM_SIG_FIELDS = ["name", "category", "planned", "payer", "memo", "payments", "vendorId", "vendor", "status", "excludeSettle"];
// 키 순서와 무관한 비교를 위해 객체 키를 정렬해 직렬화
const stable = v => Array.isArray(v) ? v.map(stable)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])]))
  : v;
const itemSig = it => JSON.stringify(ITEM_SIG_FIELDS.map(k => stable(it?.[k] ?? null)));

export function openWeddingItemModal(item) {
  openSeq++;
  editingItemId = item?.id ?? null;
  editingItem   = item ?? null;
  baseItemSig   = item ? itemSig(item) : null;

  document.getElementById("wdItemTitle").textContent = item ? "예산 항목 수정" : "예산 항목 추가";
  document.getElementById("wdItemDelete").classList.toggle("hidden", !item);
  document.getElementById("wdItemId").value      = item?.id ?? "";
  document.getElementById("wdItemName").value    = item?.name ?? "";
  populateCategorySelect(item?.category);
  document.getElementById("wdItemPlanned").value = item?.planned || "";
  populatePayerSelect(item?.payer ?? "both");
  document.getElementById("wdItemMemo").value    = item?.memo ?? "";
  document.getElementById("wdItemVendor").value  = item?.vendor ?? "";
  document.getElementById("wdItemExclude").checked = !!item?.excludeSettle;
  // 진행 상태 — "자동"은 결제 내역으로 정해지는 값(괄호 안)을 따른다
  const st = document.getElementById("wdItemStatus");
  st.innerHTML = `<option value="">자동 (지금: ${escapeHtml(item ? autoItemStatus(item) : "미정")})</option>`
    + WEDDING_STATUSES.map(x => `<option value="${x}">${x}</option>`).join("");
  st.value = WEDDING_STATUSES.includes(item?.status) ? item.status : "";
  loadPayments(item?.payments);
  openOverlay(document.getElementById("weddingItemModal"));
}

function closeItem() {
  closeOverlay(document.getElementById("weddingItemModal"));
}

function populateCategorySelect(selected) {
  const sel = document.getElementById("wdItemCategory");
  sel.innerHTML = categoryOptions(selected);
  sel.value = selected ?? WEDDING_CATEGORIES[0].id;
}

function populatePayerSelect(selected) {
  const sel = document.getElementById("wdItemPayer");
  const options = [
    ...ALLOWED_EMAILS.map(e => ({ v: e, label: ownerName(e) })),
    { v: "both", label: "공동" },
  ];
  sel.innerHTML = options
    .map(o => `<option value="${escapeHtml(o.v)}">${escapeHtml(o.label)}</option>`)
    .join("");
  sel.value = selected;
}

export function setupWeddingItemModal() {
  document.querySelectorAll('.amount-presets[data-target="wdItemPlanned"]').forEach(setupAmountPresets);
  document.getElementById("wdItemClose").addEventListener("click", closeItem);
  document.getElementById("weddingItemModal").addEventListener("click", e => {
    if (e.target.id === "weddingItemModal") closeItem();
  });

  // 항목 저장
  document.getElementById("wdItemSave").addEventListener("click", async e => {
    const btn  = e.currentTarget;
    const name = document.getElementById("wdItemName").value.trim();
    if (!name) { showToast("항목명을 입력하세요"); return; }
    // 입력만 해 두고 "추가"를 누르지 않은 결제도 함께 저장
    const pending = commitPayInput();
    if (pending === "invalid") { showToast("결제 금액을 확인하세요"); return; }

    const data = {
      name,
      category: document.getElementById("wdItemCategory").value,
      planned:  parseInt(document.getElementById("wdItemPlanned").value) || 0,
      payer:    document.getElementById("wdItemPayer").value,
      memo:     document.getElementById("wdItemMemo").value,
      payments: currentPayments(),
    };
    putOptional(data, "vendor", document.getElementById("wdItemVendor").value.trim(), editingItem);
    putOptional(data, "status", document.getElementById("wdItemStatus").value, editingItem);
    putOptional(data, "excludeSettle", document.getElementById("wdItemExclude").checked, editingItem);
    if (!editingItemId) {
      data.order    = state.wedding.items.length;
      data.vendorId = null;
    }

    // 수정 저장이면 직전에 서버본을 다시 읽어, 모달을 연 뒤 상대가 고쳤는지 확인한다
    const itemId = editingItemId, origSig = baseItemSig, seq = openSeq;
    let outcome = "saved"; // "saved" | "deleted"(상대가 삭제) | "stale"(창이 바뀜) | 서버 최신본(덮어쓰기 취소)
    const ok = await runWrite(btn, async () => {
      if (itemId) {
        const server = await readWeddingItem(itemId);
        if (seq !== openSeq || !isOpenNow()) { outcome = "stale"; return; }
        if (!server) { outcome = "deleted"; return; }
        if (itemSig(server) !== origSig &&
            !(await showConfirm(
              "그 사이 상대가 이 항목을 수정했어요.\n덮어쓰면 상대가 바꾼 내용(결제 내역 등)이 사라져요.\n취소하면 최신 내용을 다시 불러와요.",
              { confirmText: "덮어쓰기" }))) {
          outcome = server;
          return;
        }
        if (seq !== openSeq || !isOpenNow()) { outcome = "stale"; return; }
      }
      await saveWeddingItem(data, itemId);
    });
    if (!ok || outcome === "stale") return;

    if (outcome === "deleted") {
      if (seq === openSeq && isOpenNow()) closeItem();
      showToast("상대가 이 항목을 삭제했어요");
    } else if (outcome !== "saved") {
      if (seq === openSeq && isOpenNow()) openWeddingItemModal(outcome); // 최신본으로 다시 채움 (내 변경은 버림)
      showToast("최신 내용을 불러왔어요");
    } else {
      if (seq === openSeq && isOpenNow()) closeItem();
      showToast((itemId ? "수정되었습니다" : "추가되었습니다") + (pending === "added" ? " · 입력 중이던 결제도 함께 저장했어요" : ""));
    }
    await fetchWeddingItems();
    if (outcome === "saved") openWeddingCategory(data.category); // 접힌 분류면 펼쳐, 저장한 항목이 보이게
    animateNextRender();
    renderWeddingView();
  });

  // 항목 삭제
  document.getElementById("wdItemDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const itemId = editingItemId, seq = openSeq;
    if (!itemId) return;
    const paid = currentPayments().length;
    const msg = paid
      ? `이 예산 항목을 삭제할까요?\n결제 내역 ${paid}건도 함께 삭제돼요.`
      : "이 예산 항목을 삭제할까요?";
    if (!(await showConfirm(msg, { confirmText: "삭제" }))) return;
    if (seq !== openSeq || !isOpenNow()) return;
    if (!(await runWrite(btn, () => deleteWeddingItem(itemId), "삭제"))) return;
    closeItem();
    showToast("삭제되었습니다");
    await fetchWeddingItems();
    animateNextRender();
    renderWeddingView();
  });
}
