// 결혼 서류(계약서 사진·PDF) — 조각 나누기·검사(js/weddingFileCalc.js)와 저장·읽기·삭제(js/weddingDb.js)
// 파일 내용은 지어낸 바이트다.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import state from "../js/state.js";
import * as wdb from "../js/weddingDb.js";
import {
  FILE_CHUNK, FILE_MAX, safeMime, fileKind, checkFile, splitBytes, joinBytes, chunkId, fmtSize, baseName, fileFromDoc,
} from "../js/weddingFileCalc.js";

const store = col => globalThis.__store[col] ?? new Map();
const writes = () => globalThis.__writes.map(w => `${w.op}:${w.col}/${w.id}`);
const bytesOf = (n, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);

// 같은 컬렉션에 남아 있을 수 있는 예전 하객 문서, 그리고 settings의 진짜 설정 — 어느 것도 건드리면 안 된다
const LEGACY_GUEST = { name: "김하객", side: "groom", count: 2 };
const SETTINGS = { budget: { amount: 2000000 }, wedding: { date: "2030-05-05", memo: "메모" } };

beforeEach(() => {
  globalThis.__latency = 0;
  globalThis.__failWrites = false;
  globalThis.__failReads = false;
  globalThis.__resetStore({
    transactions: {}, fixed_items: {}, budget_plans: {},
    settings: structuredClone(SETTINGS),
    wedding_guests: { g1: { ...LEGACY_GUEST } },
    wedding_items: {}, wedding_tasks: {}, wedding_vendors: {}, wedding_events: {},
  });
  state.wedding.files = [];
  state.wedding.loadError = false;
});

test("safeMime·fileKind: 사진과 PDF만 인정하고, 그 밖은 일반 파일", () => {
  assert.equal(safeMime("image/jpeg"), "image/jpeg");
  assert.equal(safeMime("IMAGE/PNG; charset=binary"), "image/png");
  assert.equal(safeMime("", "계약서.PDF"), "application/pdf");
  assert.equal(safeMime("application/octet-stream", "사진.jpg"), "image/jpeg");
  // 저장된 형식이 바뀌어 있어도 앱 주소에서 실행될 수 있는 형식으로는 열지 않는다
  for (const bad of ["text/html", "image/svg+xml", "application/javascript", "application/xhtml+xml"]) {
    assert.equal(safeMime(bad, "x.pdf"), "application/octet-stream", bad);
  }
  assert.equal(fileKind("image/webp"), "image");
  assert.equal(fileKind("application/pdf"), "pdf");
  assert.equal(fileKind("text/html", "a.html"), "other");
});

test("checkFile: 형식·빈 파일·크기", () => {
  assert.equal(checkFile({ size: 1000, type: "image/jpeg", name: "a.jpg" }), null);
  assert.equal(checkFile({ size: FILE_MAX, type: "application/pdf", name: "a.pdf" }), null);
  assert.match(checkFile({ size: FILE_MAX + 1, type: "application/pdf", name: "a.pdf" }), /너무 커요/);
  assert.match(checkFile({ size: 0, type: "image/png", name: "a.png" }), /빈 파일/);
  assert.match(checkFile({ size: 10, type: "application/zip", name: "a.zip" }), /사진.*PDF/);
});

test("splitBytes·joinBytes: 나눴다 합치면 원본 그대로, 조각은 한도를 넘지 않는다", () => {
  for (const n of [1, FILE_CHUNK - 1, FILE_CHUNK, FILE_CHUNK + 1, FILE_CHUNK * 2 + 123]) {
    const src = bytesOf(n);
    const parts = splitBytes(src);
    assert.equal(parts.length, Math.ceil(n / FILE_CHUNK), `조각 수 (${n})`);
    assert.ok(parts.every(p => p.length <= FILE_CHUNK && p.length > 0));
    assert.deepEqual(joinBytes(parts), src);
  }
  assert.deepEqual(splitBytes(new Uint8Array(0)), []);
});

