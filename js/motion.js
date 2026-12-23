// ================================================================
// js/motion.js — 모션 공통 (iOS·토스 참고)
// - 움직임은 transform·opacity만 (레이아웃을 다시 계산하지 않아 부드럽다)
// - 운영체제의 '동작 줄이기'를 켜면 JS 애니메이션은 건너뛰고, CSS 쪽은 style.css의
//   prefers-reduced-motion 규칙이 길이·지연을 0으로 만든다
// - 이 모듈은 다른 앱 모듈을 import하지 않는다 (utils 등에서 자유롭게 가져다 쓰도록)
// ================================================================

const reduceMq = matchMedia("(prefers-reduced-motion: reduce)");
export const reducedMotion = () => reduceMq.matches;

// 속도 배수 — style.css :root의 --motion-scale을 그대로 읽는다 (CSS와 JS가 한 값으로 같이 움직인다).
// 부를 때마다 읽으므로, 목업 검사가 기준 속도(1)로 바꿔 놓아도 바로 따라간다.
export function motionScale() {
  try { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-scale")) || 1; }
  catch { return 1; }
}
// 기준 시간(ms)에 배수를 곱한 실제 시간. 이 파일의 *_MS 상수와 숫자는 모두 기준값이다 —
// 타이머·Element.animate·인라인 transition에 넣을 때는 반드시 ms()를 거친다.
const ms = base => Math.round(base * motionScale());

// style.css의 --ease-out과 같은 곡선 (JS 전환·애니메이션은 CSS 변수를 곡선으로 쓸 수 없는 곳이 있다)
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

// ── 오버레이(모달·바텀시트) 열기/닫기 ─────────────────────────
// 닫을 때 바로 숨기지 않고 .is-closing으로 퇴장 애니메이션(시트는 아래로, 팝업은 작아지며
// 사라짐)을 재생한 뒤 .hidden을 붙인다. 닫는 중에 다시 열면 퇴장을 취소한다.

const CLOSE_MS = 240; // 가장 긴 퇴장(시트 240ms) — 팝업 160ms, 배경막 200ms
const closeTimers = new WeakMap();

// 배경막은 오버레이의 첫 자식 요소(.modal-scrim). 예전엔 ::before라 JS가 투명도를 직접 바꿀 수 없어
// 오버레이의 CSS 변수(--scrim)를 매 이동마다 바꿨고, 모달 전체의 스타일을 다시 계산했다.
function ensureScrim(overlay) {
  let scrim = overlay.querySelector(":scope > .modal-scrim");
  if (!scrim) {
    scrim = document.createElement("div");
    scrim.className = "modal-scrim";
    overlay.prepend(scrim);
  }
  return scrim;
}

function resetSheet(overlay) {
  const sheet = overlay.querySelector(":scope > .modal");
  if (sheet) { sheet.style.transform = ""; sheet.style.transition = ""; }
  const scrim = overlay.querySelector(":scope > .modal-scrim");
  if (scrim) { scrim.style.opacity = ""; scrim.style.transition = ""; }
  delete overlay.dataset.dismissed;
}

export function openOverlay(overlay) {
  // 이미 열려 있는 창을 다시 채우는 경우(이력 패널에서 다른 내역 열기)는 뒤로가기 항목을 또 쌓지 않는다
  const wasOpen = !overlay.classList.contains("hidden") && !overlay.classList.contains("is-closing");
  const t = closeTimers.get(overlay);
  if (t) { clearTimeout(t); closeTimers.delete(overlay); }
  overlay.classList.remove("is-closing");
  ensureScrim(overlay);
  resetSheet(overlay);
  delete overlay.dataset.dirty; // 새로 열면 "입력한 내용 있음" 표시를 지운다 (아래 닫힘 확인)
  overlay.classList.remove("hidden");
  if (!wasOpen) {
    layerOpened();
    focusInto(overlay);
  }
}

// ── 창을 열고 닫을 때의 포커스 (키보드·화면 낭독기) ─────────────
// 예전에는 창을 열어도 포커스가 뒤 화면에 남아, Tab이 가려진 화면을 돌았고 닫은 뒤에는 어디에 있는지 잃었다.
// 열 때: 창을 연 요소를 기억하고, 여는 코드가 입력칸에 포커스를 주지 않았으면 창 자체에 준다
//        (입력칸에 자동으로 주지 않는 이유: 폰에서 키패드가 불쑥 올라온다).
// 닫을 때: 기억해 둔 요소로 돌려준다 (그 사이 화면이 다시 그려져 사라졌으면 그대로 둔다).
const openers = new WeakMap();

function focusInto(overlay) {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && !overlay.contains(active)) openers.set(overlay, active);
  const modal = overlay.querySelector(":scope > .modal");
  if (!modal) return;
  modal.tabIndex = -1;
  // 여는 코드가 openOverlay 바로 뒤에 금액 칸 등에 포커스를 줄 수 있으니 한 박자 뒤에 확인
  setTimeout(() => {
    if (overlay.classList.contains("hidden") || overlay.contains(document.activeElement)) return;
    modal.focus({ preventScroll: true });
  }, 0);
}

function restoreFocus(overlay) {
  const opener = openers.get(overlay);
  openers.delete(overlay);
  if (!opener?.isConnected || !overlay.contains(document.activeElement)) return;
  if (opener.matches("input, textarea, select")) return; // 입력칸으로 돌려주면 폰에서 키패드가 다시 뜬다
  opener.focus({ preventScroll: true });
}

