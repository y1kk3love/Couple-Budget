// t30 — 결혼 서류 (계약서 사진·PDF)
//  ① 목록: 시드의 서류 두 개가 보이고, 목록을 보는 것만으로는 내용 조각을 읽지 않는다
//  ② 보기: 사진은 그림으로, PDF는 열기·내려받기 링크로 — 열어 보는 것은 아무것도 쓰지 않는다
//  ③ 올리기: 새 문서만 만든다(조각 → 정보 순). 형식이 다른 파일은 올리지 않는다. 큰 사진은 줄여서 올린다
//  ④ 정보 수정: 바뀐 것만 쓴다
//  ⑤ 지우기: 그 파일의 문서만 지운다 — 다른 서류·설정·예전 하객 문서는 그대로
//  ⑥ 좁은 화면에서도 세그먼트 일곱 칸이 한 줄
// ※ 문서를 만들고 지우므로 t20-nowrites 뒤에 돌린다.
const isOpen = id => { const el = document.getElementById(id); return !el.classList.contains("hidden") && !el.classList.contains("is-closing"); };
const confirmBox = () => document.querySelector(".confirm-overlay:not(.is-closing)");
const wr = from => __writes.slice(from).map(w => `${w.op}:${w.col}/${w.id}`);
const keys = col => [...(__store[col]?.keys() ?? [])].sort();

