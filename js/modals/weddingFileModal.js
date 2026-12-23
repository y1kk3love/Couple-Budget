// ================================================================
// js/modals/weddingFileModal.js — 결혼 서류 올리기·정보 수정 창과 보기 창
// 저장 방식은 weddingDb.js의 "서류" 설명 참고 (파일을 조각으로 나눠 Firestore에 담는다).
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay, animateNextRender, markOverlayDirty } from "../motion.js";
import { escapeHtml, showToast, showConfirm, runWrite, invalidField, icon, ownerName } from "../utils.js";
import {
  uploadWeddingFile, updateWeddingFile, deleteWeddingFile, readWeddingFileBytes, fetchWeddingFiles,
} from "../weddingDb.js";
import { checkFile, fileKind, safeMime, fmtSize, baseName, FILE_MAX } from "../weddingFileCalc.js";
import { renderWeddingView } from "../views/wedding.js";

const $ = id => document.getElementById(id);
const isOpen = el => !el.classList.contains("hidden") && !el.classList.contains("is-closing");

let editing = null;   // 정보를 고치는 중인 서류 (올리기면 null)
let picked  = [];     // 올리려고 고른 파일들 (File)
let openSeq = 0;      // 창을 열 때마다 +1 — 기다린 뒤 다른 창이 돼 있으면 그만둔다 (txModal과 같은 이유)

// ── 사진 줄이기 ───────────────────────────────────────────────
// 휴대폰 사진은 한 장에 3~8MB다. 계약서는 글자만 읽히면 되므로 긴 쪽 2400px(A4 한 장이 약 200dpi)·JPEG로
// 줄여서 올린다. 작은 사진·PDF·읽지 못한 형식은 원본 그대로 올린다.
const IMG_MAX_SIDE = 2400;
const IMG_KEEP_BELOW = 1.2 * 1024 * 1024;

async function prepareFile(file) {
  const mime = safeMime(file.type, file.name);
  const asIs = async () => ({ bytes: new Uint8Array(await file.arrayBuffer()), mime });
  if (fileKind(mime) !== "image" || mime === "image/gif" || file.size <= IMG_KEEP_BELOW) return asIs();
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, IMG_MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise(res => canvas.toBlob(res, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return asIs(); // 줄여도 작아지지 않으면 원본
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: "image/jpeg" };
  } catch {
    return asIs(); // 브라우저가 읽지 못하는 사진 — 원본 그대로
  }
}

// ── 올리기·정보 수정 창 ───────────────────────────────────────

function renderPicked() {
  const box = $("wdFileChosen");
  box.innerHTML = picked.map(f => {
    const bad = fileKind(f.type, f.name) === "other" ? "사진(JPG·PNG)이나 PDF만 올릴 수 있어요" : "";
    return `<div class="wd-file-chosen-row${bad ? " bad" : ""}">
      <span class="wd-file-chosen-name">${escapeHtml(f.name)}</span>
      <span class="wd-file-chosen-size">${bad ? escapeHtml(bad) : fmtSize(f.size)}</span>
    </div>`;
  }).join("");
  // 이름 칸은 한 개를 올릴 때만 — 여러 개면 파일 이름을 그대로 쓴다 (올린 뒤 하나씩 고칠 수 있다)
  $("wdFileNameRow").classList.toggle("hidden", !editing && picked.length > 1);
  $("wdFileSave").textContent = editing ? "저장" : picked.length > 1 ? `${picked.length}개 올리기` : "올리기";
}

export function openWeddingFileModal(file = null) {
  openSeq++;
  editing = file;
  picked = [];
  $("wdFileInput").value = "";
  $("wdFileProgress").textContent = "";
  $("wdFileModalTitle").textContent = file ? "서류 정보" : "서류 올리기";
  $("wdFilePickRow").classList.toggle("hidden", !!file);
  $("wdFileDelete").classList.toggle("hidden", !file);
  $("wdFileName").value = file?.name ?? "";
  $("wdFileMemo").value = file?.memo ?? "";
  // 연결할 예산 항목 — 지워진 항목에 연결돼 있던 서류는 그 값을 선택지로 남겨, 저장하며 조용히 끊지 않는다
  const sel = $("wdFileItem");
  const known = !file?.itemId || state.wedding.items.some(it => it.id === file.itemId);
  sel.innerHTML = `<option value="">연결 안 함</option>`
    + state.wedding.items.map(it => `<option value="${escapeHtml(it.id)}">${escapeHtml(it.name)}</option>`).join("")
    + (known ? "" : `<option value="${escapeHtml(file.itemId)}">(지워진 항목)</option>`);
  sel.value = file?.itemId ?? "";
  renderPicked();
  openOverlay($("weddingFileModal"));
}

const closeModal = () => closeOverlay($("weddingFileModal"));

async function refreshList() {
  await fetchWeddingFiles();
  animateNextRender(); // 새 행이 나타나고 지운 행이 빠진다 (다시 그리기 바로 앞에서만 유효)
  if (state.currentView === "wedding") renderWeddingView();
}