// ── 뒤로가기로 창 닫기 ────────────────────────────────────────
// 안드로이드의 뒤로 버튼(아이폰은 화면 가장자리 쓸기)을 누르면 예전에는 열린 입력 창이 닫히는 대신
// 앱 자체가 이전 페이지로 넘어갔다. 창·서랍을 열 때 방문 기록에 항목을 하나 쌓아 두고,
// 뒤로가기(popstate)가 오면 맨 위 창을 닫는다. 화면에서 직접 닫으면 쌓아 둔 항목을 되돌린다(history.back).
// 쌓은 항목이 없을 때의 뒤로가기는 건드리지 않는다 — 평소처럼 앱을 벗어난다.
let layersPushed = 0;       // 내가 쌓아 둔 항목 수
let ownBacks = 0;           // 내가 부른 history.back()이 일으킬 popstate 수 (무시한다)
let closingFromBack = false; // 뒤로가기로 닫는 중 — 항목은 브라우저가 이미 뺐으니 또 되돌리지 않는다

let pendingPush = 0;        // 내가 부른 back이 끝나기 전에 열린 창 수 — back이 끝난 뒤에 쌓는다

function pushLayer() {
  try { history.pushState({ couplebudgetLayer: true }, ""); layersPushed++; } catch { /* 기록을 쓸 수 없는 환경 */ }
}
/** 창·서랍이 열렸다 (서랍은 app.js가 부른다) */
export function layerOpened() {
  // history.back()은 나중에 실행되는데, "부른 시점의 위치"에서 한 칸 물러난다. 그 사이에 pushState를 하면
  // 새 항목을 지나쳐 바닥까지 내려가고, 계수가 어긋나 그 뒤로는 창을 닫을 때 앱 페이지를 벗어났다
  // (통계 → 카테고리 상세 → 행: 상세를 닫자마자 수정 창을 연다). 내 back이 끝날 때까지 쌓기를 미룬다.
  if (ownBacks > 0) { pendingPush++; return; }
  pushLayer();
}
/** 창·서랍을 화면에서 닫았다 */
export function layerClosed() {
  if (closingFromBack) return;
  if (pendingPush > 0) { pendingPush--; return; } // 아직 쌓지 않은 창 — 되돌릴 항목이 없다
  if (layersPushed <= 0) return;
  layersPushed--;
  ownBacks++;
  try { history.back(); } catch { ownBacks--; }
}

/** 뒤로가기 처리 등록 — closeDrawer(): 서랍이 열려 있으면 닫고 true를 돌려준다 (app.js) */
export function setupBackToClose(closeDrawer = () => false) {
  addEventListener("popstate", () => {
    if (ownBacks > 0) { // 내가 되돌린 것 — 끝났으니 미뤄 둔 창의 항목을 이제 쌓는다
      ownBacks--;
      if (ownBacks === 0) for (; pendingPush > 0; pendingPush--) pushLayer();
      return;
    }
    if (layersPushed <= 0) return;            // 내가 쌓은 것이 아니다 — 브라우저에 맡긴다
    const keep = () => { try { history.pushState({ couplebudgetLayer: true }, ""); } catch { layersPushed--; } };
    // 확인 창이 떠 있으면 그것만 취소하고, 아래 창은 그대로 둔다 (빠진 항목을 다시 쌓는다)
    const confirm = document.querySelector(".confirm-overlay:not(.is-closing)");
    if (confirm) { confirm.querySelector(".confirm-cancel")?.click(); keep(); return; }
    const open = [...document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing):not(.confirm-overlay)")].pop();
    if (open && isOverlayDirty(open) && discardGuard) { keep(); discardGuard(open); return; } // 입력한 창은 먼저 묻는다
    layersPushed--;
    closingFromBack = true;
    try {
      if (open) {
        open.querySelector(".modal-close")?.click(); // 모달별 정리 로직을 그대로 태운다
        if (!open.classList.contains("hidden") && !open.classList.contains("is-closing")) closeOverlay(open);
      } else {
        closeDrawer();
      }
    } finally {
      closingFromBack = false;
    }
  });
}

// ── 입력한 내용이 있는 창을 실수로 닫지 않게 ───────────────────
// 배경을 스치거나, Esc를 누르거나, 시트를 끌어내리면 입력하던 내용이 경고 없이 사라졌다
// (결혼 예산 항목에 결제를 여러 건 쌓다가 배경을 스치면 전부 사라졌다).
// 창 안에서 input/change가 한 번이라도 일어나면 data-dirty를 달고, 위 세 경로로 닫으려 할 때
// 앱이 등록한 확인 함수(discardGuard)에 맡긴다. X 버튼과 저장·삭제 뒤의 닫힘은 묻지 않는다.
// 창을 여는 코드가 값을 채우는 것(.value = …)은 이벤트가 없어 dirty가 아니다.
let discardGuard = null;

export function markOverlayDirty(el) {
  const overlay = el?.closest?.(".modal-overlay:not(.confirm-overlay)");
  if (overlay) overlay.dataset.dirty = "1";
}
export const isOverlayDirty = overlay => overlay?.dataset.dirty === "1";

// guard(overlay): 닫을지 사용자에게 묻고, 닫기로 하면 스스로 닫는다 (app.js가 등록)
export function setupOverlayGuard(guard) {
  discardGuard = guard;
  const onInput = e => {
    if (e.target instanceof HTMLInputElement && e.target.type === "file") return; // 파일 고르기는 입력이 아니다
    markOverlayDirty(e.target);
  };
  document.addEventListener("input", onInput, true);
  document.addEventListener("change", onInput, true);
  // 버튼으로 고르는 값(카테고리 칩, 지출/수입·변동/고정 토글)은 input 이벤트가 없다 — 눌러서 값이 바뀌면 입력으로 친다.
  // 예전에는 카테고리만 바꾼 뒤 배경을 스치면 묻지 않고 닫혔다. (이미 선택된 버튼을 다시 누른 것은 변화가 아니다)
  document.addEventListener("click", e => {
    const b = e.target instanceof Element ? e.target.closest(".type-toggle button, .kind-toggle button, .cat-chip") : null;
    if (b && !b.classList.contains("active")) markOverlayDirty(b);
  }, true);
  // 배경 누르기 — 각 모달의 "배경을 누르면 닫기" 리스너보다 먼저(capture) 가로챈다
  document.addEventListener("click", e => {
    const overlay = e.target;
    if (!(overlay instanceof HTMLElement) || !overlay.matches(".modal-overlay:not(.confirm-overlay)")) return;
    if (!isOverlayDirty(overlay)) return;
    e.stopPropagation();
    discardGuard(overlay);
  }, true);
}

