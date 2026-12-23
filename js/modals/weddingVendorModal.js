// ================================================================
// js/modals/weddingVendorModal.js — 결혼 업체 창 (후보 비교·확정)
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, showConfirm, setupAmountPresets, escapeHtml, fmtMoney, runWrite } from "../utils.js";
import { WEDDING_CATEGORIES, getWeddingCategory } from "../constants.js";
import { saveWeddingVendor, deleteWeddingVendor, fetchWeddingVendors, saveWeddingItem, fetchWeddingItems } from "../weddingDb.js";
import { putOptional, categoryOptions } from "./weddingModalShared.js";
import { renderWeddingView } from "../views/wedding.js";

let editingVendorId = null;
let editingVendor   = null; // 연 시점의 업체 — 새 선택 필드(묶음·링크)를 원래 없던 문서에 빈 값으로 쓰지 않기 위해
let openSeq         = 0;
const isOpenNow = () => { const el = document.getElementById("weddingVendorModal"); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };

export function openWeddingVendorModal(vendor) {
  openSeq++;
  editingVendorId = vendor?.id ?? null;
  editingVendor   = vendor ?? null;

  document.getElementById("wdVendorModalTitle").textContent = vendor ? "업체 수정" : "업체 추가";
  document.getElementById("wdVendorDelete").classList.toggle("hidden", !vendor);
  // 확정 버튼은 저장된 업체이면서 아직 확정 전일 때만
  document.getElementById("wdVendorChoose").classList.toggle("hidden", !vendor || vendor.status === "chosen");
  document.getElementById("wdVendorId").value = vendor?.id ?? "";

  const sel = document.getElementById("wdVendorCategory");
  sel.innerHTML = categoryOptions(vendor?.category);
  sel.value = vendor?.category ?? WEDDING_CATEGORIES[0].id;

  // 비교 묶음 — 이미 쓰는 묶음 이름을 추천
  const groups = [...new Set(state.wedding.vendors.map(v => (v.group ?? "").trim()).filter(Boolean))];
  document.getElementById("wdVendorGroupList").innerHTML = groups.map(g => `<option value="${escapeHtml(g)}">`).join("");
  document.getElementById("wdVendorGroup").value   = vendor?.group ?? "";
  document.getElementById("wdVendorUrl").value     = vendor?.url ?? "";
  document.getElementById("wdVendorName").value    = vendor?.name ?? "";
  document.getElementById("wdVendorPrice").value   = vendor?.price || "";
  document.getElementById("wdVendorContact").value = vendor?.contact ?? "";
  document.getElementById("wdVendorMemo").value    = vendor?.memo ?? "";
  openOverlay(document.getElementById("weddingVendorModal"));
}

function closeVendor() {
  closeOverlay(document.getElementById("weddingVendorModal"));
}

// 모달 입력값을 업체 데이터로 수집
function readVendorForm() {
  const data = {
    category: document.getElementById("wdVendorCategory").value,
    name:     document.getElementById("wdVendorName").value.trim(),
    price:    parseInt(document.getElementById("wdVendorPrice").value) || 0,
    contact:  document.getElementById("wdVendorContact").value.trim(),
    memo:     document.getElementById("wdVendorMemo").value,
  };
  putOptional(data, "group", document.getElementById("wdVendorGroup").value.trim(), editingVendor);
  putOptional(data, "url",   document.getElementById("wdVendorUrl").value.trim(),   editingVendor);
  return data;
}
// 링크는 http(s)만 (javascript: 등 차단). 문제가 있으면 안내하고 false
function vendorUrlOk() {
  const url = document.getElementById("wdVendorUrl").value.trim();
  if (!url || /^https?:\/\//.test(url)) return true;
  showToast("링크는 http:// 또는 https:// 로 시작해야 해요");
  return false;
}

export function setupWeddingVendorModal() {
  document.querySelectorAll('.amount-presets[data-target="wdVendorPrice"]').forEach(setupAmountPresets);
  document.getElementById("wdVendorClose").addEventListener("click", closeVendor);
  document.getElementById("weddingVendorModal").addEventListener("click", e => {
    if (e.target.id === "weddingVendorModal") closeVendor();
  });

  // 업체 저장
  document.getElementById("wdVendorSave").addEventListener("click", async e => {
    const id = editingVendorId, seq = openSeq;
    const data = readVendorForm();
    if (!data.name) { showToast("업체명을 입력하세요"); return; }
    if (!vendorUrlOk()) return;
    if (!id) data.status = "candidate";

    if (!(await runWrite(e.currentTarget, () => saveWeddingVendor(data, id)))) return;
    if (seq === openSeq && isOpenNow()) closeVendor();
    showToast(id ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingVendors();
    animateNextRender();
    renderWeddingView();
  });

  // 업체 삭제
  document.getElementById("wdVendorDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const id = editingVendorId, seq = openSeq;
    if (!id) return;
    if (!(await showConfirm("이 업체를 삭제할까요?", { confirmText: "삭제" }))) return;
    if (seq !== openSeq || !isOpenNow()) return;
    if (!(await runWrite(btn, () => deleteWeddingVendor(id), "삭제"))) return;
    closeVendor();
    showToast("삭제되었습니다");
    await fetchWeddingVendors();
    animateNextRender();
    renderWeddingView();
  });

  // 업체 확정 — 같은 카테고리 예산 항목에 견적 반영/생성까지 이어지는 흐름
  document.getElementById("wdVendorChoose").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const id = editingVendorId, seq = openSeq;
    if (!id) return;
    const v = readVendorForm();
    if (!v.name) { showToast("업체명을 입력하세요"); return; }
    if (!vendorUrlOk()) return;
    if (!(await showConfirm(`'${v.name}'을(를) 확정 업체로 표시할까요?`, { confirmText: "확정", danger: false }))) return;
    if (seq !== openSeq || !isOpenNow()) return;

    const ok = await runWrite(btn, async () => {
      await saveWeddingVendor({ ...v, status: "chosen" }, id);

      const catName = getWeddingCategory(v.category).name;
      const item    = state.wedding.items.find(i => i.category === v.category);
      if (item) {
        if (v.price > 0 &&
            await showConfirm(`예산 항목 '${item.name}'의 계획 금액을 견적가 ${fmtMoney(v.price)}원으로 바꿀까요?`, { confirmText: "반영", danger: false })) {
          await saveWeddingItem({ planned: v.price, vendorId: id }, item.id);
        } else {
          await saveWeddingItem({ vendorId: id }, item.id);
        }
      } else if (await showConfirm(`'${catName}' 예산 항목을 새로 만들까요?`, { confirmText: "만들기", danger: false })) {
        await saveWeddingItem({
          name: catName, category: v.category, planned: v.price || 0,
          payer: "both", payments: [], memo: v.name,
          order: state.wedding.items.length, vendorId: id,
        });
      }
    }, "확정");
    if (!ok) return;

    if (seq === openSeq && isOpenNow()) closeVendor();
    showToast("확정했습니다");
    await Promise.all([fetchWeddingVendors(), fetchWeddingItems()]);
    animateNextRender();
    renderWeddingView();
  });
}
