// ================================================================
// js/modals/weddingModal.js — 결혼 준비 설정 / 예산 항목 모달
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender, markOverlayDirty } from "../motion.js";
import { showToast, showConfirm, setupAmountPresets, escapeHtml, fmtMoney, todayStr, ownerName, runWrite } from "../utils.js";
import { WEDDING_CATEGORIES, WEDDING_PERIODS, WEDDING_STATUSES, getWeddingCategory } from "../constants.js";
import {
  saveWeddingConfig, saveWeddingItem, deleteWeddingItem, fetchWeddingItems,
  saveWeddingTask, deleteWeddingTask, fetchWeddingTasks,
  saveWeddingVendor, deleteWeddingVendor, fetchWeddingVendors,
  saveWeddingEvent, deleteWeddingEvent, fetchWeddingEvents, paymentSettled, readWeddingItem, autoItemStatus,
  paymentSplit, defaultSplit, splitWithShare, splitWithPaid, applySplit
} from "../weddingDb.js";
import { openWeddingImportModal } from "./weddingImportModal.js";
import { renderWeddingView, openWeddingCategory } from "../views/wedding.js";
import { ALLOWED_EMAILS } from "../../firebase.js";

let editingItemId   = null;
let editingItem     = null; // 연 시점의 항목 — 새로 생긴 선택 필드(업체·상태·정산 제외)를 원래 없던 문서에 빈 값으로 쓰지 않기 위해
let editingVendor   = null;
let editingEvent    = null;
let editingTaskId   = null;
let editingVendorId = null;
let editingVendorStatus = "candidate";
let editingEventId  = null;
let draftPayments = []; // 편집 중 결제 내역 — 저장 시 통째로 기록 (마지막 저장 승리, 스펙에 명시된 트레이드오프)
// "각자 나눠 적기"로 바꾼 결제의 원래 모습 — "합쳐서 적기"로 되돌릴 때 쓴다 (저장되는 값이 아니다)
let payOriginals = new WeakMap();
// 모달을 연 시점의 항목 서명 — 저장 직전 서버본과 비교해 그 사이 상대가 고쳤는지 판단한다.
// payments를 통째로 저장하므로, 확인 없이 덮어쓰면 상대가 추가한 결제가 조용히 사라진다.
let baseItemSig = null;

// 충돌 판단에 쓰는 필드 (order는 드래그 정렬로 바뀌지만 이 모달이 쓰지 않으므로 제외)
const ITEM_SIG_FIELDS = ["name", "category", "planned", "payer", "memo", "payments", "vendorId", "vendor", "status", "excludeSettle"];
// 키 순서와 무관한 비교를 위해 객체 키를 정렬해 직렬화
const stable = v => Array.isArray(v) ? v.map(stable)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])]))
  : v;
const itemSig = it => JSON.stringify(ITEM_SIG_FIELDS.map(k => stable(it?.[k] ?? null)));

const PAY_LABELS = ["계약금", "중도금", "잔금"];

// 선택 필드를 저장 데이터에 넣는다 — 값이 있거나, 원래 문서에 그 필드가 있었을 때만.
// (비어 있는 새 필드를 기존 문서마다 덧붙이지 않는다)
function putOptional(data, key, value, orig) {
  const empty = value === "" || value === false || value == null;
  if (!empty) data[key] = value;
  else if (orig && key in orig) data[key] = value === false ? false : (value ?? "");
}

// 목록에 없는 분류 값(예전 값·직접 넣은 값)을 가진 문서를 열었을 때 그 값이 저장하며 사라지지 않게 선택지로 남긴다
function categoryOptions(selected) {
  const known = WEDDING_CATEGORIES.some(c => c.id === selected);
  const extra = selected && !known ? `<option value="${escapeHtml(selected)}">${escapeHtml(selected)}</option>` : "";
  return WEDDING_CATEGORIES.map(c => `<option value="${c.id}">${c.name}</option>`).join("") + extra;
}

// ── 설정 모달 ─────────────────────────────────────────────────

export function openWeddingSettingsModal() {
  const cfg = state.wedding.config ?? {};
  document.getElementById("wdDate").value     = cfg.date ?? "";
  document.getElementById("wdTime").value     = cfg.time ?? "";
  document.getElementById("wdPlace").value    = cfg.place ?? "";
  document.getElementById("wdSheetUrl").value = cfg.sheetUrl ?? "";
  openOverlay(document.getElementById("weddingSettingsModal"));
}