export function closeOverlay(overlay) {
  if (overlay.classList.contains("hidden") || closeTimers.has(overlay)) return;
  layerClosed(); // 열 때 쌓은 뒤로가기 항목을 되돌린다
  restoreFocus(overlay);
  // 끌어서 닫은 시트는 이미 화면 밖으로 내려가 있다 — 퇴장 애니메이션 없이 숨긴다
  if (reducedMotion() || overlay.dataset.dismissed) {
    overlay.classList.add("hidden");
    resetSheet(overlay);
    return;
  }
  overlay.classList.add("is-closing");
  closeTimers.set(overlay, setTimeout(() => {
    closeTimers.delete(overlay);
    overlay.classList.remove("is-closing");
    overlay.classList.add("hidden");
    resetSheet(overlay);
  }, ms(CLOSE_MS)));
}

// ── 눌림 효과가 아이폰에서도 보이도록 ─────────────────────────
// iOS Safari는 touchstart 리스너가 하나도 없으면 :active를 적용하지 않는다(MDN :active 호환성 표).
// 이 앱엔 없었기 때문에 버튼·행의 눌림 효과가 아이폰에서는 보이지 않았다. 빈 리스너 하나로 켠다.
export function setupTouchFeedback() {
  document.addEventListener("touchstart", () => {}, { passive: true });
}

// ── 짧은 진동 (안드로이드) ────────────────────────────────────
// 체크 완료·드래그 정렬처럼 손으로 무언가를 확정하는 순간에만 쓴다. 안드로이드 Chrome·삼성 인터넷만
// 지원하고, 아이폰 웹·파이어폭스는 navigator.vibrate가 없어 아무 일도 하지 않는다(아이폰의 우회 요령은
// iOS 26.5부터 막혀 쓰지 않는다). 진동은 움직임이 아니라 동작 줄이기와 무관하다.
export function haptic(pattern = 10) {
  try { navigator.vibrate?.(pattern); } catch { /* 지원하지 않는 환경 */ }
}

// ── 바텀시트 끌어서 닫기 (iOS) ────────────────────────────────
// 모바일에서 시트 윗부분(손잡이·제목)을 아래로 끌면 따라 내려오고, 충분히 끌었거나
// 빠르게 튕기면 닫힌다. 모달별 정리 로직을 그대로 타도록 닫기는 .modal-close 클릭으로 한다.

export function setupSheetDrag() {
  const mobile = matchMedia("(max-width: 768px)");
  document.addEventListener("pointerdown", e => {
    if (!mobile.matches || e.button !== 0) return;
    // 손잡이가 달린 제목줄에서만 (본문은 스크롤이어야 한다) — 제목줄은 CSS에서 touch-action:none
    const header = e.target.closest(".modal-overlay:not(.confirm-overlay) > .modal > .modal-header");
    if (!header) return;
    if (e.target.closest("button, input, select, textarea, a, label, [role='button']")) return;
    const sheet = header.parentElement;
    const overlay = sheet.parentElement;
    const scrim = ensureScrim(overlay);
    const height = sheet.offsetHeight; // 끄는 동안 레이아웃을 다시 읽지 않도록 시작할 때 한 번만

    const startY = e.clientY;
    let lastY = startY, lastT = performance.now(), velocity = 0, dy = 0;
    sheet.style.transition = "none";
    scrim.style.transition = "none";

    const onMove = ev => {
      dy = ev.clientY - startY;
      // 위로 끌면 고무줄처럼 조금만 (iOS)
      const shown = dy >= 0 ? dy : -Math.sqrt(-dy) * 2;
      sheet.style.transform = `translateY(${shown}px)`;
      scrim.style.opacity = String(Math.max(0, 1 - dy / height));
      const now = performance.now();
      velocity = (ev.clientY - lastY) / Math.max(8, now - lastT);
      lastY = ev.clientY; lastT = now;
    };
    const onUp = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      // 손가락을 멈췄다가 떼면 튕긴 게 아니다 — 마지막 움직임 뒤 80ms가 지났으면 속도 0 (iOS)
      const flingVelocity = performance.now() - lastT > 80 ? 0 : velocity;
      const dismiss = dy > Math.min(140, height * 0.3) || (dy > 20 && flingVelocity > 0.6);
      // 입력한 내용이 있으면 닫지 않고 제자리로 돌린 뒤 버릴지 묻는다
      const guarded = dismiss && discardGuard && isOverlayDirty(overlay);
      if (guarded) discardGuard(overlay);
      if (dismiss && !guarded) {
        // 손가락 속도를 이어받아 끊김 없이 내려간다 (Apple WWDC 'Animate with springs').
        // ease-out 곡선의 시작 기울기가 약 4.5라 4.5 × 남은 거리 ÷ 시간이 곧 시작 속도 —
        // 예전의 천천히 출발하는 곡선(ease-in)은 휙 내린 직후 순간 멈칫했다
        const d = ms(Math.min(280, Math.max(160, 4.5 * (height - dy) / Math.max(flingVelocity, 0.01))));
        sheet.style.transition = `transform ${d}ms ${EASE_OUT}`;
        sheet.style.transform = "translateY(105%)";
        scrim.style.transition = `opacity ${d}ms ${EASE_OUT}`;
        scrim.style.opacity = "0";
        setTimeout(() => {
          overlay.dataset.dismissed = "1";
          overlay.querySelector(".modal-close")?.click();
          // 닫기 버튼이 없는 모달이라면 직접 숨긴다
          if (!overlay.classList.contains("hidden")) closeOverlay(overlay);
        }, d);
      } else {
        // 제자리로 스프링 복귀, 배경막도 원래 진하기로
        sheet.style.transition = `transform ${ms(360)}ms var(--ease-spring)`;
        sheet.style.transform = "";
        scrim.style.transition = `opacity ${ms(360)}ms ease`;
        scrim.style.opacity = "";
      }
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  });
}

