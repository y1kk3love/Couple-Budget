// ================================================================
// js/utils.js — 공통 유틸리티 함수
// ================================================================

import state from "./state.js";

/** 숫자를 한국 원화 형식으로 포맷 (예: 1,234,000) */
export function fmtMoney(n) {
  return Math.abs(n).toLocaleString("ko-KR");
}

/** 숫자를 한국식 축약 형식으로 포맷 (예: 1.5만, 125만, 1.2억) */
export function fmtMoneyShort(n) {
  const abs = Math.abs(n);
  // 10 미만은 소수 첫째 자리까지, 그 이상은 반올림 정수
  const short = (v, unit) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + unit;
  if (abs >= 100_000_000) return short(abs / 100_000_000, "억");
  if (abs >= 10_000) {
    const man = abs / 10_000;
    if (Math.round(man) >= 10_000) return short(abs / 100_000_000, "억"); // 9,999.6만 → 1억
    return short(man, "만");
  }
  return abs.toLocaleString("ko-KR");
}

/** 사용자 입력 문자열을 innerHTML에 안전하게 넣기 위해 HTML 특수문자 이스케이프.
 *  거래 이름·메모·CSV 가맹점명처럼 사용자/외부에서 들어온 값을 출력할 때 사용. */
export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 연·월 → "YYYY-MM" (고정비 결정적 문서 ID, 월별 예산 키 등에 쓰는 형식) */
export function ymKey(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** 오늘 날짜를 YYYY-MM-DD 형식으로 반환 */
export function todayStr() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** 토스트 알림 표시 — 아래에서 스프링으로 떠오르고(.toast:not(.hidden)), 가라앉으며 사라진다(.toast-out).
 *  이미 떠 있는 동안 새 메시지가 오면 톡 튕겨(.toast-bump) 바뀐 것을 알린다.
 *  3초 동안 보인다 (토스 TDS 기준 — 2.2초는 긴 문장을 다 읽기 전에 사라졌다) */
// 애니메이션이 끝나기를 기다리는 타이머에 속도 배수(style.css의 --motion-scale)를 곱한다.
// motion.js의 motionScale()과 같은 값이다 — 이 파일은 Node 테스트에서도 불러오므로 motion.js를 import하지 않고 직접 읽는다.
const motionMs = base => {
  try { return Math.round(base * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-scale")) || 1)); }
  catch { return base; }
};

let toastTimer = null;
let toastOutTimer = null;
export function showToast(msg) {
  const toast = document.getElementById("toast");
  const showing = !toast.classList.contains("hidden") && !toast.classList.contains("toast-out");
  toast.textContent = msg;
  clearTimeout(toastTimer); // 연속 호출 시 이전 타이머가 새 토스트를 조기에 숨기는 것 방지
  clearTimeout(toastOutTimer);
  toast.classList.remove("toast-out", "toast-bump");
  if (showing) {
    void toast.offsetWidth; // 같은 클래스를 다시 붙여도 애니메이션이 재생되도록
    toast.classList.add("toast-bump");
  } else {
    toast.classList.remove("hidden");
  }
  toastTimer = setTimeout(() => {
    toast.classList.add("toast-out");
    toastOutTimer = setTimeout(() => toast.classList.add("hidden"), motionMs(180));
  }, 3000);
}

/** 저장·삭제 버튼 공통 실행기.
 *  - 쓰기가 끝날 때까지 버튼을 잠가 연타로 인한 중복 저장을 막는다
 *  - 실패하면 콘솔 기록 + "<action>에 실패했습니다" 토스트
 *  - 성공 여부를 반환 → 호출부는 true일 때만 모달을 닫는다 (실패 시 입력 보존 규칙)
 *  ⚠ 잠금은 클릭 직후 동기적으로 걸려야 하므로 이 함수보다 앞에 await를 두지 말 것.
 *    (showConfirm처럼 화면 전체를 덮는 대기는 괜찮다 — 그동안 버튼을 누를 수 없다)
 *  사용: if (!(await runWrite(btn, () => saveX(data)))) return; */
export async function runWrite(button, write, action = "저장") {
  if (button?.disabled) return false;
  // 글자만 있는 버튼은 진행 중임을 글자로도 알린다 (흐려지기만 하면 눌렸는지 알기 어렵다)
  const label = button && !button.children.length ? button.textContent : null;
  if (button) {
    button.disabled = true;
    if (label !== null) button.textContent = `${action} 중…`;
  }
  // 연결이 끊겼거나 느리면 Firestore 쓰기는 서버가 확인할 때까지 끝나지 않는다. 예전에는 버튼만 흐려진 채
  // 아무 안내가 없어, 실패한 줄 알고 다시 입력하면 연결이 돌아왔을 때 두 건이 다 올라갔다.
  const SLOW_MSG = "연결이 느려요. 저장을 계속 시도하고 있어요 — 다시 입력하지 않아도 돼요";
  if (navigator.onLine === false) showToast("오프라인이에요. 연결되면 이어서 저장돼요 — 다시 입력하지 않아도 돼요");
  const slowTimer = setTimeout(() => {
    // 쓰기 도중 확인 창(상대가 고친 내용을 덮어쓸지 등)에 머무는 중이면 느린 게 아니다
    if (!document.querySelector(".confirm-overlay:not(.is-closing)")) showToast(SLOW_MSG);
  }, SLOW_WRITE_MS);
  try {
    await write();
    return true;
  } catch (err) {
    console.error(`${action} 실패:`, err);
    showToast(writeErrorMessage(err, action));
    return false;
  } finally {
    clearTimeout(slowTimer);
    if (button) {
      button.disabled = false;
      if (label !== null) button.textContent = label;
    }
  }
}
const SLOW_WRITE_MS = 7000;

// 실패 원인에 맞는 안내 — 예전에는 상대가 지운 항목을 저장할 때도 "네트워크를 확인"이라고 했다
function writeErrorMessage(err, action) {
  const code = String(err?.code ?? err?.message ?? "");
  if (/not-found/.test(code)) return `${action}하지 못했어요. 상대가 이미 지운 항목일 수 있어요`;
  if (/permission-denied|unauthenticated/.test(code)) return `${action} 권한이 없어요. 다시 로그인해 주세요`;
  return `${action}에 실패했습니다. 네트워크를 확인해주세요`;
}

/** 입력 검증 실패 — 안내만 띄우면 어느 칸인지 알 수 없어(키패드에 가려지기도 한다),
 *  그 칸에 포커스를 주고 빨간 테두리로 표시한다. 다시 입력하면 표시가 사라진다. */
export function invalidField(input, msg) {
  showToast(msg);
  if (!input) return;
  const clear = () => {
    input.classList.remove("invalid");
    input.removeAttribute("aria-invalid");
    input.removeEventListener("input", clear);
    input.removeEventListener("change", clear);
  };
  input.classList.add("invalid");
  input.setAttribute("aria-invalid", "true");
  input.addEventListener("input", clear);
  input.addEventListener("change", clear);
  input.focus();
}

/** root 안에 사용자가 입력 중이거나 아직 반영하지 않은 값이 있는지.
 *  innerHTML로 그린 폼은 그릴 때의 값이 defaultValue/defaultChecked/defaultSelected로 남으므로,
 *  그것과 다르면 "입력 중"이다. 실시간 동기화가 화면을 다시 그려 입력을 날리지 않게 확인할 때 쓴다.
 *  끌어서 순서를 바꾸는 중인 행(.drag-lift)도 입력 중으로 본다 — 다시 그리면 손가락 아래 행이 사라진다. */
export function hasUnsavedInput(root) {
  if (root.querySelector(".drag-lift")) return true;
  return [...root.querySelectorAll("input, textarea, select")].some(el => {
    if (el === document.activeElement) return true;
    if (el.type === "checkbox" || el.type === "radio") return el.checked !== el.defaultChecked;
    if (el.tagName === "SELECT") {
      const def = [...el.options].findIndex(o => o.defaultSelected);
      return el.selectedIndex !== (def === -1 ? 0 : def);
    }
    return el.value !== el.defaultValue;
  });
}

/** 금액 입력 빠른 버튼 그룹(.amount-presets) 바인딩.
 *  컨테이너의 data-target 속성으로 input id를 지정.
 *  data-add: 현재값에 누적, data-clear: 빈 값으로 초기화.
 *  컨테이너에 한 번만 건다(위임) — 내역 창처럼 버튼을 나중에 다시 그려도 동작한다. */
export function setupAmountPresets(container) {
  const input = document.getElementById(container.dataset.target);
  if (!input) return;

  container.addEventListener("click", e => {
    const btn = e.target.closest(".preset-btn");
    if (!btn || !container.contains(btn)) return;
    if (btn.dataset.add) {
      const cur = parseInt(input.value) || 0;
      input.value = cur + parseInt(btn.dataset.add);
    } else if (btn.dataset.clear) {
      input.value = "";
    }
    // 직접 입력한 것과 똑같이 알린다 — 금액 읽기 표시(setupAmountHints)와 "입력 중" 판단이 이 이벤트를 본다
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });
}

/** 금액을 읽기 쉽게 — 35000000 → "3,500만원", 1234500 → "123만 4,500원", 150000000 → "1억 5,000만원" */
export function fmtMoneyReading(n) {
  const v = Math.abs(Math.round(Number(n) || 0));
  const eok = Math.floor(v / 100_000_000), man = Math.floor((v % 100_000_000) / 10_000), rest = v % 10_000;
  const parts = [];
  if (eok)  parts.push(`${eok.toLocaleString("ko-KR")}억`);
  if (man)  parts.push(`${man.toLocaleString("ko-KR")}만`);
  if (rest || !parts.length) parts.push(rest.toLocaleString("ko-KR"));
  return parts.join(" ") + "원";
}

/** 금액 입력칸(input[data-money]) 아래에 읽기 표시를 단다.
 *  숫자 입력칸은 쉼표를 보여 주지 않아 35000000의 0을 눈으로 세야 했다.
 *  입력할 때마다, 그리고 창이 열릴 때(값을 코드로 채운 경우) 갱신한다. */
export function setupAmountHints() {
  const update = input => {
    const wrap = input.closest(".amount-input-wrap");
    if (!wrap) return;
    let hint = wrap.nextElementSibling?.classList.contains("amount-hint") ? wrap.nextElementSibling : null;
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "amount-hint";
      hint.setAttribute("aria-live", "polite");
      wrap.after(hint);
    }
    const v = parseInt(input.value) || 0;
    hint.textContent = v >= 1000 ? fmtMoneyReading(v) : "";
  };
  document.addEventListener("input", e => { if (e.target.matches?.("input[data-money]")) update(e.target); });
  // 창이 열릴 때 — .hidden이 빠지는 것을 보고, 값 채우기가 끝난 뒤(다음 작업) 갱신
  new MutationObserver(records => {
    for (const r of records) {
      if (!r.target.classList.contains("modal-overlay") || r.target.classList.contains("hidden")) continue;
      setTimeout(() => r.target.querySelectorAll("input[data-money]").forEach(update), 0);
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
}

/** 이메일 → 표시 이름. 예산안에 설정한 표시 이름이 있으면 그것을,
 *  없으면 이메일 아이디 부분을 사용한다. (목록 작성자 태그, 사람별 통계) */
export function ownerName(email) {
  if (!email) return "";
  const plan = state.budgetPlans?.find(p => p.id === email);
  return plan?.name || email.split("@")[0];
}

/** 네이티브 confirm() 대체 — 토스식 확인 다이얼로그.
 *  사용: if (!(await showConfirm("삭제할까요?", { confirmText: "삭제" }))) return;
 *  altText를 주면 버튼이 셋이 되고(세로로 쌓임) 그 버튼은 "alt"를 돌려준다:
 *    true = 확인, "alt" = 다른 선택, false = 취소(Esc·배경 누르기 포함) */
export function showConfirm(message, { confirmText = "확인", cancelText = "취소", altText = null, danger = true } = {}) {
  return new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay confirm-overlay";
    // .modal-scrim: 배경막 — 클릭은 통과해 아래 오버레이가 받는다(배경 누르면 취소)
    overlay.innerHTML = `
      <div class="modal-scrim"></div>
      <div class="confirm-box" role="alertdialog" aria-modal="true" aria-label="${escapeHtml(message)}">
        <p class="confirm-msg">${escapeHtml(message)}</p>
        <div class="confirm-actions${altText ? " stacked" : ""}">
          <button type="button" class="confirm-cancel">${escapeHtml(cancelText)}</button>
          ${altText ? `<button type="button" class="confirm-alt">${escapeHtml(altText)}</button>` : ""}
          <button type="button" class="confirm-ok${danger ? " danger" : ""}">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    const prevFocus = document.activeElement;
    let settled = false;
    const done = ok => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey, true);
      // 결과는 바로 돌려주고, 창은 작아지며 사라진 뒤 제거한다 (.is-closing — style.css 모션)
      overlay.classList.add("is-closing");
      setTimeout(() => overlay.remove(), motionMs(200));
      if (prevFocus instanceof HTMLElement) prevFocus.focus(); // 원래 위치로 포커스 복원
      resolve(ok);
    };
    // Esc → 취소 (capture 단계에서 가로채 app.js의 전역 Esc 핸들러보다 먼저 처리)
    const onKey = e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener("keydown", onKey, true);
    overlay.querySelector(".confirm-cancel").addEventListener("click", () => done(false));
    overlay.querySelector(".confirm-ok").addEventListener("click", () => done(true));
    overlay.querySelector(".confirm-alt")?.addEventListener("click", () => done("alt"));
    overlay.addEventListener("click", e => { if (e.target === overlay) done(false); });
    document.body.appendChild(overlay);
    overlay.querySelector(".confirm-ok").focus(); // Enter로 바로 확인 가능
  });
}

/** 글자 내용을 파일로 내려받기 */
export function downloadFile(filename, text, type) {
  const blob = new Blob([text], { type });
  const a    = document.createElement("a");
  a.href     = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 2차원 배열을 CSV 파일로 다운로드. BOM을 붙여 엑셀에서 한글이 깨지지 않게 한다. */
export function downloadCSV(filename, rows) {
  const esc = v => {
    let s = String(v ?? "");
    // 엑셀 수식 주입 방지 — 수식으로 해석될 수 있는 선행 문자는 텍스트로 고정
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  downloadFile(filename, "\uFEFF" + rows.map(r => r.map(esc).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

// 듀오톤 아이콘 한 벌 — 통일된 라운드 선(1.8) + 은은한 반투명 채움(0.14)으로 입체감을 준다.
// 색은 글자색(currentColor)을 따르므로 라이트/다크 테마와 배너/빈 상태 색에 자연스럽게 맞는다.
const ICONS = {
  heart:     '<path d="M19.8 5.6a5 5 0 0 0-7.1 0L12 6.3l-.7-.7a5 5 0 0 0-7.1 7.1l.7.7L12 20.5l7.1-7.1.7-.7a5 5 0 0 0 0-7.1Z" fill="currentColor" fill-opacity="0.18"/>',
  receipt:   '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" fill="currentColor" fill-opacity="0.12"/><path d="M14 8H8M16 12H8M13 16H8"/>',
  alert:     '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" fill="currentColor" fill-opacity="0.14"/><path d="M12 9v4M12 17h.01"/>',
  search:    '<circle cx="11" cy="11" r="7.5" fill="currentColor" fill-opacity="0.14"/><path d="m21 21-4.3-4.3"/>',
  checklist: '<rect x="5" y="4" width="14" height="17" rx="3" fill="currentColor" fill-opacity="0.12"/><rect width="7" height="3.5" x="8.5" y="2" rx="1.2" fill="currentColor" fill-opacity="0.22"/><path d="M12 11h4M12 15.5h4M8.5 11h.01M8.5 15.5h.01"/>',
  building:  '<rect width="15" height="19" x="4.5" y="2.5" rx="2.5" fill="currentColor" fill-opacity="0.12"/><path d="M9.5 21.5v-4h5v4M8.5 6.5h.01M15.5 6.5h.01M12 6.5h.01M12 10.5h.01M12 14h.01M15.5 10.5h.01M15.5 14h.01M8.5 10.5h.01M8.5 14h.01"/>',
  wallet:    '<rect x="3" y="6" width="18" height="14" rx="3.5" fill="currentColor" fill-opacity="0.12"/><path d="M19 6V4.5a1.5 1.5 0 0 0-1.5-1.5H6a3 3 0 0 0-3 3"/><rect x="14.5" y="11" width="6.5" height="4" rx="1.5" fill="currentColor" fill-opacity="0.2"/>',
  calendar:  '<rect width="18" height="16.5" x="3" y="4.5" rx="3.5" fill="currentColor" fill-opacity="0.12"/><path d="M8 2.8v3M16 2.8v3M3 9.8h18"/>',
  chevron:   '<path d="m6 9 6 6 6-6"/>',
  copy:      '<rect width="13" height="13" x="8.5" y="8.5" rx="2.5" fill="currentColor" fill-opacity="0.14"/><path d="M4.5 15.5c-1.1 0-2-.9-2-2v-9c0-1.1.9-2 2-2h9c1.1 0 2 .9 2 2"/>',
  link:      '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v5.5a2.5 2.5 0 0 1-2.5 2.5h-10A2.5 2.5 0 0 1 3 18.5v-10A2.5 2.5 0 0 1 5.5 6H11" fill="currentColor" fill-opacity="0.1"/>',
  image:     '<rect width="18" height="18" x="3" y="3" rx="3" fill="currentColor" fill-opacity="0.12"/><circle cx="9" cy="9" r="1.8" fill="currentColor" fill-opacity="0.28"/><path d="m21 15.5-3.2-3.2a2 2 0 0 0-2.8 0L6.5 21"/>',
  file:      '<path d="M14.5 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V7.5Z" fill="currentColor" fill-opacity="0.12"/><path d="M14 2v5a1 1 0 0 0 1 1h5M10 10H8M16 13.5H8M16 17H8"/>',
  download:  '<rect x="3" y="14.5" width="18" height="6.5" rx="2.5" fill="currentColor" fill-opacity="0.14"/><path d="m8 10.5 4 4 4-4M12 14.5V3.5"/>',
};
/** 아이콘 SVG 문자열 — name은 ICONS의 키(코드가 정한 값만 넘긴다), size는 px */
export function icon(name, size = 16) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ""}</svg>`;
}

/** 빈 상태 HTML 반환 — 조용한 선 아이콘 + 부드러운 문구 */
export function emptyStateHTML(msg, iconName = "receipt") {
  return `
    <div class="empty-state">
      <span class="empty-icon">${icon(iconName, 32)}</span>
      <p>${msg}</p>
    </div>`;
}

// 카테고리별 미니 선형 SVG (토스식 파스텔 스퀘어클 배지용 — 이모지 없이 일관된 굵기 1.9)
const CAT_ICONS = {
  // 지출
  food:      '<path d="M7 3v6.5a2.5 2.5 0 0 0 5 0V3M9.5 3v18M17 3v18M17 3c2 1 3 3.5 3 6s-1 4.5-3 4.5"/>',
  transport: '<rect x="4" y="5" width="16" height="12" rx="3"/><path d="M4 11h16M7.5 17v2M16.5 17v2M7.5 14h.01M16.5 14h.01"/>',
  housing:   '<path d="M3 10.5 12 3l9 7.5M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5M10 21v-5.5h4V21"/>',
  rent:      '<circle cx="8.5" cy="14.5" r="4"/><path d="M11.5 11.5 20 3M17 6l2.5 2.5M14.5 8.5 17 11"/>',
  mgmt:      '<path d="M13 2.5 5 13h6.5L10.5 21.5 19 11h-6.5L13 2.5Z"/>',
  health:    '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>',
  shopping:  '<path d="M6 8h12l-1 12H7L6 8ZM9 8V6.5a3 3 0 0 1 6 0V8"/>',
  culture:   '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5V7Z"/><path d="M10 5v14" stroke-dasharray="2 2"/>',
  sub:       '<path d="M17.5 8.5A6.5 6.5 0 0 0 6.2 9.5M6.5 15.5a6.5 6.5 0 0 0 11.3-1M17.5 5v3.5H14M6.5 19v-3.5H10"/>',
  beauty:    '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M18.5 16v4M16.5 18h4"/>',
  edu:       '<path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H12v16H5.5A2.5 2.5 0 0 0 3 21V6.5ZM21 6.5A2.5 2.5 0 0 0 18.5 4H12v16h6.5a2.5 2.5 0 0 1 2.5 1V6.5Z"/>',
  etc:       '<path d="M4 11V5.5A1.5 1.5 0 0 1 5.5 4H11l8.5 8.5a2 2 0 0 1 0 2.8l-4.2 4.2a2 2 0 0 1-2.8 0L4 11Z"/><circle cx="8.5" cy="8.5" r="1" fill="currentColor" stroke="none"/>',
  // 수입
  salary:    '<rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>',
  extra:     '<path d="m4 16.5 5.5-5.5 3.5 3.5L20 7.5M15 7.5h5v5"/>',
  transfer:  '<path d="M5 8.5h14m0 0-3-3m3 3-3 3M19 15.5H5m0 0 3-3m-3 3 3 3"/>',
  etc_in:    '<circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  // 결혼
  venue:     '<path d="M5 20V10a7 7 0 0 1 14 0v10M3 20h18M9.5 20v-4.5a2.5 2.5 0 0 1 5 0V20"/>',
  sdm:       '<rect x="3" y="7" width="18" height="12.5" rx="3"/><path d="M8.5 7 10 4.5h4L15.5 7"/><circle cx="12" cy="13.2" r="2.8"/>',
  jewelry:   '<circle cx="12" cy="14.5" r="5.5"/><path d="M9.5 7 12 4.2 14.5 7 12 9Z"/>',
  attire:    '<path d="M12 5.5a1.8 1.8 0 1 0-1.8-1.8M12 5.5V7l7.5 4.2a1.5 1.5 0 0 1-.8 2.8H5.3a1.5 1.5 0 0 1-.8-2.8L12 7Z"/><path d="M6 14v5h12v-5"/>',
  honeymoon: '<path d="M3 11.5 20.5 4.5 13.5 22l-2.5-7.5L3 11.5Z"/>',
  appliance: '<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 17v3"/>',
  house:     '<path d="M3 10.5 12 3l9 7.5M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5M10 21v-5.5h4V21"/>',
  invite:    '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7.5 8 5.5 8-5.5"/>',
  flower:    '<circle cx="12" cy="9.5" r="2.2"/><path d="M12 4.5a2.3 2.3 0 0 1 2.2 2.8 2.3 2.3 0 0 1 2.6 2.2 2.3 2.3 0 0 1-2.6 2.2 2.3 2.3 0 0 1-4.4 0 2.3 2.3 0 0 1-2.6-2.2 2.3 2.3 0 0 1 2.6-2.2A2.3 2.3 0 0 1 12 4.5ZM12 14v7M9.5 18.5c1-1 2.5-1 2.5-1"/>',
  family:    '<circle cx="9" cy="8.5" r="2.5"/><path d="M4 19a5 5 0 0 1 10 0"/><circle cx="16.5" cy="9.5" r="2"/><path d="M15.5 18.5a4 4 0 0 1 4.5-3"/>',
  snap:      '<rect x="3" y="7" width="18" height="12.5" rx="3"/><path d="M8.5 7 10 4.5h4L15.5 7"/><circle cx="12" cy="13.2" r="2.8"/>',
  mc:        '<rect x="9" y="3.5" width="6" height="9.5" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>',
  gift:      '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M3 7h18v3H3ZM12 7v13M12 7c-1-2.5-4-2.5-4 0h4Zm0 0c1-2.5 4-2.5 4 0h-4Z"/>',
  etc_w:     '<path d="M19.5 6a4.5 4.5 0 0 0-6.4 0L12 7.1 10.9 6a4.5 4.5 0 0 0-6.4 6.4L12 20l7.5-7.6a4.5 4.5 0 0 0 0-6.4Z"/>',
};

/** 34×34 토스식 파스텔 카테고리 배지 HTML (aria-hidden) */
export function catBadge(catId, color) {
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(color ?? "") ? color : "#c5c5b9";
  const glyph = CAT_ICONS[catId] ?? CAT_ICONS.etc;
  return `<span class="cat-badge" style="--cat:${safeColor}" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${glyph}</svg></span>`;
}