function closeSettings() {
  closeOverlay(document.getElementById("weddingSettingsModal"));
}

// ── 예산 항목 모달 ────────────────────────────────────────────

export function openWeddingItemModal(item) {
  editingItemId = item?.id ?? null;
  editingItem   = item ?? null;
  baseItemSig   = item ? itemSig(item) : null;
  // 결제는 있는 그대로 복사한다 — 손대지 않은 결제는 저장해도 한 글자도 바뀌지 않는다.
  // 예전에는 열 때마다 settledAmount 형태로 고쳐 써서, 이름만 바꿔 저장해도 과거 결제 기록의 모양이 바뀌었다.
  draftPayments = (item?.payments ?? []).map(p => JSON.parse(JSON.stringify(p)));
  payOriginals  = new WeakMap();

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
  renderPayments();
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

// ── 할 일 모달 ────────────────────────────────────────────────

export function openWeddingTaskModal(task) {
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

// ── 업체 모달 ─────────────────────────────────────────────────

export function openWeddingVendorModal(vendor) {
  editingVendorId     = vendor?.id ?? null;
  editingVendor       = vendor ?? null;
  editingVendorStatus = vendor?.status ?? "candidate";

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

// ── 일정 모달 ─────────────────────────────────────────────────

// prefillDate: 미니 달력에서 날짜를 눌러 추가할 때 미리 채울 날짜
export function openWeddingEventModal(event, prefillDate = null) {
  editingEventId = event?.id ?? null;
  editingEvent   = event ?? null;

  // 연결할 예산 항목 — 일정 줄과 예산 줄에 서로가 보인다
  const linkSel = document.getElementById("wdEventItem");
  linkSel.innerHTML = `<option value="">연결 안 함</option>` + state.wedding.items
    .map(it => `<option value="${escapeHtml(it.id)}">${escapeHtml(it.name)}</option>`).join("");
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

// ── 결제 내역 (모달 안 동적 렌더) ─────────────────────────────

// 결제 한 건에 정산 금액을 기록 — settledAmount가 원본, settled는 전액 여부(과거 형태 호환)
function withSettled(p, amt) {
  const amount = p.amount || 0;
  p.settledAmount = Math.max(0, Math.min(amount, amt || 0));
  p.settled = amount > 0 && p.settledAmount >= amount;
  return p;
}

// 결제를 나눠 적을 두 사람 — 허용 목록 순서
const splitPeople = () => [...ALLOWED_EMAILS];

// 한 결제의 "각자 몫" 입력 — 사람마다 몫과 낸 돈, 다 냈으면 표시
function splitBlock(p, i) {
  const split = paymentSplit(p);
  const orig  = payOriginals.get(p);
  const before = orig ? paymentSettled(orig) : 0;
  const rows = split.map((s, k) => {
    const name = escapeHtml(ownerName(s.who));
    const done = s.share > 0 && s.paid >= s.share;
    return `
        <div class="wd-split-row${done ? " done" : ""}${s.share <= 0 ? " none" : ""}" data-split-k="${k}">
          <span class="wd-split-who">${name}</span>
          <input type="number" inputmode="numeric" class="wd-pay-settle-amt wd-split-share" min="0" max="${escapeHtml(p.amount || 0)}" step="1"
                 value="${escapeHtml(s.share)}" aria-label="${name} 몫" />
          <input type="number" inputmode="numeric" class="wd-pay-settle-amt wd-split-paid" min="0" max="${escapeHtml(s.share)}" step="1"
                 placeholder="0" value="${escapeHtml(s.paid || "")}" aria-label="${name} 낸 돈" />
          <button type="button" class="wd-pay-settle-full wd-split-full">다 냄</button>
          <span class="wd-split-done">다 냄</span>
        </div>`;
  }).join("");
  // 합쳐 적은 기록을 막 나눈 결제 — 전에 적어 둔 정산 금액을 알려 주고, 되돌릴 수 있게 한다
  const foot = orig ? `
        <div class="wd-split-foot">
          <span class="wd-split-note${before > 0 && paymentSettled(p) < before ? "" : " hidden"}" data-before="${before}">전에 적은 정산 ${fmtMoney(before)}원 — 누가 냈는지 나눠 적어 주세요</span>
          <span class="wd-split-gap"></span>
          <button type="button" class="wd-split-toggle" data-split-undo="${i}">합쳐서 적기</button>
        </div>` : "";
  return `
      <div class="wd-pay-split" data-split-i="${i}">
        <div class="wd-split-row wd-split-head" aria-hidden="true"><span></span><span>몫</span><span>낸 돈</span><span></span></div>${rows}${foot}
      </div>`;
}

// 입력 중에는 다시 그리지 않는다 (다음 칸을 누르는 순간 그 칸이 사라진다) — 바뀐 값만 그 자리에서 고친다
function syncSplitBlock(block) {
  const p = draftPayments[Number(block.dataset.splitI)];
  const split = paymentSplit(p);
  if (!split) return;
  block.querySelectorAll("[data-split-k]").forEach(row => {
    const s = split[Number(row.dataset.splitK)];
    const share = row.querySelector(".wd-split-share");
    const paid  = row.querySelector(".wd-split-paid");
    if (document.activeElement !== share) share.value = s.share;
    if (document.activeElement !== paid)  paid.value  = s.paid || "";
    paid.max = s.share;
    row.classList.toggle("done", s.share > 0 && s.paid >= s.share);
    row.classList.toggle("none", s.share <= 0);
  });
  // 전에 적은 정산 금액만큼 나눠 적으면 안내를 거둔다
  const note = block.querySelector(".wd-split-note");
  if (note) note.classList.toggle("hidden", !(Number(note.dataset.before) > 0 && paymentSettled(p) < Number(note.dataset.before)));
  block.closest(".wd-pay-row").classList.toggle("settled", paymentSettled(p) >= (p.amount || 0) && (p.amount || 0) > 0);
}

function renderPayments() {
  const box = document.getElementById("wdPayments");
  const rows = draftPayments.map((p, i) => {
    const settledAmt = paymentSettled(p);
    const full  = (p.amount || 0) > 0 && settledAmt >= p.amount;
    const split = paymentSplit(p);
    const body = split ? splitBlock(p, i) : `
      <div class="wd-pay-settle" title="이 결제 금액 중 정산이 끝난 금액을 입력하세요">
        <span class="wd-pay-settle-lbl">정산</span>
        <input type="number" inputmode="numeric" class="wd-pay-settle-amt" data-settle-i="${i}" min="0" max="${escapeHtml(p.amount || 0)}" step="1"
               placeholder="0" value="${escapeHtml(settledAmt || "")}" aria-label="정산 금액" />
        <span class="wd-pay-settle-of">/ ${fmtMoney(p.amount)}원</span>
        <button type="button" class="wd-pay-settle-full" data-settle-full="${i}">전액</button>
        <span class="wd-pay-settle-done">✓ 정산 완료</span>
        <button type="button" class="wd-split-toggle" data-split-on="${i}">각자 나눠 적기</button>
      </div>`;
    return `
    <div class="wd-pay-row${full ? " settled" : ""}" data-pay-row="${i}">
      <span class="wd-pay-label">${escapeHtml(p.label)}</span>
      <span class="wd-pay-date">${escapeHtml(p.date ?? "")}</span>
      <span class="wd-pay-amt">${fmtMoney(p.amount)}원</span>
      <button type="button" class="wd-pay-del" data-pay-i="${i}" title="삭제">&times;</button>${body}
    </div>`;
  }).join("");

  box.innerHTML = `
    ${rows ? `<p class="field-hint">정산: 이 결제 금액 중 정산이 끝난 금액. 각자 나눠 적으면 사람마다 몫과 낸 돈을 따로 적어요</p>${rows}` : `<p class="wd-empty-note">아직 결제 내역이 없어요</p>`}
    <div class="wd-pay-presets">
      ${PAY_LABELS.map(l => `<button type="button" class="preset-btn" data-pay-label="${l}">+ ${l}</button>`).join("")}
      <button type="button" class="preset-btn" data-pay-label="">+ 직접 입력</button>
    </div>`;

  box.querySelectorAll(".wd-pay-del").forEach(btn =>
    btn.addEventListener("click", () => {
      draftPayments.splice(Number(btn.dataset.payI), 1);
      markOverlayDirty(box); // 결제 내역을 고쳤다 — 실수로 닫을 때 확인
      renderPayments();
    })
  );
  // 정산 금액 — draft에만 반영, 저장 버튼을 눌러야 확정.
  // input마다 재렌더하면 포커스가 끊기므로 입력 중에는 클램프+행 스타일만 갱신, 포커스가 빠지면 재렌더로 표시 정리
  box.querySelectorAll("[data-settle-i]").forEach(inp =>
    inp.addEventListener("input", () => {
      const i = Number(inp.dataset.settleI);
      const p = withSettled(draftPayments[i], parseInt(inp.value) || 0);
      if (inp.value !== "" && parseInt(inp.value) !== p.settledAmount) inp.value = p.settledAmount;
      inp.closest(".wd-pay-row").classList.toggle("settled", p.settled);
    })
  );
  box.querySelectorAll("[data-settle-i]").forEach(inp =>
    inp.addEventListener("change", renderPayments)
  );
  box.querySelectorAll("[data-settle-full]").forEach(btn =>
    btn.addEventListener("click", () => {
      const p = draftPayments[Number(btn.dataset.settleFull)];
      withSettled(p, p.amount);
      markOverlayDirty(box);
      renderPayments();
    })
  );

  // 합쳐 적던 결제를 각자 몫으로 — 기본은 반반, 낸 돈은 비워 둔다 (누가 냈는지는 추측하지 않는다)
  box.querySelectorAll("[data-split-on]").forEach(btn =>
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.splitOn);
      const p = draftPayments[i];
      const next = applySplit(JSON.parse(JSON.stringify(p)), defaultSplit(p.amount, splitPeople()));
      payOriginals.set(next, payOriginals.get(p) ?? p);
      draftPayments[i] = next;
      markOverlayDirty(box);
      renderPayments();
    })
  );
  box.querySelectorAll("[data-split-undo]").forEach(btn =>
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.splitUndo);
      const orig = payOriginals.get(draftPayments[i]);
      if (!orig) return;
      draftPayments[i] = orig;
      markOverlayDirty(box);
      renderPayments();
    })
  );
  box.querySelectorAll(".wd-pay-split").forEach(block => {
    const index = () => Number(block.dataset.splitI);
    const rowK  = el => Number(el.closest("[data-split-k]").dataset.splitK);
    // 고친 결제 객체가 되돌리기용 원본을 계속 가리키게 한다
    const put = split => applySplit(draftPayments[index()], split);
    block.querySelectorAll(".wd-split-share").forEach(inp => {
      inp.addEventListener("input", () => {
        const p = draftPayments[index()];
        put(splitWithShare(paymentSplit(p), p.amount, rowK(inp), parseInt(inp.value) || 0));
        syncSplitBlock(block);
      });
      inp.addEventListener("change", () => { inp.value = paymentSplit(draftPayments[index()])[rowK(inp)].share; });
    });
    block.querySelectorAll(".wd-split-paid").forEach(inp => {
      inp.addEventListener("input", () => {
        put(splitWithPaid(paymentSplit(draftPayments[index()]), rowK(inp), parseInt(inp.value) || 0));
        syncSplitBlock(block);
      });
      inp.addEventListener("change", () => { inp.value = paymentSplit(draftPayments[index()])[rowK(inp)].paid || ""; });
    });
    block.querySelectorAll(".wd-split-full").forEach(btn =>
      btn.addEventListener("click", () => {
        const split = paymentSplit(draftPayments[index()]);
        const k = rowK(btn);
        put(splitWithPaid(split, k, split[k].share));
        markOverlayDirty(box);
        syncSplitBlock(block);
      })
    );
  });
  box.querySelectorAll("[data-pay-label]").forEach(btn =>
    btn.addEventListener("click", () => renderPayInput(btn.dataset.payLabel))
  );
}

