// ================================================================
// js/views/plan.js — 개인 예산안 뷰 (월급 배정 계획표 + 도넛 차트)
// ================================================================

import state from "../state.js";
import { fmtMoney, escapeHtml, showToast, runWrite } from "../utils.js";
import { CATEGORIES } from "../constants.js";
import { fetchBudgetPlans, saveBudgetPlan } from "../db.js";
import { renderAll } from "../app.js";
import { ALLOWED_EMAILS } from "../../firebase.js";
import { rollNumber, setupDragReorder } from "../motion.js";

// 항목 색은 파스텔 팔레트를 순서대로 자동 배정
const PLAN_COLORS = CATEGORIES.expense.map(c => c.color);

const DONUT_C = 339.292; // 반지름 54 원둘레

let editing = false;   // 내 예산안 수정 모드
let draft   = null;    // 수정 중 임시값 { income, items:[{name, amount}] }
// draft를 만든 사용자 — 모듈 상태는 로그아웃해도 남으므로, 같은 브라우저에서 상대가 로그인하면
// 내 초안이 상대의 수정 카드에 뜨고 저장 시 상대 문서에 기록되던 문제를 막는다
let draftOwner = null;

// 로그아웃 시 app.js(resetSessionUI)가 호출 — 편집 중이던 초안을 버린다
export function resetPlanEdit() {
  editing = false;
  draft = null;
  draftOwner = null;
}

// ── 정렬 상태 (두 카드에 공통 적용) ───────────────────────────
let sortKey = "default"; // "default"(저장 순서) | "name" | "amount"
let sortDir = "asc";

export function renderPlanView() {
  const container = document.getElementById("view-plan");
  const myEmail   = state.currentUser?.email;
  const partner   = ALLOWED_EMAILS.find(e => e !== myEmail);
  // 다른 사용자가 만든 초안이면 버린다 (로그아웃 훅이 못 돌았을 때의 이중 안전장치)
  if (editing && draftOwner !== myEmail) resetPlanEdit();

  container.innerHTML = `
    ${renderSortBar()}
    <div class="plan-grid">
      ${renderCard(myEmail, true)}
      ${partner ? renderCard(partner, false) : ""}
    </div>`;

  bindSortEvents(container);
  bindEvents(container, myEmail);
  // 도넛 가운데 남은 금액이 바뀌면 굴러가며 바뀐다 (토스)
  container.querySelectorAll(".plan-donut-val[data-count]").forEach(el => {
    const v = Number(el.dataset.count);
    rollNumber(el, el.dataset.countKey, v, n => `${n < 0 ? "-" : ""}${fmtMoney(n)}`);
  });
}

function getPlan(email) {
  return state.budgetPlans.find(p => p.id === email) ?? null;
}

// ── 정렬 ──────────────────────────────────────────────────────

// 색은 저장된 순서 기준으로 먼저 고정한 뒤 정렬한다.
// 정렬 방식을 바꿔도 각 항목의 색(도넛·행)이 따라 바뀌지 않게 하기 위함.
function sortedItems(items) {
  const colored = items.map((it, i) => ({ ...it, color: PLAN_COLORS[i % PLAN_COLORS.length] }));
  if (sortKey === "default") return colored;

  return colored.sort((a, b) => {
    const cmp = sortKey === "name"
      ? a.name.localeCompare(b.name, "ko")
      : a.amount - b.amount;
    return sortDir === "asc" ? cmp : -cmp;
  });
}

function renderSortBar() {
  // 표시할 항목이 하나도 없으면 정렬 바도 숨긴다
  if (!state.budgetPlans.some(p => p.items?.length)) return "";

  const keys = [
    { key: "default", label: "기본" },
    { key: "name",    label: "이름" },
    { key: "amount",  label: "금액" },
  ];
  const keyBtns = keys.map(({ key, label }) => `
    <button class="sort-key-btn ${sortKey === key ? "active" : ""}" data-sort-key="${key}">${label}</button>`
  ).join("");

  // 기본(저장 순서)일 때는 방향 토글이 의미 없으므로 숨김
  const dirBtn = sortKey === "default" ? "" : `
    <button class="sort-dir-btn" id="planSortDirBtn">${sortDir === "asc" ? "↑ 오름차순" : "↓ 내림차순"}</button>`;

  return `
    <div class="sort-bar">
      <div class="sort-keys">${keyBtns}</div>
      ${dirBtn}
    </div>`;
}

