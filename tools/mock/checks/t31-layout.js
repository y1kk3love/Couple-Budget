// t31 — 화면 구성: 휴대폰 스크롤, 요약 카드 맞춤, 입력 창 순서, 분류 접기, 넓은 화면 배치
// 지금 창 크기에서 검사한다 — 320·375(휴대폰)와 1280·1440(데스크톱)에서 각각 돌린다.
// 문서를 만들므로 t20-nowrites 뒤에 돌린다.
const q = (s, r = document) => r.querySelector(s);
const qa = (s, r = document) => [...r.querySelectorAll(s)];

export default async function () {
  const t = __expect();
  const mobile = innerWidth <= 768;
  await __go("calendar"); await __settle();

  // 스크롤하는 상자는 하나 — 휴대폰은 화면 전체(헤더만 남음), 데스크톱은 내용 영역
  await __go("list"); await __settle();
  const mc = q(".main-content"), vc = q(".view-container");
  const scroller = mobile ? mc : vc;
  t.ok(scroller.scrollHeight > scroller.clientHeight + 100, "목록이 스크롤되지 않음");
  scroller.scrollTop = 400; await __wait(50);
  const headerTop = q(".main-header").getBoundingClientRect().top;
  t.ok(Math.abs(headerTop) < 1, `스크롤하면 헤더가 밀려남 (${headerTop})`);
  const sumBottom = q(".summary-bar").getBoundingClientRect().bottom;
  t.ok(mobile ? sumBottom < 60 : sumBottom > 60, `요약 카드가 ${mobile ? "휴대폰에서 계속 붙어 있음" : "데스크톱에서 사라짐"} (${Math.round(sumBottom)})`);
  // 화면을 옮기면 맨 위부터
  await __go("stats"); await __settle();
  t.ok(scroller.scrollTop === 0, `탭을 옮겼는데 맨 위가 아님 (${scroller.scrollTop})`);
  if (mobile) {
    // 마지막 내용이 하단 탭에 가리지 않는다
    mc.scrollTop = mc.scrollHeight; await __wait(50);
    const last = qa("#view-stats .stats-card").at(-1).getBoundingClientRect().bottom;
    const bar = q(".mobile-tabs").getBoundingClientRect().top;
    t.ok(last <= bar, `마지막 카드가 하단 탭에 가림 (${Math.round(last)} > ${Math.round(bar)})`);
    mc.scrollTop = 0;
  }

  // 요약 카드: 금액이 잘리거나 줄바꿈되지 않는다. 큰 금액에서도
  const big = { name: "t31 큰 수입", amount: 123450000, type: "income", category: "salary", fixed: false, ...(() => {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1;
    return { year: y, month: m, date: `${y}-${String(m).padStart(2, "0")}-01` };
  })() };
  await __go("calendar");
  for (const step of ["기본", "큰 금액"]) {
    if (step === "큰 금액") __remote("transactions", "t31big", big);
    await __wait(900); await __settle();
    qa(".summary-bar .val, .summary-bar .duo-val").forEach(v => {
      t.ok(v.scrollWidth <= v.clientWidth + 1, `${step}: 요약 금액이 카드보다 김 — ${v.textContent.slice(0, 20)} ${v.scrollWidth} > ${v.clientWidth}`);
      const lh = parseFloat(getComputedStyle(v).lineHeight) || parseFloat(getComputedStyle(v).fontSize) * 1.5;
      t.ok(v.getBoundingClientRect().height < lh * 1.8, `${step}: 요약 금액이 두 줄 — ${v.textContent.slice(0, 20)}`);
    });
  }
  if (mobile) {
    const cards = qa(".sum-card").map(c => c.getBoundingClientRect());
    t.ok(cards[1].right <= innerWidth - 10, `예산 카드가 화면 밖으로 잘림 (${Math.round(cards[1].right)} / ${innerWidth})`);
    t.ok(cards[2].left < innerWidth, "셋째 카드가 걸쳐 보이지 않음");
  }
  __remote("transactions", "t31big", null); await __wait(400); await __settle();
  // 예산 초과가 한 번만 나온다
  const budget = q(".budget-card");
  t.ok((budget.textContent.match(/초과/g) ?? []).length <= 1, `예산 초과가 두 번: ${budget.textContent.replace(/\s+/g, " ").trim()}`);

  // 달력: 수입도 금액으로 보인다, 칸 밖으로 크게 나가지 않는다
  const inc = qa("#view-calendar .cal-inc");
  t.ok(inc.length > 0 && inc.every(e => e.offsetParent), "달력에서 수입 금액이 보이지 않음");
  qa("#view-calendar .cal-inc, #view-calendar .cal-exp").forEach(e => {
    const r = document.createRange(); r.selectNodeContents(e);
    const over = r.getBoundingClientRect().right - e.closest(".cal-cell").getBoundingClientRect().right;
    t.ok(over <= 2, `달력 금액이 옆 칸을 침범 — ${e.textContent.trim()} ${over.toFixed(1)}px`);
  });

  // 입력 창: 금액 다음이 내용, 그다음이 카테고리
  (q("#addTxBtn").offsetParent ? q("#addTxBtn") : q("#mobAddBtn")).click(); await __wait(500); await __settle();
  const y = id => document.getElementById(id).getBoundingClientRect().top;
  t.ok(y("txAmount") < y("txMemo") && y("txMemo") < y("txCategoryChips"), "입력 창 순서가 금액 → 내용 → 카테고리가 아님");
  const sug = q("#txNameSuggest"), footer = q("#txModal .modal-footer").getBoundingClientRect().top;
  if (!sug.classList.contains("hidden") && innerHeight >= 700) t.ok(sug.getBoundingClientRect().bottom <= footer, "이름 추천이 저장 버튼에 가림");
  q("#modalClose").click(); await __wait(400); await __settle();

  // 결혼 예산: 항목이 많으면 분류가 접힌 채로 시작한다
  await __go("wedding"); await __wait(400);
  q('#view-wedding .scope-btn[data-seg="budget"]').click(); await __wait(150); await __settle();
  const cats = ["venue", "sdm", "jewelry", "honeymoon"];
  for (let i = 0; i < 14; i++) __remote("wedding_items", `t31i${i}`, { name: `t31 항목 ${i}`, category: cats[i % 4], planned: 1000000, payer: "both", memo: "", order: 50 + i, payments: [] });
  await __wait(500); await __settle();
  const rows = () => qa("#view-wedding [data-wd-item]:not(.flip-ghost)");
  const heads = () => qa("#view-wedding [data-wd-cat]");
  const mode = q('#wdBudgetMode [data-wd-mode="category"]');
  if (mode.getAttribute("aria-pressed") !== "true") { mode.click(); await __settle(); }
  if (qa("#view-wedding .wd-cat-group.open").length === heads().length) { q("#wdFoldAll").click(); await __settle(); }
  t.ok(heads().length >= 4 && rows().length === 0, `접힌 상태에 항목이 보임 (${rows().length}개, 분류 ${heads().length}개)`);
  t.ok(heads().every(h => h.getAttribute("role") === "button" && h.tabIndex === 0 && h.getAttribute("aria-expanded") === "false"), "분류 제목이 키보드·낭독기로 쓸 수 없음");
  t.ok(heads().every(h => h.getBoundingClientRect().height >= 44), "분류 제목 누름 영역이 44px 미만");
  // 상대가 접힌 분류의 항목을 고치면 분류 카드가 반짝인다
  __remote("wedding_items", "t31i0", { planned: 1100000 }, true); await __wait(300);
  t.ok(q('#view-wedding [data-flip-key="wdcat/venue"]').classList.contains("m-remote"), "접힌 분류의 상대 변경이 표시되지 않음");
  await __settle();
  // 하나만 펼치기 — 그 분류의 항목만, 포커스는 제목에 그대로
  q('[data-wd-cat="venue"]').click(); await __settle();
  const venue = q('#view-wedding [data-flip-key="wdcat/venue"]');
  t.ok(rows().length > 0 && rows().every(r => venue.contains(r)), "펼친 분류의 항목만 보여야 함");
  t.ok(document.activeElement?.dataset.wdCat === "venue" && document.activeElement.getAttribute("aria-expanded") === "true", "펼친 뒤 포커스가 제목에 없음");
  // 모두 펼치기 → 모두 접기
  q("#wdFoldAll").click(); await __settle();
  t.ok(rows().length >= 14 && q("#wdFoldAll").textContent === "모두 접기", `모두 펼치기가 안 됨 (${rows().length}개)`);
  q("#wdFoldAll").click(); await __settle();
  t.ok(rows().length === 0, "모두 접기가 안 됨");
  // 상태로 걸러 보면 접혀 있어도 항목이 보인다
  const st = qa("#view-wedding [data-wd-status]").find(b => b.dataset.wdStatus);
  st.click(); await __settle();
  t.ok(rows().length > 0 && !q("#wdFoldAll"), "상태로 걸렀는데 항목이 접혀 있음");
  q('#view-wedding [data-wd-status=""]').click(); await __settle();
  // 접힌 분류의 항목을 저장하면 그 분류가 펼쳐진다
  q("#wdItemAddBtn").click(); await __wait(300); await __settle();
  q("#wdItemName").value = "t31 새 항목"; q("#wdItemCategory").value = "honeymoon"; q("#wdItemPlanned").value = "500000";
  q("#wdItemSave").click(); await __wait(700); await __settle();
  t.ok(rows().some(r => r.textContent.includes("t31 새 항목")), "저장한 항목이 접힌 분류에 숨음");

  // 넓은 화면: 달력 옆에 그날 내역, 내용 폭 제한
  if (innerWidth >= 1200) {
    await __go("calendar"); await __settle();
    const cal = q(".calendar-wrap").getBoundingClientRect(), day = q(".cal-day-panel").getBoundingClientRect();
    t.ok(day.left >= cal.right && Math.abs(day.top - cal.top) < 4, "그날 내역이 달력 옆에 있지 않음");
  }
  if (!mobile) {
    await __go("list"); await __settle();
    const w = q("#view-list").getBoundingClientRect().width;
    t.ok(w <= 1121, `내용 폭이 1120px를 넘음 (${Math.round(w)})`);
  }

  // 뒷정리
  Object.entries(__store.wedding_items).forEach(([id, d]) => { if (id.startsWith("t31i") || d.name === "t31 새 항목") __remote("wedding_items", id, null); });
  // 접힘 상태·보기 방식은 모듈에 남는다 — 뒤에 도는 검사가 항목 행을 찾을 수 있게 순서대로 보기로 돌려 둔다
  await __wait(300); await __go("wedding"); await __settle();
  q('#wdBudgetMode [data-wd-mode="order"]')?.click();
  await __go("calendar"); await __settle();
  return t.done({ width: innerWidth });
}