// 라벨 프리셋 클릭 → 금액·날짜 입력 행 노출
function renderPayInput(label) {
  const box = document.getElementById("wdPayments");
  box.querySelector(".wd-pay-input")?.remove(); // 입력 행은 하나만

  const row = document.createElement("div");
  row.className = "wd-pay-input";
  row.innerHTML = `
    <input type="text" class="wd-pay-in-label" placeholder="라벨" maxlength="10" value="${escapeHtml(label)}" />
    <input type="number" inputmode="numeric" class="wd-pay-in-amount" placeholder="금액" min="0" />
    <input type="date" class="wd-pay-in-date" value="${todayStr()}" />
    <button type="button" class="save-btn wd-pay-in-add">추가</button>`;
  box.appendChild(row);

  row.querySelector(".wd-pay-in-add").addEventListener("click", () => {
    if (commitPayInput() === "invalid") showToast("금액을 입력하세요");
  });
  row.querySelector(".wd-pay-in-amount").focus();
}

// 결제 입력 행의 값을 draftPayments에 넣는다. 행의 "추가" 버튼과 모달의 "저장"이 함께 쓴다 —
// 예전에는 금액을 입력하고 "추가" 없이 저장을 누르면 그 결제가 조용히 버려졌다.
// 반환: "none"(입력 행이 없거나 금액이 비어 있음) | "added" | "invalid"(금액이 0 이하 등)
function commitPayInput() {
  const row = document.querySelector("#wdPayments .wd-pay-input");
  if (!row) return "none";
  const raw = row.querySelector(".wd-pay-in-amount").value.trim();
  if (raw === "") return "none";
  const amount = parseInt(raw);
  if (!amount || amount <= 0) return "invalid";
  markOverlayDirty(document.getElementById("wdPayments"));
  const payment = {
    label:  row.querySelector(".wd-pay-in-label").value.trim() || "결제",
    amount,
    date:   row.querySelector(".wd-pay-in-date").value,
    settled: false,
    settledAmount: 0,
  };
  // 공동 항목의 새 결제는 처음부터 각자 몫(반반)으로 적는다. 한 사람이 부담하는 항목은 전처럼 정산 금액 하나
  if (document.getElementById("wdItemPayer").value === "both") applySplit(payment, defaultSplit(amount, splitPeople()));
  draftPayments.push(payment);
  renderPayments(); // 입력 행이 사라지고 목록에 추가된다
  return "added";
}

