// t29 — 결제를 각자 몫으로 나눠 적기 (weddingModal.js의 결제 내역, weddingCalc.js)
//  ① 손대지 않은 결제는 저장해도 한 글자도 바뀌지 않는다 (예전에는 열고 저장만 해도 settledAmount가 덧붙었다)
//  ② "각자 나눠 적기"는 반반으로 시작하고 낸 돈은 비워 둔다. "합쳐서 적기"로 되돌리면 원래 기록 그대로다
//  ③ 한 사람 몫을 고치면 나머지가 상대 몫이 되고, 저장하면 split과 합계(settledAmount)가 함께 적힌다
//  ④ 공동 항목의 새 결제는 처음부터 나눠 적고, 한 사람이 부담하는 항목의 새 결제는 전과 같다
// ※ 가짜 저장소에 문서를 만든다 — t20-nowrites보다 뒤에 돌린다.
const isOpen = id => { const el = document.getElementById(id); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };
const ID = "t29_a";

export default async function () {
  const t = __expect();
  document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing) .modal-close").forEach(b => b.click());
  await __wait(350);
  await __go("wedding"); await __settle();
  document.querySelector('#view-wedding .scope-btn[data-seg="budget"]')?.click(); await __wait(200);

  const pays = () => JSON.stringify(__store.wedding_items.get(ID)?.payments);
  const legacy = [{ label: "계약금", amount: 300000, date: "2031-01-05", settled: true }, { label: "잔금", amount: 700001, date: "2031-02-05", settledAmount: 200000, settled: false }];
  __remote("wedding_items", ID, { name: "검사용 나눔", category: "etc_w", planned: 1000001, payer: "both", memo: "", order: 90, vendorId: null, payments: legacy });
  await __wait(500); await __settle();
  const before = pays();

  const row  = () => document.querySelector(`#view-wedding [data-wd-item="${ID}"]`);
  const open = async () => { row().click(); await __wait(450); };
  const save = async () => { document.getElementById("wdItemSave").click(); await __wait(700); await __settle(); };
  const payRow = i => document.querySelector(`#wdPayments [data-pay-row="${i}"]`);
  const type = (el, v) => { el.focus(); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  t.ok(row(), "검사용 항목이 화면에 없음 (검사 준비)");
  if (!row()) return t.done();

  // ① 이름만 고쳐 저장 — 결제 기록은 그대로
  await open();
  t.ok(isOpen("weddingItemModal"), "항목 창이 열리지 않음");
  t.ok(!payRow(0).querySelector(".wd-pay-split") && payRow(0).querySelector("[data-settle-i]")?.value === "300000", "합쳐 적은 결제가 정산 칸 하나로 보이지 않음");
  t.ok(payRow(0).classList.contains("settled"), "전액 정산된 과거 결제가 정산 완료로 보이지 않음");
  type(document.getElementById("wdItemName"), "검사용 나눔 2");
  await save();
  t.ok(__store.wedding_items.get(ID)?.name === "검사용 나눔 2", "이름이 저장되지 않음");
  t.ok(pays() === before, `손대지 않은 결제 기록이 바뀜: ${pays()}`);

  // ② 나눠 적기 → 되돌리기
  await open();
  payRow(1).querySelector("[data-split-on]").click(); await __wait(80);
  let shares = [...payRow(1).querySelectorAll(".wd-split-share")].map(i => i.value);
  let paid   = [...payRow(1).querySelectorAll(".wd-split-paid")].map(i => i.value);
  t.ok(shares.join() === "350001,350000", `기본 몫이 반반이 아님: ${shares}`);
  t.ok(paid.join() === ",", `낸 돈을 추측해 채움: ${paid}`);
  t.ok(payRow(1).querySelector(".wd-split-note")?.textContent.includes("200,000"), "전에 적은 정산 금액을 알려 주지 않음");
  payRow(1).querySelector("[data-split-undo]").click(); await __wait(80);
  t.ok(!payRow(1).querySelector(".wd-pay-split") && payRow(1).querySelector("[data-settle-i]")?.value === "200000", "합쳐서 적기로 되돌아가지 않음");
  await save();
  t.ok(pays() === before, `되돌린 뒤 저장했는데 결제 기록이 바뀜: ${pays()}`);

  // ③ 몫을 고치고 한 사람만 다 냄 → 저장
  await open();
  payRow(0).querySelector("[data-split-on]").click(); await __wait(80);
  const [s0, s1] = payRow(0).querySelectorAll(".wd-split-share");
  type(s0, "100000");
  t.ok(s1.value === "200000", `상대 몫이 나머지로 바뀌지 않음: ${s1.value}`);
  t.ok(document.activeElement === s0 && s0.value === "100000", "입력 중인 칸이 다시 그려져 포커스를 잃음");
  payRow(0).querySelector('[data-split-k="0"] .wd-split-full').click(); await __wait(80);
  t.ok(payRow(0).querySelector('[data-split-k="0"]').classList.contains("done"), "다 냄 표시가 붙지 않음");
  t.ok(!payRow(0).classList.contains("settled"), "한 사람만 냈는데 정산 완료로 보임");
  await save();
  const saved = __store.wedding_items.get(ID)?.payments ?? [];
  const sp = saved[0]?.split ?? [];
  t.ok(sp.length === 2 && sp[0].who && sp[1].who && sp[0].who !== sp[1].who, `두 사람으로 나뉘지 않음: ${JSON.stringify(sp)}`);
  t.ok(sp[0]?.share === 100000 && sp[0]?.paid === 100000 && sp[1]?.share === 200000 && sp[1]?.paid === 0, `저장된 몫·낸 돈이 다름: ${JSON.stringify(sp)}`);
  t.ok(saved[0]?.settledAmount === 100000 && saved[0]?.settled === false, `합계가 낸 돈의 합과 다름: ${JSON.stringify(saved[0])}`);
  t.ok(JSON.stringify(saved[1]) === JSON.stringify(legacy[1]), `손대지 않은 다른 결제가 바뀜: ${JSON.stringify(saved[1])}`);
  const who = row()?.querySelector(".wd-who-line")?.textContent ?? "";
  t.ok(who.includes("다 냄") && who.includes("200,000원 남음"), `예산 줄에 사람별 상태가 없음: "${who}"`);

  // 정산 탭 — 사람별 남은 몫
  document.querySelector('#view-wedding .scope-btn[data-seg="settle"]').click(); await __wait(300);
  const persons = [...document.querySelectorAll("#view-wedding .wd-settle-person")].map(e => e.textContent.replace(/\s+/g, " ").trim());
  t.ok(persons.some(x => x.includes("남은 몫") && x.includes("200,000원")), `정산 탭에 남은 몫이 없음: ${persons.join(" | ")}`);
  t.ok(persons.some(x => x.includes("나눠 적지 않은 미정산")), "나눠 적지 않은 미정산이 따로 보이지 않음");
  document.querySelector('#view-wedding .scope-btn[data-seg="budget"]').click(); await __wait(300);

  // ④ 새 결제 — 공동 항목은 나눠서, 한 사람 항목은 전처럼
  const w0 = __writes.length;
  const addPay = async () => {
    document.querySelector('#wdPayments [data-pay-label="중도금"]').click(); await __wait(60);
    type(document.querySelector("#wdPayments .wd-pay-in-amount"), "50000");
    document.querySelector("#wdPayments .wd-pay-in-add").click(); await __wait(80);
    return [...document.querySelectorAll("#wdPayments .wd-pay-row")].at(-1);
  };
  await open();
  let added = await addPay();
  t.ok([...added.querySelectorAll(".wd-split-share")].map(i => i.value).join() === "25000,25000", "공동 항목의 새 결제가 반반으로 나뉘지 않음");
  document.getElementById("wdItemPayer").selectedIndex = 0; // 한 사람이 부담
  added = await addPay();
  t.ok(!added.querySelector(".wd-pay-split") && added.querySelector("[data-settle-i]"), "한 사람이 부담하는 항목의 새 결제가 나뉨");
  document.querySelector("#weddingItemModal .modal-close").click(); await __wait(400);
  t.ok(__writes.length === w0, "저장하지 않고 닫았는데 쓰기가 일어남");

  // 정리
  __remote("wedding_items", ID, null);
  await __wait(400);
  return t.done();
}
