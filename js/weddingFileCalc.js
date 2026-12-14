// ================================================================
// js/weddingFileCalc.js — 결혼 서류(계약서 사진·PDF)의 순수 함수 (Node 테스트 대상)
// 파일은 Firestore 문서에 조각으로 나눠 담는다(문서 하나는 1MiB까지). 여기에는 나누기·합치기·검사만 있고
// 읽고 쓰는 일은 weddingDb.js가 한다.
// ================================================================

export const FILE_CHUNK = 800 * 1024;        // 조각 하나 — 문서 한도(1MiB)에 필드 이름 등 여유를 둔 크기
export const FILE_MAX   = 15 * 1024 * 1024;  // 파일 하나의 최대 크기
export const FILE_QUOTA = 1024 * 1024 * 1024; // Firestore 무료 저장 한도(전체 1GiB) — 화면의 사용량 안내용

// 올리고 열 수 있는 형식. 여기에 없는 형식은 올리지 않고, 저장된 문서의 형식이 여기에 없으면 열 때
// 내려받기만 되는 일반 파일로 취급한다 — 저장된 값이 text/html·SVG로 바뀌어 있어도 앱 주소에서 실행되지 않게.
const MIMES = {
  "image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/gif": "image",
  "application/pdf": "pdf",
};
const EXT_MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", pdf: "application/pdf" };

/** 믿을 수 있는 형식만 돌려준다 — 형식이 비었으면 확장자로 짐작, 그 밖은 일반 파일 */
export function safeMime(mime, name = "") {
  const m = String(mime ?? "").toLowerCase().split(";")[0].trim();
  if (MIMES[m]) return m;
  if (!m || m === "application/octet-stream") {
    const ext = String(name).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
    if (ext && EXT_MIME[ext]) return EXT_MIME[ext];
  }
  return "application/octet-stream";
}

/** "image" | "pdf" | "other" */
export const fileKind = (mime, name = "") => MIMES[safeMime(mime, name)] ?? "other";

/** 올릴 수 있는 파일인지 — 안 되면 사용자에게 보여 줄 이유, 되면 null */
export function checkFile({ size, type, name }) {
  if (fileKind(type, name) === "other") return "사진(JPG·PNG)이나 PDF만 올릴 수 있어요";
  if (!(size > 0)) return "빈 파일이에요";
  if (size > FILE_MAX) return `파일이 너무 커요 (${fmtSize(size)}) — ${fmtSize(FILE_MAX)}까지 올릴 수 있어요`;
  return null;
}

/** Uint8Array를 조각들로 (복사하지 않고 같은 메모리를 가리킨다) */
export function splitBytes(bytes, size = FILE_CHUNK) {
  const parts = [];
  for (let at = 0; at < bytes.length; at += size) parts.push(bytes.subarray(at, Math.min(bytes.length, at + size)));
  return parts;
}

/** 조각들을 순서대로 이어 붙인다 */
export function joinBytes(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** 조각 문서 ID — 파일 ID와 순번으로 정해진다 (목록을 조회하지 않고 바로 읽고 지울 수 있다) */
export const chunkId = (fileId, i) => `wfile_${fileId}_${i}`;

/** 1.2MB, 340KB 같은 읽기 쉬운 크기 */
export function fmtSize(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(v >= 10 * 1024 * 1024 ? 0 : 1)}MB`;
  if (v >= 1024) return `${Math.round(v / 1024)}KB`;
  return `${v}B`;
}

/** 확장자를 뺀 파일 이름 — 올릴 때 이름 칸의 기본값 */
export const baseName = name => String(name ?? "").replace(/\.[a-z0-9]{1,5}$/i, "").trim();

/** 저장된 문서 → 화면에서 쓰는 모양. 서류 문서가 아니면 null (같은 컬렉션의 다른 문서는 건드리지 않는다) */
export function fileFromDoc(id, data) {
  if (!data || data.kind !== "file") return null;
  const chunks = Number(data.chunks);
  if (!Number.isInteger(chunks) || chunks < 1) return null;
  return {
    id,
    name: String(data.name ?? "") || "이름 없는 서류",
    mime: safeMime(data.mime, data.name),
    size: Number(data.size) || 0,
    chunks,
    itemId: data.itemId ?? null,
    memo: String(data.memo ?? ""),
    owner: data.owner ?? null,
    createdAt: String(data.createdAt ?? ""),
  };
}

/** 최근에 올린 것이 위로 */
export const sortFiles = files => files.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));