function bindSortEvents(container) {
  container.querySelectorAll(".sort-key-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.sortKey;
      if (key !== sortKey) {
        sortKey = key;
        // 키 전환 시 자연스러운 기본 방향: 이름은 가나다순, 금액은 큰 순
        sortDir = key === "amount" ? "desc" : "asc";
      }
      renderPlanView();
    });
  });
  container.querySelector("#planSortDirBtn")?.addEventListener("click", () => {
    sortDir = sortDir === "asc" ? "desc" : "asc";
    renderPlanView();
  });
}

// ── 카드 렌더 ─────────────────────────────────────────────────

function renderCard(email, isMine) {
  const plan  = getPlan(email);
  // 표시 이름이 설정되어 있으면 "OO의 예산안", 없으면 기본 문구
  const title = plan?.name
    ? `${escapeHtml(plan.name)}의 예산안`
    : (isMine ? "내 예산안" : "상대 예산안");
  const meTag = isMine ? `<span class="plan-me-tag">나</span>` : "";
  const sub   = escapeHtml(email?.split("@")[0] ?? "");

  if (isMine && editing) return renderEditCard(`${title}${meTag}`, sub);
  // 읽지 못한 것을 "없다"로 보이면, 새로 만들어 저장할 때 있던 예산안을 통째로 덮어쓴다
  if (!plan && !state.budgetPlansReady) {
    return `
      <div class="plan-card">
        <div class="plan-head"><span class="plan-title">${title}${meTag}</span><span class="plan-sub">${sub}</span></div>
        <div class="plan-empty"><p>예산안을 불러오지 못했어요</p></div>
      </div>`;
  }
  if (!plan) {
    return `
      <div class="plan-card">
        <div class="plan-head"><span class="plan-title">${title}${meTag}</span><span class="plan-sub">${sub}</span></div>
        <div class="plan-empty">
          <p>아직 예산안이 없어요</p>
          ${isMine ? `<button class="save-btn" id="planCreateBtn">예산안 만들기</button>` : ""}
        </div>
      </div>`;
  }

  const total  = plan.items.reduce((s, i) => s + i.amount, 0);
  const remain = plan.income - total;
  const allocPct = plan.income > 0 ? Math.round(total / plan.income * 100) : 0;
  const items  = sortedItems(plan.items);

  const rows = items.map((it, idx) => {
    const pct = plan.income > 0 ? Math.round(it.amount / plan.income * 100) : 0;
    return `
    <div class="plan-row" data-plan-idx="${idx}" data-plan-name="${escapeHtml(it.name)}"
      data-plan-amt="${escapeHtml(fmtMoney(it.amount))}원" data-plan-pct="${pct}">
      <span class="plan-dot" style="background:${it.color}"></span>
      <span class="plan-name">${escapeHtml(it.name)}</span>
      <span class="plan-pct">${pct}%</span>
      <span class="plan-amt">${fmtMoney(it.amount)}</span>
    </div>`;
  }).join("");

  return `
    <div class="plan-card" data-plan-card="${escapeHtml(email)}">
      <div class="plan-head">
        <span class="plan-title">${title}${meTag}</span>
        <span class="plan-sub">${sub} · 월급 ${fmtMoney(plan.income)}원</span>
      </div>
      <div class="plan-donut-wrap">${donutSVG(plan.income, items, remain, email)}</div>
      <div class="plan-alloc-line">
        <span>배정 합계 <strong>${fmtMoney(total)}원</strong></span>
        <span class="stats-chip ${remain < 0 ? "up" : "neutral"}">월급의 ${allocPct}%</span>
      </div>
      <div class="plan-rows">${rows}</div>
      ${isMine ? `<button class="plan-edit-btn" id="planEditBtn">수정</button>` : ""}
    </div>`;
}

// ── 도넛 차트 ─────────────────────────────────────────────────
// items는 sortedItems()를 거친 배열(색 포함) — 세그먼트 순서가 행 순서와 일치한다.

