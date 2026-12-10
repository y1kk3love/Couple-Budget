// ================================================================
// js/modals/weddingImportModal.js — 결혼 준비 자료 가져오기 창
// 변환·대조는 js/weddingImport.js (순수 함수, Node 테스트 대상). 여기는 파일 읽기·미리보기·쓰기만.
// 흐름: 파일 선택 → 서버의 지금 데이터를 읽어 대조 → 미리보기(새 항목만 켜짐) → 고른 것만 새 문서로 생성.
// 쓰기 직전에 한 번 더 읽어 대조한다 — 미리보기를 띄워 둔 사이 상대가 같은 것을 넣었을 수 있다.
// ================================================================

import { openOverlay, closeOverlay, animateNextRender } from "../motion.js";
import { showToast, escapeHtml, runWrite } from "../utils.js";
import {
  readWeddingAll, writeWeddingImport,
  fetchWeddingConfig, fetchWeddingItems, fetchWeddingTasks, fetchWeddingVendors, fetchWeddingEvents
} from "../weddingDb.js";
import { parseImportSource, buildImportEntries, planImport, buildImportOps, canImport, countStates } from "../weddingImport.js";
import { renderWeddingView } from "../views/wedding.js";

let entries = [];          // 파일에서 만든 문서 목록 (대조 전)
let rows    = [];          // 대조 결과 — 미리보기에 보이는 그대로
let checked = new Set();   // 켜 둔 행의 key
let seq     = 0;           // 창을 다시 열거나 파일을 다시 고르면 이전 작업의 결과를 버린다

const KIND_TITLE = { item: "예산 항목", event: "일정", task: "할 일 (시기 미정)", vendor: "업체", config: "결혼식 정보" };
const STATE_MARK = {
  new: "", overlap: `<span class="csv-mark warn">겹칠 수 있음</span>`, dup: `<span class="csv-mark warn">중복 의심</span>`,
  imported: `<span class="csv-mark">이미 있음</span>`, conflict: `<span class="csv-mark">가져오지 않음</span>`,
};

const $ = id => document.getElementById(id);

export function openWeddingImportModal() { reset(); openOverlay($("weddingImportModal")); }
function closeModal() { closeOverlay($("weddingImportModal")); }

// 초기화는 열 때 한다 — 닫는 애니메이션 도중 미리보기가 사라지면 시트가 덜컥 줄어든다
function reset() {
  seq++;
  entries = []; rows = []; checked = new Set();
  $("wdImportPreview").classList.add("hidden");
  $("wdImportConfirm").classList.add("hidden");
  $("wdImportFile").value = "";
}

function showError(msg) {
  const box = $("wdImportPreview");
  box.innerHTML = `<p class="wd-imp-error">${escapeHtml(msg)}</p>`;
  box.classList.remove("hidden");
  $("wdImportConfirm").classList.add("hidden");
}

function refreshConfirm() {
  const btn = $("wdImportConfirm");
  const n = rows.filter(r => canImport(r) && checked.has(r.key)).length;
  btn.classList.toggle("hidden", n === 0);
  btn.textContent = `${n.toLocaleString("ko-KR")}건 가져오기`;
}

// ── 미리보기 ──────────────────────────────────────────────────

function renderPreview() {
  const box = $("wdImportPreview");
  const n = countStates(rows);
  const total = rows.length;

  const notes = [
    n.overlap ? `<strong>겹칠 수 있음 ${n.overlap}건</strong> — 같은 분류에 이미 항목이 있거나 같은 날 일정이 있어요. 기존 금액에 이미 포함된 내용이면 두 번 잡히니, 비교해 보고 필요한 것만 켜세요.` : "",
    n.dup ? `<strong>중복 의심 ${n.dup}건</strong> — 이름·결제·날짜가 지금 있는 것과 같아 보여요. 꺼 두었습니다.` : "",
    n.imported ? `이미 있는 ${n.imported}건은 건드리지 않아요.` : "",
    n.conflict ? `앱에 저장된 값과 다른 ${n.conflict}건은 가져오지 않아요.` : "",
  ].filter(Boolean).map(t => `<p class="csv-warn">${t}</p>`).join("");

  // 묶음별 한꺼번에 켜고 끄기
  const bulk = [["new", "새 항목"], ["overlap", "겹칠 수 있음"], ["dup", "중복 의심"]]
    .filter(([st]) => n[st])
    .map(([st, label]) => {
      const all = rows.filter(r => r.state === st);
      const on  = all.every(r => checked.has(r.key));
      return `<button type="button" class="sort-key-btn ${on ? "active" : ""}" data-imp-bulk="${st}" aria-pressed="${on}">${label} ${all.length}</button>`;
    }).join("");

  const sections = Object.keys(KIND_TITLE).map(kind => {
    const list = rows.filter(r => r.kind === kind);
    if (!list.length) return "";
    const body = list.map(r => {
      const can = canImport(r);
      return `
        <label class="wd-imp-row ${r.state}">
          <input type="checkbox" data-imp-key="${escapeHtml(r.key)}" ${checked.has(r.key) && can ? "checked" : ""} ${can ? "" : "disabled"} />
          <span class="wd-imp-main">
            <span class="wd-imp-title">${escapeHtml(r.title)}${STATE_MARK[r.state]}</span>
            ${r.detail ? `<span class="wd-imp-detail">${escapeHtml(r.detail)}</span>` : ""}
            ${r.match ? `<span class="wd-imp-match">${escapeHtml(r.match)}</span>` : ""}
          </span>
        </label>`;
    }).join("");
    return `<div class="wd-imp-section"><p class="wd-imp-kind">${KIND_TITLE[kind]} ${list.length}</p>${body}</div>`;
  }).join("");

  box.innerHTML = `
    <p class="wd-imp-summary">모두 ${total}건 · <strong>새 항목 ${n.new}건</strong>${n.overlap ? ` · 겹칠 수 있음 ${n.overlap}건` : ""}${n.dup ? ` · 중복 의심 ${n.dup}건` : ""}${n.imported ? ` · 이미 있음 ${n.imported}건` : ""}</p>
    ${notes}
    ${bulk ? `<div class="sort-keys wd-imp-bulk" role="group" aria-label="묶음별로 켜고 끄기">${bulk}</div>` : ""}
    <div class="wd-imp-list">${sections}</div>`;
  box.classList.remove("hidden");

  box.querySelectorAll("[data-imp-key]").forEach(chk =>
    chk.addEventListener("change", () => {
      if (chk.checked) checked.add(chk.dataset.impKey); else checked.delete(chk.dataset.impKey);
      refreshBulk();
      refreshConfirm();
    })
  );
  box.querySelectorAll("[data-imp-bulk]").forEach(btn =>
    btn.addEventListener("click", () => {
      const all = rows.filter(r => r.state === btn.dataset.impBulk);
      const on  = all.every(r => checked.has(r.key));
      for (const r of all) { if (on) checked.delete(r.key); else checked.add(r.key); }
      box.querySelectorAll("[data-imp-key]").forEach(chk => { if (!chk.disabled) chk.checked = checked.has(chk.dataset.impKey); });
      refreshBulk();
      refreshConfirm();
    })
  );
  refreshConfirm();
}