// ── 화면 등장 (탭 전환·월 이동) ───────────────────────────────
// dir 0: 카드·행이 차례로 떠오른다 — 앞 6개만 20ms 간격, 끝까지 약 0.32초 (하루 수십 번 하는 동작이라 짧게).
// dir ±1: 달력처럼 화면 전체가 옆에서 밀려 들어온다(0.26초). first: 로그인 직후 첫 화면만 예전처럼 풍성하게.
// 실시간 갱신·저장 후 다시 그리기에는 쓰지 않는다 — 탐색할 때만 움직여야 산만하지 않다.

const STAGGER = [
  ".calendar-wrap", ".list-toolbar", ".sort-bar", ".list-group", ".section-header", ".fixed-summary",
  ".fixed-list > *", ".stats-card", ".plan-card", ".wd-header", ".wd-seg", ".wd-progress",
  ".wd-memo-card", ".wd-minical", ".empty-state", ".cal-day-panel", ".list-result", ".wd-settle-card",
].join(", ");
const ENTER_ANIMS = new Set(["m-rise", "m-rise-sm", "m-slide-next", "m-slide-prev", "m-bar-grow", "m-col-grow", "m-donut"]);
const ENTER_HOLD_MS = 200;      // 자리표시를 먼저 그리는 화면(결혼 탭 첫 진입)의 실제 내용이 올 때까지 기다린다
const ENTER_FALLBACK_MS = 1200; // 숨은 탭처럼 애니메이션이 끝나지 않을 때의 안전장치

function clearEntrance(view) {
  clearTimeout(view._enterTimer);
  clearTimeout(view._enterHold);
  view._enterToken = null;
  view.classList.remove("entering", "first", "dir-next", "dir-prev");
}

// 등장 도중 내용을 새로 바꿀 때 — 표시가 남아 있으면 새로 그린 행이 처음부터 다시 떠오른다
export function endEntrance(view) {
  if (view?.classList.contains("entering")) clearEntrance(view);
}

export function playEntrance(view, dir = 0, { first = false } = {}) {
  layoutArmed = false; // 탐색이면 등장이 우선 — 목록 자리 이동은 하지 않는다
  if (!view || reducedMotion()) return;
  // 월을 빠르게 연달아 넘기면 진행 중인 슬라이드를 처음부터 다시 재생하지 않고 그냥 바꾼다
  if (dir && view.classList.contains("entering") &&
      (view.classList.contains("dir-next") || view.classList.contains("dir-prev"))) {
    clearEntrance(view);
    return;
  }
  clearEntrance(view);
  if (dir === 0) {
    // 문서 순서대로 번호 — CSS가 --i로 지연을 계산한다 (상한 뒤로는 같은 지연)
    const cap = first ? 14 : 6;
    view.querySelectorAll(STAGGER).forEach((el, i) => el.style.setProperty("--i", Math.min(i, cap)));
  }
  void view.offsetWidth; // 같은 클래스를 다시 붙여도 애니메이션이 처음부터 재생되도록
  view.classList.add("entering");
  if (first) view.classList.add("first");
  if (dir) view.classList.add(dir > 0 ? "dir-next" : "dir-prev");

  // 등장 애니메이션이 모두 끝난 뒤 클래스를 걷는다. 예전엔 900ms 고정 타이머라 긴 목록의 막대가
  // 끝나기 전에 툭 끊겼다. 도중에 다시 그려져 새로 생긴 애니메이션(늦게 온 내용)도 다시 모아 기다린다.
  const token = {};
  view._enterToken = token;
  const done = () => { if (view._enterToken === token) clearEntrance(view); };
  const waitAll = () => {
    if (view._enterToken !== token) return;
    const running = view.getAnimations({ subtree: true })
      .filter(a => ENTER_ANIMS.has(a.animationName) && a.playState !== "finished");
    if (!running.length) { done(); return; }
    Promise.allSettled(running.map(a => a.finished)).then(waitAll);
  };
  view._enterHold = setTimeout(waitAll, ms(ENTER_HOLD_MS));
  view._enterTimer = setTimeout(done, ms(ENTER_FALLBACK_MS));
}

// 월 라벨이 넘기는 방향으로 바뀐다 (iOS 달력 제목). 앞 슬라이드가 아직 재생 중이면(연타) 생략
export function slideLabel(el, dir) {
  if (!el || !dir || reducedMotion()) return;
  const busy = el.getAnimations().some(a => a.animationName?.startsWith("m-slide") && a.playState === "running");
  el.classList.remove("label-next", "label-prev");
  if (busy) return;
  void el.offsetWidth;
  el.classList.add(dir > 0 ? "label-next" : "label-prev");
}

// ── 숫자 굴리기 (토스·NumberFlow) ─────────────────────────────
// 바뀐 자리만 슬롯처럼 굴러간다. 숫자 칸마다 0~9를 두 번 쌓은 띠를 두고 옮긴다 — 금액이 늘면 위로,
// 줄면 아래로 한 방향으로만 돈다(9→0도 같은 방향). 자리는 오른쪽(일의 자리)끼리 짝지어, 앞에 새로
// 생긴 자리는 흐리게 나타난다. key마다 마지막 값을 기억해 이전 값에서 굴린다(처음 보이는 값은 0에서).
// format은 호출부가 정한다(부호·"원" 등). 끝나면 일반 텍스트로 되돌린다 — 복사나 다른 코드에
// 굴림용 DOM이 남지 않게. 화면 낭독기는 굴리는 동안에도 .sr-only의 최종 금액을 읽는다.