function donutSVG(income, items, remain, owner = "") {
  const total = items.reduce((s, i) => s + i.amount, 0);
  const over  = remain < 0;
  // 초과 시에는 배정 합계를 100%로 놓고 비율만 보여준다
  const base  = over ? total : income;
  const gap   = items.length > 1 ? 2.4 : 0;

  let off = 0;
  const segs = items.map((it, idx) => {
    const rawLen = base > 0 ? (it.amount / base) * DONUT_C : 0;
    const len = rawLen > 0 ? Math.max(1.6, rawLen - gap) : 0;
    const seg = `<circle class="plan-donut-seg" cx="70" cy="70" r="54" stroke="${it.color}"
      stroke-dasharray="${len} ${DONUT_C}" stroke-dashoffset="${-off}" data-plan-idx="${idx}"/>`;
    off += rawLen;
    return seg;
  }).join("");

  const centerColor = over ? "var(--expense)" : remain > 0 ? "var(--income)" : "var(--text)";
  const centerLabel = over ? "초과" : "남음";
  const centerVal   = `${over ? "-" : ""}${fmtMoney(remain)}`;

  // 가운데 글자는 SVG 위에 겹친 HTML — 금액이 자리별로 굴러가려면(motion.rollNumber) HTML 요소여야 한다
  // 호버 시에는 별도 오버레이(.plan-donut-hover)만 띄워 기본 숫자 롤링 DOM을 건드리지 않는다
  return `
    <div class="plan-donut">
      <svg width="168" height="168" viewBox="0 0 140 140" aria-hidden="true">
        <g transform="rotate(-90 70 70)" fill="none" stroke-width="15">
          <circle cx="70" cy="70" r="54" stroke="var(--surface2)"/>
          ${segs}
        </g>
      </svg>
      <div class="plan-donut-center plan-donut-default">
        <span class="plan-donut-lbl">${centerLabel}</span>
        <span class="plan-donut-val" style="color:${centerColor}"
          data-count="${escapeHtml(remain)}" data-count-key="plan-remain:${escapeHtml(owner)}">${centerVal}</span>
      </div>
      <div class="plan-donut-center plan-donut-hover" aria-hidden="true">
        <span class="plan-donut-lbl plan-hover-name"></span>
        <span class="plan-donut-val plan-hover-amt"></span>
        <span class="plan-donut-pct plan-hover-pct"></span>
      </div>
    </div>`;
}

// ── 수정 모드 ─────────────────────────────────────────────────

function renderEditCard(title, sub) {
  const itemRows = draft.items.map((it, i) => `
    <div class="plan-edit-row" data-idx="${i}">
      <span class="pe-drag" title="드래그로 순서 변경">⠿</span>
      <input type="text" class="pe-name" placeholder="항목명" value="${escapeHtml(it.name)}" />
      <input type="number" inputmode="numeric" class="pe-amount" placeholder="금액" min="0" value="${escapeHtml(it.amount || "")}" />
      <button class="pe-del" title="삭제">&times;</button>
    </div>`).join("");

  return `
    <div class="plan-card">
      <div class="plan-head"><span class="plan-title">${title}</span><span class="plan-sub">${sub}</span></div>
      <div class="plan-edit">
        <label>표시 이름</label>
        <input type="text" id="peName" placeholder="예: 바오랍" maxlength="20" value="${escapeHtml(draft.name ?? "")}" />
        <label>월급</label>
        <input type="number" inputmode="numeric" id="peIncome" placeholder="0" min="0" value="${escapeHtml(draft.income || "")}" />
        <label>배정 항목</label>
        ${itemRows}
        <button class="pe-add" id="peAddBtn">+ 항목 추가</button>
        <div class="plan-edit-actions">
          <button class="filter-reset-btn" id="peCancelBtn">취소</button>
          <button class="save-btn" id="peSaveBtn">저장</button>
        </div>
      </div>
    </div>`;
}

// 입력 중이던 값을 draft로 회수 (행 추가/삭제로 재렌더해도 유지되도록)
function syncDraft(container) {
  draft.name   = container.querySelector("#peName")?.value.trim() ?? "";
  draft.income = parseInt(container.querySelector("#peIncome")?.value) || 0;
  draft.items  = [...container.querySelectorAll(".plan-edit-row")].map(row => ({
    name:   row.querySelector(".pe-name").value.trim(),
    amount: parseInt(row.querySelector(".pe-amount").value) || 0,
  }));
}

// ── 이벤트 바인딩 ─────────────────────────────────────────────