test("fmtSize·baseName·chunkId", () => {
  assert.equal(fmtSize(512), "512B");
  assert.equal(fmtSize(340 * 1024), "340KB");
  assert.equal(fmtSize(1.25 * 1024 * 1024), "1.3MB");
  assert.equal(fmtSize(15 * 1024 * 1024), "15MB");
  assert.equal(baseName("예식장 계약서.pdf"), "예식장 계약서");
  assert.equal(baseName("IMG_0012.JPEG"), "IMG_0012");
  assert.equal(chunkId("file_abc", 2), "wfile_file_abc_2");
});

test("fileFromDoc: 서류 문서만 읽고, 형식은 걸러서 돌려준다", () => {
  assert.equal(fileFromDoc("g1", LEGACY_GUEST), null, "하객 문서는 서류가 아니다");
  assert.equal(fileFromDoc("x", { kind: "file", name: "a", chunks: 0 }), null, "조각 수가 없으면 열 수 없다");
  const f = fileFromDoc("file_1", { kind: "file", name: "a.html", mime: "text/html", size: "10", chunks: 1, createdAt: "2030-01-01T00:00:00.000Z" });
  assert.deepEqual([f.mime, f.size, f.chunks, f.itemId, f.memo], ["application/octet-stream", 10, 1, null, ""]);
});

test("uploadWeddingFile: 조각은 settings에, 정보는 wedding_guests에 새 문서로만 쓴다", async () => {
  const src = bytesOf(FILE_CHUNK * 2 + 500);
  const seen = [];
  const file = await wdb.uploadWeddingFile(
    { bytes: src, name: "예식장 계약서", mime: "application/pdf", itemId: "wi1", memo: "원본은 서랍", owner: "a@example.com" },
    (done, total) => seen.push(`${done}/${total}`));

  assert.match(file.id, /^file_/);
  assert.deepEqual(seen, ["1/3", "2/3", "3/3"], "조각마다 진행을 알린다");
  // 쓰기: 조각 3개 생성 뒤 정보 문서 생성 — 덮어쓰기·수정·삭제는 없다
  assert.deepEqual(writes(), [
    `create:settings/wfile_${file.id}_0`, `create:settings/wfile_${file.id}_1`, `create:settings/wfile_${file.id}_2`,
    `create:wedding_guests/${file.id}`,
  ]);
  const meta = store("wedding_guests").get(file.id);
  assert.deepEqual(
    { kind: meta.kind, name: meta.name, mime: meta.mime, size: meta.size, chunks: meta.chunks, itemId: meta.itemId, memo: meta.memo, owner: meta.owner },
    { kind: "file", name: "예식장 계약서", mime: "application/pdf", size: src.length, chunks: 3, itemId: "wi1", memo: "원본은 서랍", owner: "a@example.com" });
  assert.match(meta.createdAt, /^\d{4}-\d\d-\d\dT/);
  // 기존 문서는 그대로
  assert.deepEqual(store("wedding_guests").get("g1"), LEGACY_GUEST);
  assert.deepEqual(store("settings").get("budget"), SETTINGS.budget);
  assert.deepEqual(store("settings").get("wedding"), SETTINGS.wedding);

  // 다시 읽으면 원본과 같다
  assert.deepEqual(await wdb.readWeddingFileBytes(file), src);
});

test("uploadWeddingFile: 선택 항목(itemId·memo)이 비면 필드를 만들지 않는다", async () => {
  const file = await wdb.uploadWeddingFile({ bytes: bytesOf(100), name: "사진", mime: "image/jpeg", owner: "a@example.com" });
  const meta = store("wedding_guests").get(file.id);
  assert.equal("itemId" in meta, false);
  assert.equal("memo" in meta, false);
});

test("uploadWeddingFile: 도중에 실패하면 올린 조각을 치우고 목록에 나타나지 않는다", async () => {
  const src = bytesOf(FILE_CHUNK * 2 + 10);
  let n = 0;
  await assert.rejects(wdb.uploadWeddingFile(
    { bytes: src, name: "실패할 파일", mime: "application/pdf", owner: "a@example.com" },
    () => { if (++n === 2) globalThis.__failWrites = true; })); // 조각 둘을 쓴 뒤 연결이 끊김
  globalThis.__failWrites = false;
  await new Promise(r => setTimeout(r, 20)); // 뒷정리는 실패를 알린 뒤에 돈다
  await wdb.fetchWeddingFiles();
  assert.deepEqual(state.wedding.files, [], "정보 문서가 없으니 목록에 없다");
  assert.deepEqual([...store("wedding_guests").keys()], ["g1"]);
  assert.deepEqual([...store("settings").keys()].sort(), ["budget", "wedding"], "먼저 쓴 조각도 치워졌다");
});

