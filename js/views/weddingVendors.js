// ================================================================
// js/views/weddingVendors.js — 결혼 업체 비교 세그먼트
// wedding.js(셸)가 세그먼트 컨테이너를 넘겨 호출한다.
// 업체는 "비교 묶음"별 카드로 모인다 — 묶음 이름(group)이 있으면 그것, 없으면 카테고리 이름.
// (사회자 후보끼리, 미용실 후보끼리 나란히 놓고 고르기 위함. group이 없는 기존 문서는 전처럼 카테고리로 묶인다)
// ================================================================

import state from "../state.js";
import { escapeHtml, fmtMoney, emptyStateHTML, icon } from "../utils.js";
import { getWeddingCategory } from "../constants.js";
import { openWeddingVendorModal } from "../modals/weddingModal.js";

// 묶음 필터 — 재렌더에도 유지
let vendorFilter = ""; // "" = 전체, 아니면 묶음 이름

const groupOf = v => (v.group ?? "").trim() || getWeddingCategory(v.category).name;

export function renderVendorsSegment(container) {
  const vendors = state.wedding.vendors;

  // 묶음 — 처음 나온 순서대로 (state는 카테고리·이름순)
  const groups = new Map();
  for (const v of vendors) {
    const g = groupOf(v);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(v);
  }
  if (vendorFilter && !groups.has(vendorFilter)) vendorFilter = "";

  // 묶음이 둘 이상일 때만 필터 칩 노출
  const chips = groups.size < 2 ? "" : `
    <div class="sort-bar"><div class="sort-keys">
      <button class="sort-key-btn ${vendorFilter === "" ? "active" : ""}" data-vf="">전체</button>
      ${[...groups.keys()].map(g => `
        <button class="sort-key-btn ${vendorFilter === g ? "active" : ""}" data-vf="${escapeHtml(g)}">${escapeHtml(g)}</button>`).join("")}
    </div></div>`;

  const cards = [...groups.entries()]
    .filter(([g]) => !vendorFilter || g === vendorFilter)
    .map(([g, list]) => {
      // 확정한 곳이 먼저. 견적이 둘 이상이면 가장 싼 곳에 표시
      const sorted = list.slice().sort((a, b) => (b.status === "chosen") - (a.status === "chosen"));
      const priced = list.filter(v => v.price > 0);
      const min    = priced.length > 1 ? Math.min(...priced.map(v => v.price)) : null;
      const rows = sorted.map(v => {
        const cat    = getWeddingCategory(v.category);
        const chosen = v.status === "chosen";
        // 묶음 이름이 카테고리 이름과 다르면 카테고리도 보여 준다
        const meta   = [cat.name !== g ? cat.name : "", v.contact, v.memo].filter(Boolean).map(escapeHtml).join(" · ");
        const link   = /^https?:\/\//.test(v.url ?? "")
          ? `<a class="wd-vendor-link" href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer" title="링크 열기 (새 탭)">${icon("link", 13)}링크</a>`
          : "";
        return `
          <div class="wd-vendor-row" data-wd-vendor="${escapeHtml(v.id)}" data-flip-key="${escapeHtml(v.id)}" role="button" tabindex="0">
            <div class="fixed-cat-dot" style="background:${cat.color}"></div>
            <div class="fixed-info">
              <div class="fixed-name">${escapeHtml(v.name)} ${chosen ? `<span class="tag applied">확정</span>` : ""}${v.price > 0 && v.price === min ? `<span class="tag fixed">최저가</span>` : ""}</div>
              ${meta ? `<div class="fixed-meta">${meta}</div>` : ""}
            </div>
            ${link}
            <div class="fixed-amount quote">${v.price > 0 ? `${fmtMoney(v.price)}원` : ""}</div>
          </div>`;
      }).join("");
      return `
        <div class="list-group" data-flip-key="vgroup/${escapeHtml(g)}">
          <div class="list-date-header"><span>${escapeHtml(g)}</span><span>${list.length}곳</span></div>
          ${rows}
        </div>`;
    }).join("");

  const empty = vendors.length ? "" : emptyStateHTML("등록된 업체가 없어요", "building");

  container.innerHTML = `
    ${chips}
    ${cards}${empty}
    <button class="add-fixed-btn" id="wdVendorAddBtn">+ 업체 추가</button>`;

  // ── 바인딩 ──────────────────────────────────────────────────

  container.querySelectorAll("[data-vf]").forEach(btn =>
    btn.addEventListener("click", () => {
      vendorFilter = btn.dataset.vf;
      renderVendorsSegment(container);
    })
  );

  container.querySelector("#wdVendorAddBtn").addEventListener("click", () => openWeddingVendorModal(null));

  // 링크는 새 탭으로 열리고, 행 클릭(수정 모달)으로 번지지 않는다
  container.querySelectorAll(".wd-vendor-link").forEach(a =>
    a.addEventListener("click", e => e.stopPropagation())
  );

  container.querySelectorAll("[data-wd-vendor]").forEach(el =>
    el.addEventListener("click", () => {
      const v = state.wedding.vendors.find(x => x.id === el.dataset.wdVendor);
      if (v) openWeddingVendorModal(v);
    })
  );
}
