// t32 — 저장해 둔 화면으로 바로 열기 (js/snapshot.js)와 오프라인
//  ① 이번 달을 다 읽으면 기기에 저장하고, 로그아웃하면 지운다
//  ② 다시 로그인하면 서버를 기다리지 않고 저장본이 보인다. 그동안 수정 창은 열리지 않고, 최신본이 오면 바뀐다
//  ③ 저장본과 서버본이 같으면 화면을 다시 그리지 않는다
//  ④ 연결이 없으면 저장본 + 안내, 다른 달은 "불러오지 못했어요". 연결이 돌아오면 스스로 최신본으로
//  ⑤ 이 모든 동안 아무것도 쓰지 않는다
const KEY = "couple-budget-saved-mock";
const MARK = "저장본에만 있는 이름";
const isOpen = id => { const o = document.getElementById(id); return !o.classList.contains("hidden") && !o.classList.contains("is-closing"); };

export default async function () {
  const t = __expect();
  const st = (await import(__appUrl("js/state.js"))).default;
  const email = st.currentUser.email;
  const latency = window.__latency;
  const note = document.getElementById("savedNote");
  const noteShown = () => !note.classList.contains("hidden");
  const has = text => document.getElementById("view-list").textContent.includes(text);
  document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing) .modal-close").forEach(b => b.click());
  await __wait(350);

  try {
    document.getElementById("currentMonthLabel").click(); await __wait(400); // 이번 달로
    await __go("list"); await __settle();
    const writes = __writes.length;

    // ① 저장과 삭제
    const saved = localStorage.getItem(KEY);
    t.ok(saved, "이번 달을 읽었는데 저장본이 없음");
    if (!saved) return t.done();
    t.ok(!saved.includes("payments"), "저장본에 결혼 예산이 들어 있음");
    __loginAs(null); await __wait(50);
    t.ok(localStorage.getItem(KEY) === null, "로그아웃했는데 저장본이 남아 있음");

    // ② 저장본 → 최신본
    const old = JSON.parse(saved);
    old.transactions[0].name = MARK;
    localStorage.setItem(KEY, JSON.stringify(old));
    window.__latency = 700;
    __loginAs(email); await __wait(150);
    t.ok(has(MARK), "저장본이 바로 보이지 않음");
    t.ok(document.querySelectorAll("#summaryBar .sum-card").length === 4 && !document.getElementById("summaryBar").textContent.includes("—"), "저장본의 요약이 비어 있음");
    document.querySelector("#view-list .tx-item").click(); await __wait(80);
    t.ok(!isOpen("txModal"), "저장본에서 수정 창이 열림");
    document.getElementById("budgetCard").click(); await __wait(80);
    t.ok(!isOpen("budgetModal"), "저장본에서 예산 창이 열림");
    await __wait(3200);
    t.ok(!has(MARK) && st.saved === null, "최신본이 왔는데 저장본이 남아 있음");
    t.ok(!noteShown(), "최신본이 왔는데 안내가 남아 있음");
    document.querySelector("#view-list .tx-item").click(); await __wait(500);
    t.ok(isOpen("txModal"), "최신본인데 수정 창이 열리지 않음");
    document.querySelector("#txModal .modal-close").click(); await __wait(350);
    t.ok(!localStorage.getItem(KEY)?.includes(MARK), "저장본이 최신본으로 갱신되지 않음");

    // ③ 내용이 같으면 그대로 둔다
    const same = localStorage.getItem(KEY);
    __loginAs(null); await __wait(50);
    localStorage.setItem(KEY, same);
    window.__latency = 200;
    __loginAs(email); await __wait(100);
    const row = document.querySelector("#view-list .tx-item");
    await __wait(1500);
    t.ok(st.saved === null && row?.isConnected, "저장본과 같은 내용인데 화면을 다시 그림");

    // ④ 오프라인
    const keep = localStorage.getItem(KEY);
    __loginAs(null); await __wait(50);
    localStorage.setItem(KEY, keep);
    window.__offline = true;
    __loginAs(email);
    await __wait(6500); // 누적 잔액 등은 실시간 사본을 4초까지 기다린다
    t.ok(document.querySelector("#view-list .tx-item") && noteShown() && note.querySelector("button"), "오프라인에서 저장본과 안내가 보이지 않음");
    t.ok(document.querySelector("#summaryBar .hero"), "오프라인에서 요약이 사라짐");
    document.getElementById("prevMonth").click(); await __wait(900);
    t.ok(document.querySelector("#view-list .load-retry-btn") && !noteShown(), "저장본이 없는 달에서 실패 안내가 보이지 않음");
    t.ok(getComputedStyle(document.getElementById("summaryBar")).display === "none", "읽지 못한 달에 앞 달의 요약이 남아 있음");
    document.getElementById("nextMonth").click(); await __wait(900);
    t.ok(noteShown() && document.querySelector("#view-list .tx-item"), "이번 달로 돌아왔는데 저장본이 보이지 않음");
    t.ok(document.documentElement.scrollWidth <= innerWidth, "안내 때문에 화면이 옆으로 넘침");
    __online(); await __wait(1500);
    t.ok(st.saved === null && !noteShown(), "연결이 돌아왔는데 최신본으로 바뀌지 않음");

    // ⑤ 쓰기 없음
    t.ok(__writes.length === writes, `쓰기가 생김: ${__writes.slice(writes).map(w => `${w.op}:${w.col}/${w.id}`).join(", ")}`);
  } finally {
    window.__offline = false;
    window.__latency = latency;
  }
  return t.done();
}