// ── 이벤트 바인딩 ─────────────────────────────────────────────

export function setupWeddingModals() {
  document.querySelectorAll('.amount-presets[data-target="wdItemPlanned"]').forEach(setupAmountPresets);
  document.querySelectorAll('.amount-presets[data-target="wdVendorPrice"]').forEach(setupAmountPresets);

  // 닫기
  document.getElementById("wdSettingsClose").addEventListener("click", closeSettings);
  document.getElementById("weddingSettingsModal").addEventListener("click", e => {
    if (e.target.id === "weddingSettingsModal") closeSettings();
  });
  document.getElementById("wdItemClose").addEventListener("click", closeItem);
  document.getElementById("weddingItemModal").addEventListener("click", e => {
    if (e.target.id === "weddingItemModal") closeItem();
  });
  document.getElementById("wdTaskClose").addEventListener("click", closeTask);
  document.getElementById("weddingTaskModal").addEventListener("click", e => {
    if (e.target.id === "weddingTaskModal") closeTask();
  });
  document.getElementById("wdVendorClose").addEventListener("click", closeVendor);
  document.getElementById("weddingVendorModal").addEventListener("click", e => {
    if (e.target.id === "weddingVendorModal") closeVendor();
  });
  document.getElementById("wdEventClose").addEventListener("click", closeEvent);
  document.getElementById("weddingEventModal").addEventListener("click", e => {
    if (e.target.id === "weddingEventModal") closeEvent();
  });

  // 자료 가져오기 — 설정 창을 닫고 가져오기 창을 연다
  document.getElementById("wdImportOpen").addEventListener("click", () => {
    closeSettings();
    openWeddingImportModal();
  });

  // 설정 저장 — 쓰기 성공 후에만 닫는다
  // (총예산은 예산 항목 계획 합계로 파생되므로 여기서는 날짜만 저장)
  document.getElementById("wdSettingsSave").addEventListener("click", async e => {
    const date = document.getElementById("wdDate").value;
    if (!date) { showToast("결혼식 날짜를 선택하세요"); return; }

    // 시트 링크 — http(s)만 허용 (javascript: 등 위험한 스킴 차단)
    const sheetUrl = document.getElementById("wdSheetUrl").value.trim();
    if (sheetUrl && !/^https?:\/\//.test(sheetUrl)) {
      showToast("링크는 http:// 또는 https:// 로 시작해야 해요");
      return;
    }

    // 시간·장소는 바뀐 경우에만 쓴다 (비어 있는 새 필드를 덧붙이지 않는다)
    const cfg  = state.wedding.config ?? {};
    const data = { date, sheetUrl: sheetUrl || null };
    const time  = document.getElementById("wdTime").value;
    const place = document.getElementById("wdPlace").value.trim();
    if (time  !== (cfg.time  ?? "")) data.time  = time  || null;
    if (place !== (cfg.place ?? "")) data.place = place || null;

    if (!(await runWrite(e.currentTarget, () => saveWeddingConfig(data)))) return;
    closeSettings();
    showToast("저장되었습니다");
    renderWeddingView();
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
      payments: draftPayments,
    };
    putOptional(data, "vendor", document.getElementById("wdItemVendor").value.trim(), editingItem);
    putOptional(data, "status", document.getElementById("wdItemStatus").value, editingItem);
    putOptional(data, "excludeSettle", document.getElementById("wdItemExclude").checked, editingItem);
    if (!editingItemId) {
      data.order    = state.wedding.items.length;
      data.vendorId = null;
    }

    // 수정 저장이면 직전에 서버본을 다시 읽어, 모달을 연 뒤 상대가 고쳤는지 확인한다
    const itemId = editingItemId;
    let outcome = "saved"; // "saved" | "deleted"(상대가 삭제) | 서버 최신본(덮어쓰기 취소)
    const ok = await runWrite(btn, async () => {
      if (itemId) {
        const server = await readWeddingItem(itemId);
        if (!server) { outcome = "deleted"; return; }
        if (itemSig(server) !== baseItemSig &&
            !(await showConfirm(
              "그 사이 상대가 이 항목을 수정했어요.\n덮어쓰면 상대가 바꾼 내용(결제 내역 등)이 사라져요.\n취소하면 최신 내용을 다시 불러와요.",
              { confirmText: "덮어쓰기" }))) {
          outcome = server;
          return;
        }
      }
      await saveWeddingItem(data, itemId);
    });
    if (!ok) return;

    if (outcome === "deleted") {
      closeItem();
      showToast("상대가 이 항목을 삭제했어요");
    } else if (outcome !== "saved") {
      openWeddingItemModal(outcome); // 최신본으로 다시 채움 (내 변경은 버림)
      showToast("최신 내용을 불러왔어요");
    } else {
      closeItem();
      showToast((itemId ? "수정되었습니다" : "추가되었습니다") + (pending === "added" ? " · 입력 중이던 결제도 함께 저장했어요" : ""));
    }
    await fetchWeddingItems();
    if (outcome === "saved") openWeddingCategory(data.category); // 접힌 분류면 펼쳐, 저장한 항목이 보이게
    animateNextRender();
    renderWeddingView();
  });

  // 할 일 저장
  document.getElementById("wdTaskSave").addEventListener("click", async e => {
    const title = document.getElementById("wdTaskTitle").value.trim();
    if (!title) { showToast("할 일을 입력하세요"); return; }

    const data = {
      title,
      period: document.getElementById("wdTaskPeriod").value,
      memo:   document.getElementById("wdTaskMemo").value,
    };
    if (!editingTaskId) {
      data.done  = false;
      data.order = 1000 + state.wedding.tasks.length; // 직접 추가한 항목은 템플릿 뒤에
    }

    if (!(await runWrite(e.currentTarget, () => saveWeddingTask(data, editingTaskId)))) return;
    closeTask();
    showToast(editingTaskId ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingTasks();
    animateNextRender();
    renderWeddingView();
  });

  // 할 일 삭제
  document.getElementById("wdTaskDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!editingTaskId) return;
    if (!(await showConfirm("이 할 일을 삭제할까요?", { confirmText: "삭제" }))) return;
    if (!(await runWrite(btn, () => deleteWeddingTask(editingTaskId), "삭제"))) return;
    closeTask();
    showToast("삭제되었습니다");
    await fetchWeddingTasks();
    animateNextRender();
    renderWeddingView();
  });

  // 업체 저장
  document.getElementById("wdVendorSave").addEventListener("click", async e => {
    const data = readVendorForm();
    if (!data.name) { showToast("업체명을 입력하세요"); return; }
    if (!vendorUrlOk()) return;
    if (!editingVendorId) data.status = "candidate";

    if (!(await runWrite(e.currentTarget, () => saveWeddingVendor(data, editingVendorId)))) return;
    closeVendor();
    showToast(editingVendorId ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingVendors();
    animateNextRender();
    renderWeddingView();
  });

  // 업체 삭제
  document.getElementById("wdVendorDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!editingVendorId) return;
    if (!(await showConfirm("이 업체를 삭제할까요?", { confirmText: "삭제" }))) return;
    if (!(await runWrite(btn, () => deleteWeddingVendor(editingVendorId), "삭제"))) return;
    closeVendor();
    showToast("삭제되었습니다");
    await fetchWeddingVendors();
    animateNextRender();
    renderWeddingView();
  });

  // 업체 확정 — 같은 카테고리 예산 항목에 견적 반영/생성까지 이어지는 흐름
  document.getElementById("wdVendorChoose").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!editingVendorId) return;
    const v = readVendorForm();
    if (!v.name) { showToast("업체명을 입력하세요"); return; }
    if (!vendorUrlOk()) return;
    if (!(await showConfirm(`'${v.name}'을(를) 확정 업체로 표시할까요?`, { confirmText: "확정", danger: false }))) return;

    const ok = await runWrite(btn, async () => {
      await saveWeddingVendor({ ...v, status: "chosen" }, editingVendorId);

      const catName = getWeddingCategory(v.category).name;
      const item    = state.wedding.items.find(i => i.category === v.category);
      if (item) {
        if (v.price > 0 &&
            await showConfirm(`예산 항목 '${item.name}'의 계획 금액을 견적가 ${fmtMoney(v.price)}원으로 바꿀까요?`, { confirmText: "반영", danger: false })) {
          await saveWeddingItem({ planned: v.price, vendorId: editingVendorId }, item.id);
        } else {
          await saveWeddingItem({ vendorId: editingVendorId }, item.id);
        }
      } else if (await showConfirm(`'${catName}' 예산 항목을 새로 만들까요?`, { confirmText: "만들기", danger: false })) {
        await saveWeddingItem({
          name: catName, category: v.category, planned: v.price || 0,
          payer: "both", payments: [], memo: v.name,
          order: state.wedding.items.length, vendorId: editingVendorId,
        });
      }
    }, "확정");
    if (!ok) return;

    closeVendor();
    showToast("확정했습니다");
    await Promise.all([fetchWeddingVendors(), fetchWeddingItems()]);
    animateNextRender();
    renderWeddingView();
  });

  // 일정 저장
  document.getElementById("wdEventSave").addEventListener("click", async e => {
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
    else if (editingEvent && "itemId" in editingEvent) data.itemId = null;

    if (!(await runWrite(e.currentTarget, () => saveWeddingEvent(data, editingEventId)))) return;
    closeEvent();
    showToast(editingEventId ? "수정되었습니다" : "추가되었습니다");
    await fetchWeddingEvents();
    animateNextRender();
    renderWeddingView();
  });

  // 일정 삭제
  document.getElementById("wdEventDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!editingEventId) return;
    if (!(await showConfirm("이 일정을 삭제할까요?", { confirmText: "삭제" }))) return;
    if (!(await runWrite(btn, () => deleteWeddingEvent(editingEventId), "삭제"))) return;
    closeEvent();
    showToast("삭제되었습니다");
    await fetchWeddingEvents();
    animateNextRender();
    renderWeddingView();
  });

  // 항목 삭제
  document.getElementById("wdItemDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (!editingItemId) return;
    const paid = draftPayments.length;
    const msg = paid
      ? `이 예산 항목을 삭제할까요?\n결제 내역 ${paid}건도 함께 삭제돼요.`
      : "이 예산 항목을 삭제할까요?";
    if (!(await showConfirm(msg, { confirmText: "삭제" }))) return;
    if (!(await runWrite(btn, () => deleteWeddingItem(editingItemId), "삭제"))) return;
    closeItem();
    showToast("삭제되었습니다");
    await fetchWeddingItems();
    animateNextRender();
    renderWeddingView();
  });
}