function refreshBulk() {
  $("wdImportPreview").querySelectorAll("[data-imp-bulk]").forEach(btn => {
    const on = rows.filter(r => r.state === btn.dataset.impBulk).every(r => checked.has(r.key));
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on);
  });
}

// ── 파일 처리 ─────────────────────────────────────────────────

async function handleFile(file) {
  const mine = ++seq;
  let text;
  try { text = await file.text(); } catch { showError("파일을 읽지 못했어요."); return; }
  if (mine !== seq) return;

  const parsed = parseImportSource(text);
  if (!parsed.ok) { showError(parsed.error); return; }
  const built = buildImportEntries(parsed.src);
  if (!built.length) { showError("가져올 내용이 없어요."); return; }

  // 지금 있는 데이터와 대조하지 못하면 가져오지 않는다 — 모르는 채로 쓰면 중복이 생긴다
  let existing;
  try {
    existing = await readWeddingAll();
  } catch (err) {
    console.error("결혼 자료 가져오기: 기존 데이터 조회 실패", err);
    if (mine === seq) showError("지금 있는 결혼 준비 데이터를 확인하지 못해 가져올 수 없어요. 네트워크를 확인한 뒤 파일을 다시 선택해 주세요.");
    return;
  }
  if (mine !== seq) return; // 그 사이 다른 파일을 골랐거나 창을 다시 열었다

  entries = built;
  rows    = planImport(entries, existing);
  checked = new Set(rows.filter(r => r.checked).map(r => r.key));
  renderPreview();
}

// ── 이벤트 바인딩 ─────────────────────────────────────────────

export function setupWeddingImportModal() {
  $("wdImportClose").addEventListener("click", closeModal);
  $("weddingImportModal").addEventListener("click", e => {
    if (e.target.id === "weddingImportModal") closeModal();
  });

  const drop = $("wdImportDrop");
  drop.addEventListener("click", () => $("wdImportFile").click());
  drop.addEventListener("dragover",  e => { e.preventDefault(); drop.classList.add("drag-over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("drag-over"));
  drop.addEventListener("drop", e => {
    e.preventDefault();
    drop.classList.remove("drag-over");
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  $("wdImportFile").addEventListener("click", e => e.stopPropagation()); // 영역 클릭 → 파일 창 → 다시 영역 클릭으로 돌지 않게
  $("wdImportFile").addEventListener("change", e => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });

  $("wdImportConfirm").addEventListener("click", async e => {
    const btn  = e.currentTarget;
    const mine = seq;                // 누른 시점의 작업 — 기다리는 사이 창이 바뀌면 그만둔다
    const shown = rows;
    const picked = new Set(checked);
    if (!shown.some(r => canImport(r) && picked.has(r.key))) return;

    let outcome = "done"; // "done" | "changed"(그 사이 데이터가 바뀜) | "stale"(창이 바뀜)
    let written = 0;
    const ok = await runWrite(btn, async () => {
      // 쓰기 직전에 다시 읽어 대조 — 미리보기와 달라진 행이 있으면 쓰지 않고 다시 보여 준다
      const fresh = planImport(entries, await readWeddingAll());
      if (mine !== seq) { outcome = "stale"; return; }
      const before = new Map(shown.map(r => [r.key, r.state]));
      if (fresh.some(r => picked.has(r.key) && r.state !== before.get(r.key))) {
        rows = fresh;
        checked = new Set(fresh.filter(r => picked.has(r.key) && r.state === before.get(r.key) && canImport(r)).map(r => r.key));
        outcome = "changed";
        return;
      }
      const ops = buildImportOps(fresh, picked);
      await writeWeddingImport(ops);
      written = ops.length;
    }, "가져오기");
    if (!ok || outcome === "stale") return;

    if (outcome === "changed") {
      renderPreview();
      showToast("그 사이 데이터가 바뀌어 다시 비교했어요. 확인한 뒤 다시 눌러 주세요");
      return;
    }

    closeModal();
    showToast(`${written}건을 가져왔어요`);
    await Promise.all([fetchWeddingConfig(), fetchWeddingItems(), fetchWeddingTasks(), fetchWeddingVendors(), fetchWeddingEvents()]);
    animateNextRender();
    renderWeddingView();
  });
}
