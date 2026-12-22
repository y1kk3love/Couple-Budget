// ================================================================
// js/modals/weddingSettingsModal.js — 결혼 준비 설정 창 (날짜·시간·장소·검증 시트 링크)
// ================================================================

import state from "../state.js";
import { openOverlay, closeOverlay } from "../motion.js";
import { showToast, runWrite } from "../utils.js";
import { saveWeddingConfig } from "../weddingDb.js";
import { openWeddingImportModal } from "./weddingImportModal.js";
import { renderWeddingView } from "../views/wedding.js";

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

export function setupWeddingSettingsModal() {
  document.getElementById("wdSettingsClose").addEventListener("click", closeSettings);
  document.getElementById("weddingSettingsModal").addEventListener("click", e => {
    if (e.target.id === "weddingSettingsModal") closeSettings();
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
}
