// ================================================================
// js/modals/weddingModalShared.js — 결혼 입력 창들이 함께 쓰는 함수
// ================================================================

import { WEDDING_CATEGORIES } from "../constants.js";
import { escapeHtml } from "../utils.js";

// 선택 필드를 저장 데이터에 넣는다 — 값이 있거나, 원래 문서에 그 필드가 있었을 때만.
// (비어 있는 새 필드를 기존 문서마다 덧붙이지 않는다)
export function putOptional(data, key, value, orig) {
  const empty = value === "" || value === false || value == null;
  if (!empty) data[key] = value;
  else if (orig && key in orig) data[key] = value === false ? false : (value ?? "");
}

// 목록에 없는 분류 값(예전 값·직접 넣은 값)을 가진 문서를 열었을 때 그 값이 저장하며 사라지지 않게 선택지로 남긴다
export function categoryOptions(selected) {
  const known = WEDDING_CATEGORIES.some(c => c.id === selected);
  const extra = selected && !known ? `<option value="${escapeHtml(selected)}">${escapeHtml(selected)}</option>` : "";
  return WEDDING_CATEGORIES.map(c => `<option value="${c.id}">${c.name}</option>`).join("") + extra;
}
