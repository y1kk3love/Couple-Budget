// ================================================================
// js/modals/weddingPayments.js — 예산 항목 창의 결제 내역 (정산 금액·각자 몫·새 결제 입력)
// 편집 중 사본(draftPayments)은 이 파일만 고친다 — 항목 창은 loadPayments()로 넣고 currentPayments()로 읽는다
// ================================================================

import { markOverlayDirty } from "../motion.js";
import { showToast, escapeHtml, fmtMoney, todayStr, ownerName } from "../utils.js";
import { paymentSettled, paymentSplit, defaultSplit, splitWithShare, splitWithPaid, applySplit } from "../weddingDb.js";
import { ALLOWED_EMAILS } from "../../firebase.js";

let draftPayments = []; // 편집 중 결제 내역 — 저장 시 통째로 기록 (마지막 저장 승리, 스펙에 명시된 트레이드오프)
// "각자 나눠 적기"로 바꾼 결제의 원래 모습 — "합쳐서 적기"로 되돌릴 때 쓴다 (저장되는 값이 아니다)
let payOriginals = new WeakMap();

const PAY_LABELS = ["계약금", "중도금", "잔금"];

// 항목 창을 열 때 — 결제는 있는 그대로 복사한다: 손대지 않은 결제는 저장해도 한 글자도 바뀌지 않는다.
// 예전에는 열 때마다 settledAmount 형태로 고쳐 써서, 이름만 바꿔 저장해도 과거 결제 기록의 모양이 바뀌었다.
export function loadPayments(payments) {
  draftPayments = (payments ?? []).map(p => JSON.parse(JSON.stringify(p)));
  payOriginals  = new WeakMap();
  renderPayments();
}

/** 저장할 결제 내역 (편집 중 사본) */
export const currentPayments = () => draftPayments;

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
export function commitPayInput() {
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
