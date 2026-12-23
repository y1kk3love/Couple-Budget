// ================================================================
// js/views/weddingFiles.js — 결혼 서류 세그먼트 (계약서 사진·PDF)
// wedding.js(셸)가 세그먼트 컨테이너를 넘겨 호출한다. 목록은 정보 문서만 읽은 것이고,
// 파일 내용은 행을 눌러 열 때 읽는다 (weddingFileModal.js의 보기 창).
// ================================================================

import state from "../state.js";
import { escapeHtml, emptyStateHTML, icon, ownerName } from "../utils.js";
import { fileKind, fmtSize, FILE_QUOTA } from "../weddingFileCalc.js";
import { openWeddingFileModal, openWeddingFileViewer } from "../modals/weddingFileModal.js";

// "2030-01-05T…" → "1월 5일" (올해가 아니면 연도도)
function shortDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "";
  const y = Number(m[1]);
  return `${y === new Date().getFullYear() ? "" : `${y}년 `}${Number(m[2])}월 ${Number(m[3])}일`;
}

export function renderFilesSegment(container) {
  const files = state.wedding.files;
  const itemName = id => state.wedding.items.find(it => it.id === id)?.name ?? "";
  const total = files.reduce((n, f) => n + f.size, 0);

  const rows = files.map(f => {
    const kind = fileKind(f.mime, f.name);
    const meta = [itemName(f.itemId), shortDate(f.createdAt), f.owner ? ownerName(f.owner) : "", f.memo]
      .filter(Boolean).map(escapeHtml).join(" · ");
    return `
      <div class="wd-vendor-row wd-file-row" data-wd-file="${escapeHtml(f.id)}" data-flip-key="${escapeHtml(f.id)}" role="button" tabindex="0"
        aria-label="${escapeHtml(f.name)} 열기">
        <span class="wd-file-ico ${kind === "image" ? "img" : "pdf"}">${icon(kind === "image" ? "image" : "file", 18)}</span>
        <div class="fixed-info">
          <div class="fixed-name">${escapeHtml(f.name)} ${kind === "pdf" ? `<span class="tag fixed">PDF</span>` : ""}</div>
          ${meta ? `<div class="fixed-meta">${meta}</div>` : ""}
        </div>
        <div class="wd-file-size">${fmtSize(f.size)}</div>
      </div>`;
  }).join("");

  // 무료 저장 한도(전체 1GB)의 절반을 넘기면 알린다 — 가계부 데이터와 같은 곳을 쓴다
  const quota = total > FILE_QUOTA / 2
    ? `<p class="wd-empty-note">서류가 ${fmtSize(total)}를 차지하고 있어요. 무료 저장 한도는 전체 1GB예요 — 필요 없는 파일은 지워 주세요.</p>`
    : "";
  const list = files.length ? `
    <div class="list-group" data-flip-key="files/all">
      <div class="list-date-header"><span>서류 ${files.length}개</span><span>${fmtSize(total)}</span></div>
      ${rows}
    </div>` : "";
  const empty = files.length ? "" : state.wedding.filesError
    ? emptyStateHTML(`서류 목록을 불러오지 못했어요<br><span class="empty-hint">${state.wedding.filesError === "permission-denied"
        ? "Firebase 보안 규칙에 wedding_guests가 빠져 있어요 — firestore.rules를 콘솔에 다시 붙여 넣어야 해요"
        : "네트워크를 확인한 뒤 탭을 다시 열어 주세요"}</span>`, "alert")
    : emptyStateHTML(`올린 서류가 없어요<br><span class="empty-hint">계약서 사진이나 PDF를 올려 두면 둘이 같이 볼 수 있어요</span>`, "file");

  container.innerHTML = `
    ${quota}${list}${empty}
    <button class="add-fixed-btn" id="wdFileAddBtn">+ 서류 올리기</button>`;

  container.querySelector("#wdFileAddBtn").addEventListener("click", () => openWeddingFileModal(null));
  container.querySelectorAll("[data-wd-file]").forEach(el =>
    el.addEventListener("click", () => {
      const f = state.wedding.files.find(x => x.id === el.dataset.wdFile);
      if (f) openWeddingFileViewer(f);
    })
  );
}