function bindEvents(container, myEmail) {
  const startEdit = () => {
    const plan = getPlan(myEmail);
    draft = plan
      ? { name: plan.name ?? "", income: plan.income, items: plan.items.map(i => ({ ...i })) }
      : { name: "", income: "", items: [{ name: "", amount: "" }] };
    draftOwner = myEmail;
    editing = true;
    renderPlanView();
  };

  container.querySelector("#planCreateBtn")?.addEventListener("click", startEdit);
  container.querySelector("#planEditBtn")?.addEventListener("click", startEdit);

  // 도넛 조각 ↔ 아래 항목 행 양방향 하이라이트
  container.querySelectorAll(".plan-card[data-plan-card]").forEach(card => {
    const rows = [...card.querySelectorAll(".plan-row[data-plan-idx]")];
    const segs = [...card.querySelectorAll(".plan-donut-seg[data-plan-idx]")];
    const hName = card.querySelector(".plan-hover-name");
    const hAmt  = card.querySelector(".plan-hover-amt");
    const hPct  = card.querySelector(".plan-hover-pct");
    const focus = idx => {
      const row = idx == null ? null : rows.find(r => r.dataset.planIdx === String(idx));
      card.classList.toggle("plan-focus", !!row);
      rows.forEach(r => r.classList.toggle("is-hot", row === r));
      segs.forEach(s => s.classList.toggle("is-hot", row && s.dataset.planIdx === String(idx)));
      if (row && hName && hAmt && hPct) {
        hName.textContent = row.dataset.planName;
        hAmt.textContent  = row.dataset.planAmt;
        hPct.textContent  = `월급의 ${row.dataset.planPct}%`;
      }
    };
    rows.forEach(r => {
      r.addEventListener("mouseenter", () => focus(r.dataset.planIdx));
    });
    card.querySelector(".plan-rows")?.addEventListener("mouseleave", () => focus(null));
    segs.forEach(s => {
      s.addEventListener("mouseenter", () => focus(s.dataset.planIdx));
    });
    card.querySelector(".plan-donut")?.addEventListener("mouseleave", () => focus(null));
  });

  container.querySelector("#peAddBtn")?.addEventListener("click", () => {
    syncDraft(container);
    draft.items.push({ name: "", amount: "" });
    renderPlanView();
  });

  container.querySelectorAll(".pe-del").forEach(btn => {
    btn.addEventListener("click", e => {
      syncDraft(container);
      draft.items.splice(Number(e.target.closest(".plan-edit-row").dataset.idx), 1);
      renderPlanView();
    });
  });

  // 드래그로 항목 순서 변경 — 들어 올린 행이 손가락을 따라오고 나머지가 비켜난다 (motion.setupDragReorder)
  setupDragReorder(container, {
    rowSelector: ".plan-edit-row",
    handleSelector: ".pe-drag",
    onDrop: () => {
      syncDraft(container); // DOM 순서 그대로 draft에 회수
      renderPlanView();     // data-idx 재부여를 위해 재렌더
    },
  });

  // 입력할 때마다 초안에 회수한다 — 예전에는 행 추가·삭제·저장 때만 회수해서, 수정 중에 다른 탭을
  // 잘못 눌렀다 돌아오면(화면을 다시 그린다) 그사이 입력한 값이 사라졌다
  container.querySelector(".plan-edit")?.addEventListener("input", () => { if (editing && draft) syncDraft(container); });

  container.querySelector("#peCancelBtn")?.addEventListener("click", () => {
    resetPlanEdit();
    renderPlanView();
  });

  container.querySelector("#peSaveBtn")?.addEventListener("click", async e => {
    const btn = e.currentTarget;
    syncDraft(container);
    const income = draft.income;
    const items  = draft.items.filter(i => i.name && i.amount > 0);
    if (!income || income <= 0) { showToast("월급을 입력하세요"); return; }

    // 쓰기 성공 후에만 수정 모드를 닫는다 — 실패 시 입력값을 보존하고 알린다
    const ok = await runWrite(btn, () =>
      saveBudgetPlan(myEmail, { owner: myEmail, name: draft.name, income, items }));
    if (!ok) return;
    resetPlanEdit();
    await fetchBudgetPlans();
    showToast("예산안이 저장되었습니다");
    renderAll();
  });
}