const ROLL_MS = 520;
const ROLL_FADE_MS = 300;
const lastCounts = new Map();
const DIGIT_STRIP = `<span class="roll-s">${[..."01234567890123456789"].map(d => `<i>${d}</i>`).join("")}</span>`;
const isDigit = ch => ch >= "0" && ch <= "9";

export function rollNumber(el, key, to, format) {
  const from = lastCounts.has(key) ? lastCounts.get(key) : 0;
  lastCounts.set(key, to);
  const final = format(to);
  const token = {};
  el._rollToken = token;
  // 보이지 않는 탭에선 전환이 진행되지 않는다 — 이때와 동작 줄이기는 바로 최종값으로.
  // SVG <text> 같은 HTML이 아닌 요소는 안에 넣은 span을 그리지 않아 굴리는 동안 비어 보이므로 역시 바로 최종값.
  if (from === to || reducedMotion() || document.hidden || !(el instanceof HTMLElement) ||
      !Number.isFinite(to) || !Number.isFinite(from)) {
    el.textContent = final;
    return;
  }
  try {
    const old = format(from);
    const up = to >= from;
    const roll = document.createElement("span");
    roll.className = "roll";
    roll.setAttribute("aria-hidden", "true");
    const moves = [];
    [...final].forEach((ch, i) => {
      if (!isDigit(ch)) {
        const c = document.createElement("span");
        c.className = "roll-c";
        c.textContent = ch;
        roll.append(c);
        return;
      }
      const oc = old[old.length - (final.length - i)];
      const d = Number(ch);
      const od = isDigit(oc ?? "") ? Number(oc) : null;
      let start, end;
      if (od === null) { start = end = d; }                    // 새로 생긴 자리 — 굴리지 않고 흐리게 나타남
      else if (up) { start = od; end = d >= od ? d : d + 10; } // 위로 — 작아지면 다음 바퀴로
      else { start = od + 10; end = d <= od ? d + 10 : d; }    // 아래로
      const cell = document.createElement("span");
      cell.className = "roll-d";
      cell.innerHTML = DIGIT_STRIP;
      const strip = cell.firstChild;
      strip.style.transform = `translateY(${-start * 5}%)`;
      if (od === null) cell.style.opacity = "0";
      moves.push({ cell, strip, end, fresh: od === null });
      roll.append(cell);
    });
    const sr = document.createElement("span");
    sr.className = "sr-only";
    sr.textContent = final;
    el.replaceChildren(sr, roll);
    void roll.offsetWidth; // 시작 위치를 확정한 뒤 전환 (requestAnimationFrame 없이)
    for (const { cell, strip, end, fresh } of moves) {
      strip.style.transition = `transform ${ms(ROLL_MS)}ms ${EASE_OUT}`;
      strip.style.transform = `translateY(${-end * 5}%)`;
      if (fresh) {
        cell.style.transition = `opacity ${ms(ROLL_FADE_MS)}ms ease`;
        cell.style.opacity = "1";
      }
    }
    setTimeout(() => { if (el._rollToken === token) el.textContent = final; }, ms(ROLL_MS + 60));
  } catch (err) {
    console.warn("금액 굴리기 실패 — 최종값으로 표시:", err);
    el.textContent = final;
  }
}

// 막대 폭을 이전 값에서 새 값으로 (다시 그려진 요소라 CSS 전환이 자동으로 걸리지 않는다)
const lastWidths = new Map();
export function animateWidth(el, key, pct) {
  const prev = lastWidths.get(key);
  lastWidths.set(key, pct);
  if (prev == null || prev === pct || reducedMotion()) return;
  el.style.width = `${prev}%`;
  void el.offsetWidth;
  el.style.width = `${pct}%`;
}

// ── 목록 자리 이동 (FLIP — Paul Lewis, AutoAnimate) ───────────
// 내가 저장·삭제·정렬하면 남은 행은 새 자리로 미끄러지고, 새 행은 살짝 커지며 나타나고, 지운 행은
// 흐려지며 사라진다. 다시 그리기 전에 [data-flip-key] 행의 위치를 기록(captureLayout)하고, 그린 뒤
// 같은 키끼리 비교해 이전 자리에서 새 자리로 옮긴다(playLayout).
// 스위치(animateNextRender)는 같은 동기 호출 안에서만 켜져 있다 — 다시 그리기 바로 앞에서 부르고,
// 쓰이지 않으면 마이크로태스크에서 저절로 꺼진다. 실시간 반영·탭 이동에는 움직이지 않는다
// (읽던 화면이 스스로 움직이면 산만하다). 화면(위아래 100px 여유) 밖 행은 건너뛰고 최대 60개만.
//
// 묶음 안의 행(날짜 카드의 내역, 기간 카드의 할 일)은 묶음에도 키를 달아(예: "date/2026-09-30") 함께 다룬다.
// 묶음이 한 덩어리로 움직이고, 안의 행은 묶음에 대한 자리 변화만큼만 따로 움직인다(중첩 FLIP).
// 예전엔 행만 키가 있어 머리글·카드는 순간이동하고 행만 이전 자리에 남아, 카드(overflow:hidden) 밖으로
// 잘려 안 보이다 미끄러져 들어왔다. 다른 묶음으로 옮겨 간 행은 미끄러지는 대신 이전 자리에서 흐려지고
// 새 자리에 나타난다 — 새 카드 밖에서는 잘려 보이지 않기 때문. 문서 ID에는 "/"가 없어 키가 겹치지 않는다.

const LAYOUT_MOVE_MS = 280;
const LAYOUT_ADD_MS = 240;
const LAYOUT_REMOVE_MS = 200;
const LAYOUT_MAX = 60;
const LAYOUT_MARGIN = 100;
const NO_SHIFT = { dx: 0, dy: 0 };
let layoutArmed = false;