// 여러 파일을 차례로 올린다. 하나가 실패하면 거기서 멈추고, 이미 올라간 파일은 목록에서 빼 둔다
// (다시 눌렀을 때 같은 파일이 두 번 올라가지 않게).
async function uploadPicked(seq) {
  const itemId = $("wdFileItem").value;
  const memo = $("wdFileMemo").value.trim();
  const single = picked.length === 1;
  const progress = $("wdFileProgress");
  const total = picked.length;
  let done = 0;
  while (picked.length) {
    const f = picked[0];
    const label = total > 1 ? `${done + 1}/${total} ` : "";
    progress.textContent = `${label}준비하는 중…`;
    const { bytes, mime } = await prepareFile(f);
    const name = (single ? $("wdFileName").value.trim() : "") || baseName(f.name) || "이름 없는 서류";
    const bad = checkFile({ size: bytes.length, type: mime, name: f.name });
    if (bad) throw new Error(`${f.name}: ${bad}`);
    await uploadWeddingFile({ bytes, name, mime, itemId, memo, owner: state.currentUser?.email ?? null },
      (n, of) => { progress.textContent = `${label}올리는 중 ${Math.round(n / of * 100)}%`; });
    done++;
    picked.shift();
    if (seq === openSeq) renderPicked();
  }
  return done;
}

export function setupWeddingFileModal() {
  const overlay = $("weddingFileModal");
  $("wdFileClose").addEventListener("click", closeModal);
  overlay.addEventListener("click", e => { if (e.target === overlay) closeModal(); });

  $("wdFileInput").addEventListener("change", e => {
    picked = [...e.target.files];
    if (picked.length === 1 && !$("wdFileName").value.trim()) $("wdFileName").value = baseName(picked[0].name);
    renderPicked();
    if (picked.length) markOverlayDirty(overlay); // 파일을 고른 것도 입력이다 (실수로 닫을 때 확인)
  });

  $("wdFileSave").addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    const file = editing, seq = openSeq; // 누른 순간의 대상

    if (file) {
      // 정보 수정 — 바뀐 것만 쓴다
      const name = $("wdFileName").value.trim();
      if (!name) { invalidField($("wdFileName"), "이름을 입력하세요"); return; }
      const itemId = $("wdFileItem").value, memo = $("wdFileMemo").value.trim();
      const patch = {};
      if (name !== file.name) patch.name = name;
      if (itemId !== (file.itemId ?? "")) patch.itemId = itemId || null;
      if (memo !== file.memo) patch.memo = memo;
      if (Object.keys(patch).length && !(await runWrite(btn, () => updateWeddingFile(file.id, patch)))) return;
      if (seq === openSeq && isOpen(overlay)) closeModal();
      if (Object.keys(patch).length) { showToast("수정되었습니다"); await refreshList(); }
      return;
    }

    // 올리기
    if (!picked.length) { showToast("올릴 파일을 골라 주세요"); return; }
    const wrong = picked.find(f => fileKind(f.type, f.name) === "other");
    if (wrong) { showToast("사진(JPG·PNG)이나 PDF만 올릴 수 있어요"); return; }
    const tooBig = picked.find(f => fileKind(f.type, f.name) === "pdf" && f.size > FILE_MAX);
    if (tooBig) { showToast(checkFile({ size: tooBig.size, type: tooBig.type, name: tooBig.name })); return; }

    let done = 0, failed = null;
    btn.disabled = true; // 여러 파일을 차례로 올리는 동안 잠근다 (일부만 올라간 경우의 안내가 따로 필요해 runWrite를 쓰지 않는다)
    $("wdFileInput").disabled = true;
    const before = picked.length;
    try { done = await uploadPicked(seq); }
    catch (err) { failed = err; done = before - picked.length; console.error("서류 올리기 실패:", err); }
    finally {
      btn.disabled = false;
      $("wdFileInput").disabled = false;
      if (seq === openSeq) $("wdFileProgress").textContent = "";
    }

    if (failed) {
      const why = /^.+: /.test(failed.message ?? "") ? failed.message : "네트워크를 확인한 뒤 다시 눌러 주세요";
      showToast(done ? `${done}개는 올렸고 나머지는 올리지 못했어요 — ${why}` : `올리지 못했어요 — ${why}`);
      if (done) await refreshList();
      return; // 창은 그대로 — 남은 파일로 다시 시도할 수 있다
    }
    if (seq === openSeq && isOpen(overlay)) closeModal();
    showToast(done > 1 ? `서류 ${done}개를 올렸어요` : "서류를 올렸어요");
    await refreshList();
  });

  $("wdFileDelete").addEventListener("click", async e => {
    const btn = e.currentTarget;
    const file = editing, seq = openSeq;
    if (!file) return;
    if (!(await showConfirm(`'${file.name}'을(를) 지울까요?\n지우면 되돌릴 수 없어요.`, { confirmText: "삭제" }))) return;
    if (seq !== openSeq || !isOpen(overlay)) return;
    if (!(await runWrite(btn, () => deleteWeddingFile(file), "삭제"))) return;
    closeModal();
    showToast("삭제되었습니다");
    await refreshList();
  });

  // 보기 창 — 닫을 때 새 탭으로 열지 않은 Blob URL은 즉시 해제해 메모리를 돌려준다
  const view = $("weddingFileViewModal");
  const closeView = () => {
    closeOverlay(view);
    if (!openedInTab) {
      const url = viewUrl;
      setTimeout(() => { if (viewUrl === url && !openedInTab) releaseUrl(); }, 400);
    }
  };
  $("wdFileViewClose").addEventListener("click", closeView);
  view.addEventListener("click", e => { if (e.target === view) closeView(); });
}