test("uploadWeddingFile: 형식이 다르거나 너무 큰 파일은 아무것도 쓰지 않고 거절한다", async () => {
  await assert.rejects(wdb.uploadWeddingFile({ bytes: bytesOf(10), name: "a.html", mime: "text/html", owner: "a@example.com" }), /사진.*PDF/);
  await assert.rejects(wdb.uploadWeddingFile({ bytes: new Uint8Array(FILE_MAX + 1), name: "큰 파일", mime: "application/pdf", owner: "a@example.com" }), /너무 커요/);
  assert.deepEqual(writes(), []);
});

test("fetchWeddingFiles: 서류만 최근 것부터, 조각은 읽지 않는다", async () => {
  const a = await wdb.uploadWeddingFile({ bytes: bytesOf(10), name: "먼저", mime: "image/png", owner: "a@example.com" });
  await new Promise(r => setTimeout(r, 5));
  const b = await wdb.uploadWeddingFile({ bytes: bytesOf(FILE_CHUNK + 1), name: "나중", mime: "application/pdf", owner: "b@example.com" });
  globalThis.__readCount = 0;
  await wdb.fetchWeddingFiles();
  assert.deepEqual(state.wedding.files.map(f => f.id), [b.id, a.id]);
  assert.ok(globalThis.__readCount <= 3, `정보 문서만 읽는다 (읽은 문서 ${globalThis.__readCount})`);
});

test("readWeddingFileBytes: 조각이 빠져 있으면 깨진 파일을 돌려주지 않고 실패한다", async () => {
  const file = await wdb.uploadWeddingFile({ bytes: bytesOf(FILE_CHUNK + 50), name: "두 조각", mime: "application/pdf", owner: "a@example.com" });
  globalThis.__remote("settings", chunkId(file.id, 1), null);
  await assert.rejects(wdb.readWeddingFileBytes(file), /찾지 못했/);
});

test("updateWeddingFile: 바뀐 정보만 고치고 조각은 건드리지 않는다", async () => {
  const file = await wdb.uploadWeddingFile({ bytes: bytesOf(10), name: "원래 이름", mime: "image/jpeg", memo: "메모", owner: "a@example.com" });
  globalThis.__writes.length = 0;
  await wdb.updateWeddingFile(file.id, { name: "새 이름", itemId: "wi2" });
  assert.deepEqual(writes(), [`update:wedding_guests/${file.id}`]);
  const meta = store("wedding_guests").get(file.id);
  assert.deepEqual([meta.name, meta.itemId, meta.memo, meta.owner, meta.chunks], ["새 이름", "wi2", "메모", "a@example.com", 1]);
});

test("deleteWeddingFile: 그 파일의 정보와 조각만 지운다", async () => {
  const keep = await wdb.uploadWeddingFile({ bytes: bytesOf(20), name: "남길 것", mime: "image/jpeg", owner: "a@example.com" });
  const gone = await wdb.uploadWeddingFile({ bytes: bytesOf(FILE_CHUNK + 5), name: "지울 것", mime: "application/pdf", owner: "a@example.com" });
  globalThis.__writes.length = 0;
  await wdb.deleteWeddingFile(gone);
  assert.deepEqual(writes().sort(), [
    `delete:settings/wfile_${gone.id}_0`, `delete:settings/wfile_${gone.id}_1`, `delete:wedding_guests/${gone.id}`,
  ].sort());
  assert.deepEqual([...store("wedding_guests").keys()].sort(), ["g1", keep.id].sort());
  assert.deepEqual([...store("settings").keys()].sort(), ["budget", "wedding", chunkId(keep.id, 0)].sort());
  assert.deepEqual(await wdb.readWeddingFileBytes(keep), bytesOf(20));
});