const onScreen = r => r.bottom > -LAYOUT_MARGIN && r.top < innerHeight + LAYOUT_MARGIN;
// 흐려지는 중인 유령(과 그 안의 행)은 살아 있는 항목이 아니다
const flipItems = root => [...root.querySelectorAll("[data-flip-key]")].filter(el => !el.closest(".flip-ghost"));
const flipParentKey = (el, root) => {
  const p = el.parentElement?.closest("[data-flip-key]");
  return p && root.contains(p) ? p.dataset.flipKey : null;
};
// 유령 배경 — 카드 안의 행처럼 자기 배경이 투명하면 카드 배경을 칠해, 아래로 지나가는 행과 글자가 겹치지 않게
function ghostBackground(el, root) {
  const alpha = c => { const m = c.match(/[\d.]+/g); return !m ? 0 : m.length > 3 ? Number(m[3]) : 1; };
  if (alpha(getComputedStyle(el).backgroundColor) >= 0.99) return "";
  for (let e = el.parentElement; e && root.contains(e); e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (alpha(c) >= 0.99) return c;
  }
  return "";
}

export function animateNextRender() {
  layoutArmed = true;
  queueMicrotask(() => { layoutArmed = false; });
}

export function captureLayout(root) {
  const armed = layoutArmed;
  layoutArmed = false;
  if (!armed || !root || reducedMotion()) return null;
  const snap = new Map();
  for (const el of flipItems(root)) {
    const rect = el.getBoundingClientRect();
    snap.set(el.dataset.flipKey, {
      rect, node: el, parent: flipParentKey(el, root),
      bg: onScreen(rect) ? ghostBackground(el, root) : "", // 다시 그린 뒤엔 떨어진 노드라 스타일을 못 읽는다
    });
  }
  return snap;
}

export function playLayout(root, snap) {
  if (!snap || !root?.isConnected) return;
  try {
    // 읽기를 모두 끝낸 뒤 쓴다 (읽기·쓰기가 섞이면 행마다 레이아웃을 다시 계산한다)
    const rootRect = root.getBoundingClientRect();
    const items = flipItems(root).map(el => ({
      el, key: el.dataset.flipKey, now: el.getBoundingClientRect(), parent: flipParentKey(el, root),
    }));
    const seen = new Set(items.map(i => i.key));

    // 문서 순서라 묶음이 안의 행보다 먼저 온다 — shift: 그 항목이 첫 장면에 실제로 옮겨져 보이는 양
    let budget = LAYOUT_MAX;
    const shift = new Map(), entered = new Set(), crossed = [];
    for (const { el, key, now, parent } of items) {
      const prev = snap.get(key);
      const base = (parent && shift.get(parent)) || NO_SHIFT;
      if (prev && prev.parent === parent) {
        // 같은 묶음 안(또는 묶음 없는 목록) — 묶음이 옮겨 주는 몫을 뺀 만큼만 움직인다
        const dx = prev.rect.left - now.left - base.dx, dy = prev.rect.top - now.top - base.dy;
        if ((Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) && (onScreen(prev.rect) || onScreen(now)) && budget-- > 0) {
          el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
            { duration: ms(LAYOUT_MOVE_MS), easing: EASE_OUT });
          shift.set(key, { dx: base.dx + dx, dy: base.dy + dy });
        } else if (base !== NO_SHIFT) {
          shift.set(key, base);
        }
        continue;
      }
      if (prev) crossed.push(prev); // 다른 묶음으로 옮겨 감 — 이전 자리는 유령으로
      // 새로 나타난 묶음 안의 행은 묶음과 함께 나타난다 (따로 흐리게 하면 투명도가 겹친다)
      if (parent && entered.has(parent)) { entered.add(key); continue; }
      if (onScreen(now) && budget-- > 0) {
        entered.add(key);
        el.animate([{ opacity: 0, transform: "scale(0.98)" }, { opacity: 1, transform: "none" }],
          { duration: ms(LAYOUT_ADD_MS), easing: EASE_OUT });
      }
    }
    // 사라진 항목과 묶음을 옮긴 항목의 이전 모습 — 묶음째 사라졌다면 묶음 유령에 들어 있으니 따로 만들지 않는다
    const ghosts = [];
    snap.forEach((prev, key) => { if (!seen.has(key)) ghosts.push(prev); });
    ghosts.push(...crossed);
    const removes = ghosts.filter(p => onScreen(p.rect) && !(p.parent && !seen.has(p.parent)));

    // 지운 행: 이전 노드를 원래 자리에 유령으로 다시 붙여 흐려지게 한 뒤 뗀다 (눌리지 않고, 읽히지 않게)
    for (const { rect, node, bg } of removes) {
      if (budget-- <= 0) break;
      node.classList.add("flip-ghost");
      node.setAttribute("aria-hidden", "true");
      Object.assign(node.style, {
        position: "absolute", margin: "0", pointerEvents: "none",
        top: `${rect.top - rootRect.top}px`, left: `${rect.left - rootRect.left}px`, width: `${rect.width}px`,
      });
      if (bg) node.style.backgroundColor = bg;
      root.appendChild(node);
      const drop = () => node.remove();
      node.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(0.98)" }],
        { duration: ms(LAYOUT_REMOVE_MS), easing: "ease-out", fill: "forwards" }).finished.then(drop, drop);
      setTimeout(drop, ms(LAYOUT_REMOVE_MS + 100)); // 숨은 탭처럼 애니메이션이 끝나지 않을 때
    }
  } catch (err) {
    console.warn("목록 자리 이동 애니메이션 실패:", err);
  }
}