function pick(files) {
  const input = document.getElementById("wdFileInput");
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
// 큰 사진 한 장 — 긴 쪽 2600px, 잡음이라 PNG로 1.2MB를 넘는다 (줄여서 올리는지 보려는 것)
async function bigPhoto() {
  const c = document.createElement("canvas"); c.width = 2600; c.height = 700;
  const g = c.getContext("2d");
  const img = g.createImageData(c.width, c.height);
  let x = 12345;
  for (let i = 0; i < img.data.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; img.data[i] = (i & 3) === 3 ? 255 : x >>> 24; }
  g.putImageData(img, 0, 0);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  return new File([blob], "큰 사진.png", { type: "image/png" });
}

export default async function () {
  const t = __expect();
  const st = (await import(__appUrl("js/state.js"))).default;
  const closeAll = async () => {
    confirmBox()?.querySelector(".confirm-cancel")?.click();
    document.querySelectorAll(".modal-overlay:not(.hidden):not(.is-closing) .modal-close").forEach(b => b.click());
    await __wait(350);
    confirmBox()?.querySelector(".confirm-ok")?.click(); // "입력을 버릴까요?"
    await __wait(250);
  };
  const seg = async name => { document.querySelector(`#view-wedding .scope-btn[data-seg="${name}"]`).click(); await __wait(300); await __settle(); };
  await closeAll();
  __remote("wedding_guests", "t30guest", { name: "예전 하객 문서", side: "bride" }); // 같은 컬렉션에 남아 있을 수 있는 문서
  const settingsBefore = JSON.stringify([__store.settings.get("budget"), __store.settings.get("wedding")]);

  // ① 목록
  await __go("wedding"); await __settle(); await __wait(400);
  const reads0 = __readCount;
  await seg("files");
  const rows = () => [...document.querySelectorAll("#view-wedding [data-wd-file]")];
  t.ok(rows().length === 2, `서류 행 ${rows().length}개 (기대 2)`);
  t.ok(!document.querySelector("#view-wedding").textContent.includes("예전 하객 문서"), "하객 문서가 서류로 보임");
  t.ok(__readCount === reads0, `세그먼트를 여는 것만으로 문서를 읽음 (${__readCount - reads0})`);
  t.ok(document.getElementById("addTxBtn").textContent.includes("서류"), `추가 버튼 이름: ${document.getElementById("addTxBtn").textContent.trim()}`);

  // ② 보기
  const w0 = __writes.length;
  document.querySelector('[data-wd-file="file_s1"]').click(); await __wait(700);
  const img = document.querySelector("#wdFileViewBody img.wd-file-img");
  t.ok(isOpen("weddingFileViewModal") && img, "사진 서류가 그림으로 보이지 않음");
  if (img) {
    await img.decode().catch(() => {});
    t.ok(img.naturalWidth === 240 && img.naturalHeight === 320, `사진 크기 ${img.naturalWidth}×${img.naturalHeight} (기대 240×320)`);
    t.ok(img.src.startsWith("blob:"), "그림 주소가 blob이 아님");
  }
  const dl = document.querySelector("#wdFileViewBody a[download]");
  t.ok(dl && dl.download === "예식장 계약서 (사진).png", `내려받기 이름: ${dl?.download}`);
  await closeAll();
  document.querySelector('[data-wd-file="file_s2"]').click(); await __wait(700);
  const open = document.querySelector('#wdFileViewBody a[target="_blank"]');
  t.ok(open && open.href.startsWith("blob:") && !document.querySelector("#wdFileViewBody img"), "PDF 서류에 열기 링크가 없음");
  if (open) {
    const b = await (await fetch(open.href)).blob();
    t.ok(b.type === "application/pdf" && (await b.text()).startsWith("%PDF-"), `PDF 내용이 다름 (${b.type})`);
  }
  await closeAll();
  t.ok(wr(w0).length === 0, `열어 보기만 했는데 씀: ${wr(w0).join(", ")}`);

  // 저장된 형식이 바뀌어 있어도 실행되는 문서로 열지 않는다
  __remote("wedding_guests", "file_s2", { mime: "text/html" }, true);
  const files = await import(__appUrl("js/weddingDb.js"));
  await files.fetchWeddingFiles();
  await seg("budget"); await seg("files");
  document.querySelector('[data-wd-file="file_s2"]').click(); await __wait(700);
  const dl2 = document.querySelector("#wdFileViewBody a[download]");
  if (dl2) { const b = await (await fetch(dl2.href)).blob(); t.ok(b.type !== "text/html", `바뀐 형식 그대로 열림: ${b.type}`); }
  t.ok(dl2 && !document.querySelector('#wdFileViewBody a[target="_blank"]'), "알 수 없는 형식에 새 탭 열기 링크가 있음");
  await closeAll();
  __remote("wedding_guests", "file_s2", { mime: "application/pdf" }, true);
  await files.fetchWeddingFiles();

  // ③ 올리기 — 형식이 다른 파일
  document.getElementById("wdFileAddBtn").click(); await __wait(350);
  const w1 = __writes.length;
  pick([new File(["<b>x</b>"], "나쁜 파일.html", { type: "text/html" })]);
  await __wait(100);
  t.ok(document.querySelector("#wdFileChosen .bad"), "올릴 수 없는 파일에 표시가 없음");
  document.getElementById("wdFileSave").click(); await __wait(400);
  t.ok(wr(w1).length === 0 && isOpen("weddingFileModal"), `형식이 다른 파일인데 씀: ${wr(w1).join(", ")}`);

  // 큰 사진 + PDF 두 개를 한 번에
  const photo = await bigPhoto();
  t.ok(photo.size > 1.2 * 1024 * 1024, `검사용 사진이 작음 (${photo.size})`);
  const pdfBytes = new Uint8Array(900 * 1024).fill(32); pdfBytes.set(new TextEncoder().encode("%PDF-1.4\n"));
  pick([photo, new File([pdfBytes], "잔금 영수증.pdf", { type: "application/pdf" })]);
  await __wait(100);
  t.ok(document.getElementById("wdFileNameRow").classList.contains("hidden"), "여러 개를 골랐는데 이름 칸이 보임");
  t.ok(/2개 올리기/.test(document.getElementById("wdFileSave").textContent), `버튼: ${document.getElementById("wdFileSave").textContent}`);
  document.getElementById("wdFileItem").value = "wi1";
  const guestsBefore = keys("wedding_guests");
  document.getElementById("wdFileSave").click();
  for (let i = 0; i < 80 && isOpen("weddingFileModal"); i++) await __wait(150);
  await __wait(500); await __settle();
  t.ok(!isOpen("weddingFileModal"), "올린 뒤 창이 닫히지 않음");
  const made = wr(w1);
  t.ok(made.length > 0 && made.every(x => x.startsWith("create:")), `새 문서 만들기 외의 쓰기: ${made.filter(x => !x.startsWith("create:")).join(", ")}`);
  const newIds = keys("wedding_guests").filter(id => !guestsBefore.includes(id));
  t.ok(newIds.length === 2, `새 서류 ${newIds.length}개 (기대 2)`);
  const metas = newIds.map(id => ({ id, ...__store.wedding_guests.get(id) }));
  const mPhoto = metas.find(m => m.name === "큰 사진"), mPdf = metas.find(m => m.name === "잔금 영수증");
  t.ok(mPhoto && mPdf, `이름: ${metas.map(m => m.name).join(", ")}`);
  if (mPhoto) {
    t.ok(mPhoto.mime === "image/jpeg" && mPhoto.size < photo.size, `큰 사진이 줄지 않음 (${mPhoto.mime}, ${mPhoto.size} / 원본 ${photo.size})`);
    t.ok(mPhoto.itemId === "wi1" && mPhoto.owner === st.currentUser.email && mPhoto.kind === "file", "정보(연결 항목·올린 사람)가 다름");
  }
  if (mPdf) {
    t.ok(mPdf.chunks === 2 && mPdf.size === pdfBytes.length, `PDF 조각 ${mPdf.chunks}개, 크기 ${mPdf.size}`);
    // 조각이 먼저, 정보가 나중
    const order = made.map(x => x.split("/")[1]);
    t.ok(order.indexOf(`wfile_${mPdf.id}_1`) < order.indexOf(mPdf.id), "정보 문서가 조각보다 먼저 쓰임");
    t.ok(__store.settings.get(`wfile_${mPdf.id}_0`).data.toUint8Array().length <= 800 * 1024, "조각이 한도보다 큼");
  }
  t.ok(rows().length === 4, `올린 뒤 서류 행 ${rows().length}개 (기대 4)`);

  // 올린 사진을 다시 열면 줄인 크기의 그림이 나온다
  if (mPhoto) {
    document.querySelector(`[data-wd-file="${mPhoto.id}"]`).click(); await __wait(900);
    const im = document.querySelector("#wdFileViewBody img.wd-file-img");
    if (im) await im.decode().catch(() => {});
    t.ok(im && Math.max(im.naturalWidth, im.naturalHeight) === 2400, `줄인 사진 크기 ${im?.naturalWidth}×${im?.naturalHeight} (긴 쪽 2400 기대)`);

    // ④ 정보 수정
    document.getElementById("wdFileViewEdit").click(); await __wait(450);
    t.ok(isOpen("weddingFileModal") && document.getElementById("wdFilePickRow").classList.contains("hidden"), "정보 수정 창이 아님");
    const w2 = __writes.length;
    document.getElementById("wdFileSave").click(); await __wait(400);
    t.ok(wr(w2).length === 0, `고친 것이 없는데 씀: ${wr(w2).join(", ")}`);
    document.querySelector(`[data-wd-file="${mPhoto.id}"]`).click(); await __wait(600);
    document.getElementById("wdFileViewEdit").click(); await __wait(450);
    const name = document.getElementById("wdFileName");
    name.value = "예식장 계약서 2쪽"; name.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("wdFileSave").click(); await __wait(600); await __settle();
    t.ok(wr(w2).join() === `update:wedding_guests/${mPhoto.id}`, `정보 수정의 쓰기: ${wr(w2).join(", ")}`);
    const after = __store.wedding_guests.get(mPhoto.id);
    t.ok(after.name === "예식장 계약서 2쪽" && after.itemId === "wi1" && after.chunks === mPhoto.chunks && after.owner === mPhoto.owner, "이름 외의 정보가 바뀜");
  }

  // ⑤ 지우기
  for (const m of [mPhoto, mPdf].filter(Boolean)) {
    document.querySelector(`[data-wd-file="${m.id}"]`).click(); await __wait(600);
    document.getElementById("wdFileViewEdit").click(); await __wait(450);
    const w3 = __writes.length;
    document.getElementById("wdFileDelete").click(); await __wait(300);
    t.ok(confirmBox(), "지우기 전에 묻지 않음");
    confirmBox()?.querySelector(".confirm-ok").click(); await __wait(700); await __settle();
    const want = [`delete:wedding_guests/${m.id}`, ...Array.from({ length: m.chunks }, (_, i) => `delete:settings/wfile_${m.id}_${i}`)].sort();
    t.ok(wr(w3).sort().join() === want.join(), `지우기의 쓰기: ${wr(w3).join(", ")}`);
  }
  t.ok(rows().length === 2, `지운 뒤 서류 행 ${rows().length}개 (기대 2)`);
  t.ok(keys("wedding_guests").join() === ["file_s1", "file_s2", "t30guest"].join(), `남은 문서: ${keys("wedding_guests").join(", ")}`);
  t.ok(keys("settings").join() === ["budget", "wedding", "wfile_file_s1_0", "wfile_file_s2_0"].join(), `settings: ${keys("settings").join(", ")}`);
  t.ok(JSON.stringify([__store.settings.get("budget"), __store.settings.get("wedding")]) === settingsBefore, "설정 문서가 바뀜");
  t.ok(JSON.stringify(__store.wedding_guests.get("t30guest")) === JSON.stringify({ name: "예전 하객 문서", side: "bride" }), "예전 하객 문서가 바뀜");

  // ⑥ 세그먼트 한 줄
  const btns = [...document.querySelectorAll("#view-wedding .wd-seg .scope-btn")];
  t.ok(btns.length === 7, `세그먼트 ${btns.length}칸 (기대 7)`);
  if (innerWidth <= 480) {
    const tops = new Set(btns.map(b => Math.round(b.getBoundingClientRect().top)));
    const bar = document.querySelector("#view-wedding .wd-seg");
    t.ok(tops.size === 1 && bar.scrollWidth <= bar.clientWidth + 1, `좁은 화면에서 세그먼트가 한 줄이 아님 (줄 ${tops.size}, ${bar.scrollWidth}/${bar.clientWidth})`);
    t.ok(btns.every(b => b.getAttribute("aria-label") || b.textContent.trim()), "이름 없는 세그먼트 버튼");
  }

  __remote("wedding_guests", "t30guest", null);
  await files.fetchWeddingFiles();
  await seg("budget");
  await __go("calendar"); await __settle();
  return t.done({ width: innerWidth });
}