// ── 보기 창 ───────────────────────────────────────────────────

let viewSeq = 0;
let viewUrl = null; // 지금 보여 주는 파일의 blob: 주소 — 닫거나 다른 파일을 열 때 놓아준다
let openedInTab = false; // "새 탭에서 열기"를 눌렀으면 새 탭이 주소를 쓰는 동안 놓지 않는다

function releaseUrl() {
  if (viewUrl) URL.revokeObjectURL(viewUrl);
  viewUrl = null;
  openedInTab = false;
}

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };
// 내려받을 때의 파일 이름 — 이름에 확장자가 없으면 형식에 맞게 붙인다
function downloadName(file) {
  const ext = EXT[file.mime];
  const clean = file.name.replace(/[\\/:*?"<>|]/g, "_");
  return !ext || new RegExp(`\\.${ext}$`, "i").test(clean) ? clean : `${clean}.${ext}`;
}

export async function openWeddingFileViewer(file) {
  const seq = ++viewSeq;
  const body = $("wdFileViewBody");
  const item = state.wedding.items.find(it => it.id === file.itemId)?.name ?? "";
  const kind = fileKind(file.mime, file.name);
  const meta = [item, (file.createdAt ?? "").slice(0, 10), file.owner ? ownerName(file.owner) : "", fmtSize(file.size)]
    .filter(Boolean).map(escapeHtml).join(" · ");
  $("wdFileViewTitle").textContent = file.name;
  const head = `<p class="wd-file-meta">${meta}</p>${file.memo ? `<p class="wd-file-memo">${escapeHtml(file.memo)}</p>` : ""}`;
  const editBtn = `<button type="button" class="filter-reset-btn" id="wdFileViewEdit">정보 수정·삭제</button>`;
  const bindEdit = () => body.querySelector("#wdFileViewEdit")?.addEventListener("click", () => {
    closeOverlay($("weddingFileViewModal"));
    openWeddingFileModal(file);
  });

  body.innerHTML = `${head}
    <div class="wd-file-stage" aria-busy="true"><span class="skeleton" style="width:100%;height:220px"></span></div>
    <div class="wd-file-actions">${editBtn}</div>`;
  bindEdit();
  openOverlay($("weddingFileViewModal"));

  let bytes;
  try { bytes = await readWeddingFileBytes(file); }
  catch (err) {
    if (seq !== viewSeq) return;
    console.error("서류 읽기 실패:", err);
    const why = err?.code === "file-incomplete" ? "파일 내용 일부를 찾지 못했어요. 다시 올려야 할 수 있어요." : "네트워크를 확인한 뒤 다시 열어 주세요.";
    body.querySelector(".wd-file-stage").outerHTML = `<div class="wd-file-stage"><p class="wd-empty-note">서류를 불러오지 못했어요. ${why}</p></div>`;
    return;
  }
  if (seq !== viewSeq) return; // 그 사이 다른 서류를 열었다

  releaseUrl();
  // 형식은 믿을 수 있는 것만 (safeMime) — 저장된 값이 바뀌어 있어도 앱 주소에서 실행되는 문서로 열리지 않는다
  viewUrl = URL.createObjectURL(new Blob([bytes], { type: safeMime(file.mime, file.name) }));
  const stage = kind === "image"
    ? `<img class="wd-file-img" src="${viewUrl}" alt="${escapeHtml(file.name)}" />`
    : `<div class="wd-file-doc">${icon("file", 40)}<span>${kind === "pdf" ? "PDF 문서" : "파일"} · ${fmtSize(file.size)}</span></div>`;
  const openLink = kind === "other" ? ""
    : `<a class="filter-apply-btn wd-file-link" id="wdFileOpenTab" href="${viewUrl}" target="_blank" rel="noopener">${icon("link", 14)}새 탭에서 열기</a>`;
  body.innerHTML = `${head}
    <div class="wd-file-stage">${stage}</div>
    <div class="wd-file-actions">
      ${openLink}
      <a class="filter-reset-btn wd-file-link" href="${viewUrl}" download="${escapeHtml(downloadName(file))}">${icon("download", 14)}내려받기</a>
      ${editBtn}
    </div>`;
  body.querySelector("#wdFileOpenTab")?.addEventListener("click", () => { openedInTab = true; });
  bindEdit();
}

/** 로그아웃할 때 — 고른 파일과 열어 둔 파일을 놓아준다 (같은 브라우저를 둘이 쓸 수 있다) */
export function resetWeddingFileUI() {
  viewSeq++;
  picked = [];
  editing = null;
  releaseUrl();
}
