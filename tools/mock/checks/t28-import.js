// t28 — 결혼 준비 자료 가져오기 (weddingImportModal.js)
//  ① 미리보기만으로는 아무것도 쓰지 않는다. 새 항목만 켜져 있고, 겹치거나 중복으로 보이는 행은 꺼져 있다
//  ② 가져오기는 새 문서 생성뿐이다 (art_ ID). 이미 있던 문서는 한 글자도 바뀌지 않는다
//  ③ 미리보기를 띄워 둔 사이 상대가 같은 것을 넣으면, 쓰지 않고 다시 비교해 보여 준다
//  ④ 같은 파일을 다시 고르면 전부 "이미 있음" — 가져올 것이 없다
// ※ 가짜 저장소에 문서를 만든다 — t20-nowrites보다 뒤에 돌린다.
const isOpen = id => { const el = document.getElementById(id); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };
const snapshot = () => JSON.stringify(Object.fromEntries(Object.entries(__store).map(([c, m]) => [c, [...m.entries()].filter(([id]) => !id.startsWith("art_"))])));

export default async function () {
  const t = __expect();
  const st = (await import(__appUrl("js/state.js"))).default;
  document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing) .modal-close").forEach(b => b.click());
  await __wait(350);
  await __go("wedding"); await __settle();

  // 지금 있는 항목 하나와 같은 결제·같은 분류를 가진 자료를 만든다 (중복·겹침이 나오도록)
  const ex = st.wedding.items.find(i => (i.payments ?? []).length) ?? st.wedding.items[0];
  t.ok(ex, "결혼 예산 항목이 없음 (검사 준비)");
  if (!ex) return t.done();
  const pay = (ex.payments ?? [])[0];
  const src = {
    w: { d: st.wedding.config?.date ?? "2031-01-01" },
    items: [
      { id: 901, c: "검사분류", n: `${ex.name}`, v: "", p: "", t: Number(ex.planned) || 1000, s: "", m: "", sp: false },
      { id: 902, c: "답례품", n: "검사용 답례", v: "검사상회", p: "검사상회", t: 123000, s: "", m: "", sp: false },
      { id: 903, c: "답례품", n: "검사용 포장", v: "", p: "", t: 45000, s: "", m: "", sp: true },
    ],
    pays: [
      ...(pay ? [{ id: 1, i: 901, d: pay.date ?? "", l: "계약금", a: pay.amount, k: "선결제", sm: 0 }] : []),
      { id: 2, i: 902, d: "2031-02-02", l: "계약금", a: 23000, k: "선결제", sm: 5000 },
    ],
    evs: [{ id: 911, d: "2031-03-03", t: "10:00", c: "답례품", x: "검사용 수령", v: "검사상회", dn: false, i: 902 }],
    cg: [{ id: 1, n: "검사묶음" }],
    cands: [{ id: 921, g: 1, n: "검사 후보 업체", a: 50000, m: "", o: false, u: "https://example.com/x", pk: false }],
  };
  const pick = async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify(src)], "t28.json", { type: "application/json" }));
    const inp = document.getElementById("wdImportFile");
    inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    await __wait(600);
  };
  const open = async () => {
    document.querySelector("#view-wedding .wd-header").click(); await __wait(300);
    document.getElementById("wdImportOpen").click(); await __wait(500);
  };
  const rowOf = title => [...document.querySelectorAll("#wdImportPreview .wd-imp-row")].find(r => r.querySelector(".wd-imp-title").textContent.includes(title));
  const confirmBtn = document.getElementById("wdImportConfirm");

  const before = snapshot();
  const w0 = __writes.length;

  // ① 미리보기
  await open();
  t.ok(isOpen("weddingImportModal"), "가져오기 창이 열리지 않음");
  t.ok(!isOpen("weddingSettingsModal"), "설정 창이 닫히지 않음");
  await pick();
  const dupRow = rowOf(ex.name), newRow = rowOf("검사용 답례");
  t.ok(dupRow && newRow, "미리보기에 행이 없음");
  if (!dupRow || !newRow) return t.done();
  t.ok(dupRow.classList.contains("dup") && !dupRow.querySelector("input").checked, `이미 있는 항목과 같은 행이 꺼져 있지 않음 (${dupRow.className})`);
  t.ok(newRow.classList.contains("new") && newRow.querySelector("input").checked, "새 항목이 켜져 있지 않음");
  t.ok(dupRow.querySelector(".wd-imp-match")?.textContent.includes(ex.name), "겹치는 기존 항목을 알려 주지 않음");
  const nChecked = document.querySelectorAll("#wdImportPreview [data-imp-key]:checked").length;
  t.ok(confirmBtn.textContent.includes(`${nChecked}건`), `버튼의 건수가 켜진 행 수와 다름: ${confirmBtn.textContent} / ${nChecked}`);
  t.ok(__writes.length === w0, "미리보기만으로 쓰기가 일어남");

  // ③ 그 사이 상대가 같은 자료의 항목 하나를 넣었다
  __remote("wedding_items", "art_i902", { name: "답례품 검사용 답례", category: "gift", planned: 123000, payer: "both", payments: [], memo: "", order: 99, vendorId: null });
  await __wait(200);
  const w1 = __writes.length; // __remote는 쓰기 기록에 남지 않는다
  confirmBtn.click(); await __wait(900);
  t.ok(__writes.length === w1, "그 사이 바뀐 것이 있는데도 써 버림");
  t.ok(isOpen("weddingImportModal"), "다시 비교한 미리보기가 떠 있어야 함");
  t.ok(rowOf("검사용 답례")?.classList.contains("imported"), "상대가 넣은 항목이 '이미 있음'으로 바뀌지 않음");

  // ② 가져오기
  const want = document.querySelectorAll("#wdImportPreview [data-imp-key]:checked").length;
  confirmBtn.click(); await __wait(1200); await __settle();
  const mine = __writes.slice(w1);
  t.ok(mine.length === want && want > 0, `쓴 문서 수가 켜진 행 수와 다름: ${mine.length} / ${want}`);
  t.ok(mine.every(w => w.op === "create" && w.id.startsWith("art_")), `새 문서 생성이 아닌 쓰기: ${mine.filter(w => w.op !== "create" || !w.id.startsWith("art_")).map(w => `${w.op}:${w.col}/${w.id}`).join(", ")}`);
  t.ok(snapshot() === before, "이미 있던 문서가 바뀜");
  t.ok(!isOpen("weddingImportModal"), "가져온 뒤 창이 닫히지 않음");
  const ev = __store.wedding_events.get("art_e911");
  t.ok(ev?.itemId === "art_i902", `일정이 가져온 항목에 연결되지 않음: ${ev?.itemId}`);
  const pack = __store.wedding_items.get("art_i903");
  t.ok(pack?.excludeSettle === true, "따로 계산 표시가 저장되지 않음");
  t.ok(!__store.wedding_items.has("art_i901"), "중복 의심 행이 가져와짐");
  const cand = __store.wedding_vendors.get("art_c921");
  t.ok(cand?.group === "검사묶음" && cand?.url === "https://example.com/x", "후보 업체의 묶음·링크가 저장되지 않음");
  t.ok(document.querySelector('#view-wedding [data-wd-item="art_i903"]'), "가져온 항목이 화면에 보이지 않음");

  // ④ 다시 고르면 가져올 것이 없다
  await open(); await pick();
  const left = [...document.querySelectorAll("#wdImportPreview .wd-imp-row.new")].length;
  t.ok(left === 0, `다시 골랐는데 새 항목이 남음: ${left}`);
  t.ok(rowOf("검사용 답례")?.querySelector("input").disabled, "이미 있는 행을 켤 수 있음");
  const w2 = __writes.length;
  document.getElementById("wdImportClose").click(); await __wait(400);
  t.ok(__writes.length === w2, "닫을 때 쓰기가 일어남");

  // 정리 — 뒤에 도는 검사가 영향받지 않게 가져온 문서를 지운다
  for (const col of ["wedding_items", "wedding_events", "wedding_tasks", "wedding_vendors"]) {
    for (const id of [...__store[col].keys()]) if (id.startsWith("art_")) __remote(col, id, null);
  }
  await __wait(400);
  return t.done({ wrote: mine.length });
}