// ── 테마 원형 전환 (View Transitions) ─────────────────────────
// 테마 버튼 자리에서 새 테마가 원형으로 번진다(480ms). 브라우저가 이전 화면을 찍어 두고 새 화면을
// clip-path 원으로 넓혀 보인다 — Chrome·Edge·Whale 111+, Safari 18+(iOS 18+), Firefox 144+, 삼성 인터넷 23+.
// 그 밖의 브라우저·동작 줄이기·숨은 탭은 즉시 바꾸되, 바꾸는 순간 색 전환을 꺼서(.theme-switching)
// 요소마다 0.15초씩 늦게 따라와 화면이 얼룩지던 문제를 없앤다.
// update는 동기여야 한다 — View Transition은 콜백이 끝날 때까지 화면을 멈춰 둔다.
export function revealTheme(originEl, update) {
  const html = document.documentElement;
  const swap = () => {
    html.classList.add("theme-switching");
    try { update(); } finally {
      void html.offsetWidth; // 새 색을 전환 없이 확정한 뒤 전환을 되살린다
      html.classList.remove("theme-switching");
    }
  };
  if (!document.startViewTransition || reducedMotion() || document.hidden || !originEl) { swap(); return; }
  let started = false; // 전환을 시작한 뒤라면 교체는 브라우저가 부른다 — 여기서 또 바꾸면 두 번 바뀐다
  try {
    const b = originEl.getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(swap);
    started = true;
    vt.ready.then(() => html.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: ms(480), easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
    )).catch(() => { /* 전환이 건너뛰어져도 테마는 이미 바뀌었다 */ });
    vt.finished.catch(() => {});
  } catch (err) {
    console.warn("테마 원형 전환 실패 — 즉시 전환:", err);
    if (!started) swap();
  }
}

// ── 드래그 정렬 (iOS 목록 편집) ───────────────────────────────
// 손잡이를 잡으면 행이 살짝 떠오르고(1.02배·그림자) 손가락을 그대로 따라오며, 지나가는 자리의 행들은
// 부드럽게 비켜난다(FLIP 180ms). 놓거나 취소하면 스프링으로 제자리에 앉은 뒤 onDrop(새 순서의 행들).
// 포인터 캡처 대신 document 리스너 — 드래그 중 행을 DOM에서 옮기면 캡처가 풀리기 때문.
// 예산안 편집 행과 결혼 예산 행이 같이 쓴다 (예전엔 두 화면에 같은 코드가 복사돼 있었다).

const DRAG_SHIFT_MS = 180;
const DRAG_SETTLE_MS = 250;
// 한 번에 하나만 — 끌거나 제자리에 앉는 중(onDrop 전)에는 새 드래그를 받지 않는다.
// 앉기가 끝나며 목록이 다시 그려지면 그사이 잡은 행은 떨어져 나가고, 그 행이 새 목록에 다시
// 끼어들어 예산안 항목이 복제·저장되던 문제가 있었다.
let activeDrag = null;

export function setupDragReorder(container, { rowSelector, handleSelector, onDrop }) {
  const rows = () => [...container.querySelectorAll(rowSelector)];
  container.querySelectorAll(handleSelector).forEach(handle => {
    // 드래그 뒤 이어지는 click이 행 클릭(수정 모달 등)으로 번지지 않게
    handle.addEventListener("click", e => e.stopPropagation());
    handle.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      const row = handle.closest(rowSelector);
      if (!row) return;
      e.preventDefault(); // 텍스트 선택 방지 (터치 스크롤은 CSS touch-action:none이 막는다)
      if (activeDrag) {
        // 앞 드래그의 행이 다시 그리기로 사라졌다면 뗌 이벤트를 못 받았을 수 있다 — 정리하고 새로 시작
        if (activeDrag.row.isConnected) return;
        activeDrag.abort();
      }
      const pointerId = e.pointerId;
      const calm = reducedMotion();
      const lift = calm ? "" : " scale(1.02)";
      const startY = e.clientY;
      const startTop = row.offsetTop;
      row.classList.add("drag-lift");
      row.style.transition = "none";
      row.style.transform = `translateY(0px)${lift}`;
      haptic(8);

      // 잡은 행은 DOM 자리가 바뀌어도 손가락 아래에 그대로 (레이아웃 이동만큼 되돌린다)
      const follow = y => {
        row.style.transform = `translateY(${(y - startY) - (row.offsetTop - startTop)}px)${lift}`;
      };
      // 형제 행 FLIP — 옮기기 전 보이는 위치에서 옮긴 뒤 자리로
      const shiftSiblings = mutate => {
        const sibs = rows().filter(r => r !== row);
        const first = calm ? null : new Map(sibs.map(s => [s, s.getBoundingClientRect().top]));
        sibs.forEach(s => s._dragShift?.cancel());
        mutate();
        if (calm) return;
        for (const s of sibs) {
          const dy = first.get(s) - s.getBoundingClientRect().top;
          if (Math.abs(dy) > 0.5) {
            s._dragShift = s.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }],
              { duration: ms(DRAG_SHIFT_MS), easing: EASE_OUT });
          }
        }
      };

      function detach() {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onEnd);
        document.removeEventListener("pointercancel", onEnd);
      }
      const drag = {
        row,
        abort() { detach(); if (activeDrag === drag) activeDrag = null; },
      };
      activeDrag = drag;

      const onMove = ev => {
        if (ev.pointerId !== pointerId) return; // 다른 손가락은 잡은 행을 움직이지 않는다
        // 끄는 중 목록이 다시 그려졌다 — 손가락 아래 행은 이미 떨어져 나갔으니 옮기지 않고 끝낸다
        // (떨어진 행을 새 목록에 다시 끼우면 항목이 복제된다)
        if (!row.isConnected) { drag.abort(); return; }
        try {
          // 포인터가 중간점보다 위인 첫 행 앞에, 없으면 맨 뒤로 — 판단은 변형을 뺀 레이아웃 위치로
          // (비켜나는 중인 행의 움직이는 위치로 판단하면 자리가 앞뒤로 흔들린다)
          const all = rows();
          const others = all.filter(r => r !== row);
          const base = row.offsetParent?.getBoundingClientRect().top ?? 0;
          const py = ev.clientY - base;
          const next = others.find(o => py < o.offsetTop + o.offsetHeight / 2) ?? null;
          const curNext = all[all.indexOf(row) + 1] ?? null;
          if (next !== curNext) {
            shiftSiblings(() => (next ? next.before(row) : others[others.length - 1]?.after(row)));
          }
          follow(ev.clientY);
        } catch (err) {
          console.warn("드래그 정렬 이동 실패:", err);
        }
      };
      const onEnd = ev => {
        if (ev.pointerId !== pointerId) return;
        detach();
        let done = false;
        const settle = () => {
          if (done) return;
          done = true;
          row.classList.remove("drag-lift");
          row.style.transition = "";
          row.style.transform = "";
          if (activeDrag === drag) activeDrag = null;
          // 앉는 사이 목록이 다시 그려졌으면(놓자마자 저장 등) 이 순서는 이미 반영됐거나 버려졌다
          if (!row.isConnected) return;
          haptic(8);
          onDrop(rows());
        };
        if (calm || !row.isConnected) { settle(); return; }
        // 제자리로 스프링 — 끝나면(숨은 탭 대비 타이머도) 정리하고 새 순서를 넘긴다
        row.style.transition = `transform ${ms(DRAG_SETTLE_MS)}ms var(--ease-spring)`;
        row.style.transform = "";
        row.addEventListener("transitionend", settle, { once: true });
        setTimeout(settle, ms(DRAG_SETTLE_MS + 50));
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onEnd);
      document.addEventListener("pointercancel", onEnd);
    });
  });
}

