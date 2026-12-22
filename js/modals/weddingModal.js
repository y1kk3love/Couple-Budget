// ================================================================
// js/modals/weddingModal.js — 결혼 입력 창 모음 — 창마다 파일이 따로 있고, 여기서 한꺼번에 내보낸다
// ================================================================

import { setupWeddingSettingsModal } from "./weddingSettingsModal.js";
import { setupWeddingItemModal } from "./weddingItemModal.js";
import { setupWeddingTaskModal } from "./weddingTaskModal.js";
import { setupWeddingVendorModal } from "./weddingVendorModal.js";
import { setupWeddingEventModal } from "./weddingEventModal.js";

export { openWeddingSettingsModal } from "./weddingSettingsModal.js";
export { openWeddingItemModal } from "./weddingItemModal.js";
export { openWeddingTaskModal } from "./weddingTaskModal.js";
export { openWeddingVendorModal } from "./weddingVendorModal.js";
export { openWeddingEventModal } from "./weddingEventModal.js";

export function setupWeddingModals() {
  setupWeddingSettingsModal();
  setupWeddingItemModal();
  setupWeddingTaskModal();
  setupWeddingVendorModal();
  setupWeddingEventModal();
}