// ── 상대가 바꾼 행 반짝임 ─────────────────────────────────────
// 상대가 다른 기기에서 추가·수정한 행을 1.6초 동안 은은한 파란 음영으로 표시한다(.m-remote).
// 내가 저장한 행의 반짝임(m-flash, 파란 테두리)과 모양이 다르다. 색만 바뀌어 동작 줄이기에서도 유지.
export function highlightRows(root, ids) {
  if (!root || !ids) return;
  try {
    for (const id of ids) {
      // 접힌 분류 카드 안에 있어 보이지 않는 행이면 그 카드를 반짝인다 (data-holds = 접힌 항목 ID들)
      const el = root.querySelector(`[data-flip-key="${CSS.escape(id)}"]:not(.flip-ghost)`)
        ?? root.querySelector(`[data-holds~="${CSS.escape(id)}"]:not(.flip-ghost)`);
      if (!el) continue;
      el.classList.remove("m-remote");
      void el.offsetWidth; // 이미 반짝이는 중이면 처음부터 다시
      el.classList.add("m-remote");
      const end = e => {
        if (e.target !== el || e.animationName !== "m-remote") return;
        el.classList.remove("m-remote");
        el.removeEventListener("animationend", end);
      };
      el.addEventListener("animationend", end);
    }
  } catch (err) {
    console.warn("상대 변경 표시 실패:", err);
  }
}

// ── 세그먼트 컨트롤 슬라이딩 배경 (iOS) ───────────────────────
// 선택된 버튼 뒤에 흰 '엄지'가 미끄러져 따라간다. 화면을 innerHTML로 다시 그리면 엄지도 새로
// 생기므로, 컨트롤마다 마지막 위치를 기억했다가 거기서 새 위치로 옮긴다 (FLIP).
// 어떤 화면이 그리든 자동으로 적용되도록 DOM 변화를 지켜본다.

const SEG = ".scope-toggle, .type-toggle, .kind-toggle";
const lastThumbs = new Map();

function segKey(box) {
  return box.dataset.segKey || box.id || `${box.closest("[id]")?.id ?? ""}:${box.className}`;
}

function placeThumb(box) {
  if (!box.offsetParent) return; // 숨겨진 화면·모달
  const active = box.querySelector(":scope > button.active");
  let thumb = box.querySelector(":scope > .seg-thumb");
  if (!active) { thumb?.remove(); box.classList.remove("has-thumb"); return; }
  const cur = { x: active.offsetLeft, y: active.offsetTop, w: active.offsetWidth, h: active.offsetHeight };
  const key = segKey(box);
  const prev = lastThumbs.get(key);
  lastThumbs.set(key, cur);
  const apply = p => {
    thumb.style.transform = `translate(${p.x}px, ${p.y}px)`;
    thumb.style.width = `${p.w}px`;
    thumb.style.height = `${p.h}px`;
  };
  if (!thumb) {
    thumb = document.createElement("span");
    thumb.className = "seg-thumb";
    thumb.setAttribute("aria-hidden", "true");
    box.prepend(thumb);
    box.classList.add("has-thumb");
    if (prev && !reducedMotion() && (prev.x !== cur.x || prev.w !== cur.w)) {
      thumb.style.transition = "none";
      apply(prev);
      void thumb.offsetWidth;
      thumb.style.transition = "";
    }
  }
  apply(cur);
}

export function setupSegmentThumbs() {
  // MutationObserver 콜백은 한 작업의 변경을 모아 한 번 불리므로 여기서 바로 맞춘다.
  // (requestAnimationFrame으로 미루면 숨겨진 탭에서 콜백이 멈춰 엄지가 영영 안 생길 수 있다)
  // 엄지를 만들며 생기는 변경으로 한 번 더 불리지만, 이미 제자리라 아무것도 바꾸지 않고 끝난다.
  const sync = () => document.querySelectorAll(SEG).forEach(placeThumb);
  // 글자만 바뀐 변경(굴러가는 숫자는 매 프레임 글자를 바꾼다)은 무시 — 클래스 변화나 요소 추가만 본다
  const relevant = records => records.some(r =>
    r.type === "attributes" || [...r.addedNodes].some(n => n.nodeType === Node.ELEMENT_NODE));
  new MutationObserver(records => { if (relevant(records)) sync(); }).observe(document.body, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["class"],
  });
  addEventListener("resize", sync);
  sync();
}

// ── 방금 추가·수정한 항목 반짝임 (토스) ───────────────────────
export function flash(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove("m-flash");
  void el.offsetWidth;
  el.classList.add("m-flash");
  el.addEventListener("animationend", () => el.classList.remove("m-flash"), { once: true });
}
