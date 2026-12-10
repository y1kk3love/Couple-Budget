// ================================================================
// js/weddingImport.js — 다른 곳에서 정리한 결혼 준비 자료 가져오기 (순수 함수, Node 테스트 대상)
// 약혼자가 혼자 쓰던 "결혼준비 관리" 페이지의 자료(JSON)를 결혼 탭의 문서로 바꾸고,
// 지금 있는 데이터와 대조해 무엇을 새로 만들지 정한다. 화면은 js/modals/weddingImportModal.js.
//
// 지키는 것 (CLAUDE.md "이미 있는 데이터 보호"):
//  - 새 문서만 만든다. 기존 문서는 고치지도 덮어쓰지도 않는다 (settings/wedding에 비어 있는 시간·장소를 채우는 것만 예외, 이것도 고른 경우에만).
//  - 문서 ID가 정해져 있다(art_…). 같은 자료를 다시 가져와도 같은 문서라서 두 번 생기지 않는다.
//  - 기존 데이터와 겹쳐 보이는 것은 기본으로 꺼 둔다. 켜는 것은 사람이 정한다.
// ================================================================

import { getWeddingCategory } from "./constants.js";
import { autoItemStatus, itemSpent } from "./weddingCalc.js";

export const IMPORT_PREFIX = "art_";
const won = n => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;

// ── 자료 읽기 ─────────────────────────────────────────────────

// JSON 그대로, 또는 그 페이지를 저장한 HTML(<script id="state">)을 받는다
export function parseImportSource(text) {
  let raw = String(text ?? "").trim().replace(/^﻿/, "");
  if (raw.startsWith("<")) {
    const m = /<script[^>]*id=["']state["'][^>]*>([\s\S]*?)<\/script>/i.exec(raw);
    if (!m) return { ok: false, error: "이 파일에서 결혼 준비 자료를 찾지 못했어요." };
    raw = m[1];
  }
  let src;
  try { src = JSON.parse(raw); } catch { return { ok: false, error: "파일을 읽지 못했어요. JSON 형식인지 확인해 주세요." }; }
  if (!src || typeof src !== "object" || !Array.isArray(src.items)) {
    return { ok: false, error: "결혼 준비 자료 형식이 아니에요 (items 목록이 없음)." };
  }
  const arr = v => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
  return {
    ok: true,
    src: {
      items: arr(src.items), pays: arr(src.pays), evs: arr(src.evs),
      cg: arr(src.cg), cands: arr(src.cands),
      w: src.w && typeof src.w === "object" ? src.w : {},
      vm: src.vm && typeof src.vm === "object" ? src.vm : {},
    },
  };
}

// ── 변환 ──────────────────────────────────────────────────────

const str = v => (typeof v === "string" || typeof v === "number" ? String(v).trim() : ""); // 글자·숫자만 — true/false나 객체가 글로 섞이지 않게
const num = v => Math.max(0, Math.round(Number(v) || 0));
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
// "업체 미정 · 미용실"처럼 아직 정하지 않은 업체는 빈 값으로
const realVendor = s => (/^업체 미정/.test(str(s)) ? "" : str(s));

// 그쪽의 자유 입력 구분 → 결혼 탭 분류. 딱 맞는 분류가 없으면 기타.
const CATEGORY_MAP = {
  "예식장": "venue", "본식": "venue", "스드메": "sdm", "웨딩밴드": "jewelry", "예물": "jewelry", "예단": "jewelry",
  "예복": "attire", "한복": "attire", "혼주·가족": "family", "신혼여행": "honeymoon",
  "사회자": "mc", "세팅비용": "beauty", "답례": "gift", "셀프 스냅사진": "snap",
  "혼수": "appliance", "가전": "appliance", "신혼집": "house", "꽃": "flower", "부케": "flower",
};
// 분류 이름만으로 뜻이 통하는 구분 — 여기 없는 구분은 항목 이름 앞에 붙여 둔다 ("준비물" → "셀프 스냅사진 준비물")
const SELF_EXPLAINED = new Set(["예식장", "스드메", "웨딩밴드", "예복", "혼주·가족", "신혼여행", "사회자", "세팅비용", "답례", "본식준비"]);

export function mapCategory(group, name = "") {
  const g = str(group);
  if (CATEGORY_MAP[g]) return CATEGORY_MAP[g];
  const text = `${g} ${str(name)}`;
  if (/청첩|식전/.test(text)) return "invite";
  if (/스냅|영상|dvd|촬영/i.test(text)) return "snap";
  if (/사회|축가|주례/.test(text)) return "mc";
  if (/네일|미용|헤어|피부|메이크업|염색|보톡스|경락/.test(text)) return "beauty";
  if (/한복|예복/.test(text)) return "attire";
  if (/답례/.test(text)) return "gift";
  return "etc_w";
}

function hash(s) {
  let h = 5381;
  for (const ch of String(s)) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
  return h.toString(36);
}

// 그쪽 페이지가 화면에 보여 주던 상태 (직접 고른 값이 없으면 결제 내역으로 정함)
function sourceStatus(it, paid) {
  if (str(it.s)) return str(it.s);
  const t = num(it.t);
  if (t > 0 && paid >= t) return "결제완료";
  if (paid > 0) return "계약완료";
  return str(it.v) ? "계약예정" : "미정";
}

// 자료 → 가져올 문서 목록. 아직 기존 데이터와 대조하지 않은 상태.
// 반환 항목: { key, kind, col, id, data, title, detail, linkItem? }
export function buildImportEntries(src) {
  const entries = [];
  const catName = id => getWeddingCategory(id).name;

  // 예산 항목 (+ 그 항목의 결제)
  src.items.forEach((it, i) => {
    const group    = str(it.c);
    const baseName = str(it.n) || "이름 없음";
    const name     = group && !SELF_EXPLAINED.has(group) && !baseName.includes(group) ? `${group} ${baseName}` : baseName;
    const payments = src.pays.filter(q => q.i === it.id).map(q => {
      const amount = num(q.a);
      const settledAmount = Math.min(amount, num(2 * (Number(q.sm) || 0))); // 그쪽은 "내가 보낸 절반"을 적는다 → 결제 금액 기준으로
      return { label: str(q.l) || "결제", amount, date: isDate(str(q.d)) ? str(q.d) : "", settledAmount, settled: amount > 0 && settledAmount >= amount };
    });
    const p = realVendor(it.p), v = realVendor(it.v);
    const data = {
      name, category: mapCategory(group, baseName), planned: num(it.t), payer: "both",
      payments, memo: str(it.m), order: i, vendorId: null,
    };
    const vendor = p && v && p !== v ? `${p} · ${v}` : (p || v);
    if (vendor) data.vendor = vendor;
    const status = sourceStatus(it, itemSpent(data));
    if (status !== autoItemStatus(data)) data.status = status; // 자동으로 정해지는 값과 다를 때만 저장
    if (it.sp) data.excludeSettle = true;
    const paid = itemSpent(data);
    entries.push({
      key: `item:${it.id}`, kind: "item", col: "wedding_items", id: `${IMPORT_PREFIX}i${it.id}`, data,
      srcId: it.id,
      title: name,
      detail: [catName(data.category), `계획 ${won(data.planned)}`, payments.length ? `결제 ${payments.length}건 ${won(paid)}` : ""].filter(Boolean).join(" · "),
    });
  });

  // 일정 — 날짜가 있으면 일정, 없으면 할 일(시기 미정)
  src.evs.forEach((e, i) => {
    const title = str(e.x) || "제목 없음";
    const memo  = [str(e.c), realVendor(e.v)].filter(Boolean).join(" · ");
    if (isDate(str(e.d))) {
      const time = /^\d{2}:\d{2}$/.test(str(e.t)) ? str(e.t) : null;
      entries.push({
        key: `event:${e.id}`, kind: "event", col: "wedding_events", id: `${IMPORT_PREFIX}e${e.id}`,
        data: { title, date: str(e.d), time, memo },
        linkItem: e.i || null,
        title, detail: [str(e.d) + (time ? ` ${time}` : ""), memo].filter(Boolean).join(" · "),
      });
    } else {
      entries.push({
        key: `task:${e.id}`, kind: "task", col: "wedding_tasks", id: `${IMPORT_PREFIX}t${e.id}`,
        data: { title, period: "anytime", done: !!e.dn, memo, order: i },
        title, detail: memo,
      });
    }
  });

  // 확정 업체 — 항목의 "정산 업체"로 적힌 곳 (메모가 있으면 함께)
  const seen = new Set();
  for (const it of src.items) {
    const name = realVendor(it.p);
    if (name.length < 2 || name === "자체제작" || seen.has(name)) continue;
    seen.add(name);
    const category = mapCategory(it.c, it.n);
    const memo = str(src.vm[name]);
    entries.push({
      key: `vendor:p:${name}`, kind: "vendor", col: "wedding_vendors", id: `${IMPORT_PREFIX}v${hash(name)}`,
      data: { category, name, price: 0, contact: "", memo, status: "chosen" },
      title: name, detail: [catName(category), "확정", memo].filter(Boolean).join(" · "),
    });
  }

  // 후보 — 비교 묶음(사회자, 미용실 …)별
  const groups = new Map(src.cg.map(g => [g.id, g]));
  for (const c of src.cands) {
    const g = groups.get(c.g);
    const groupName = str(g?.n);
    // 묶음에 연결된 예산 항목이 있으면 그 분류를 따른다
    const linked = src.items.find(it => (g?.k ?? []).includes(it.n));
    const category = linked ? mapCategory(linked.c, linked.n) : mapCategory("", groupName);
    const memo = [str(c.m), str(c.o) ? `의견: ${str(c.o)}` : ""].filter(Boolean).join(" · ");
    const data = { category, name: str(c.n) || "이름 없음", price: num(c.a), contact: "", memo, status: c.pk ? "chosen" : "candidate" };
    if (groupName) data.group = groupName;
    if (/^https?:\/\//.test(str(c.u))) data.url = str(c.u);
    entries.push({
      key: `vendor:c:${c.id}`, kind: "vendor", col: "wedding_vendors", id: `${IMPORT_PREFIX}c${c.id}`, data,
      title: data.name, detail: [groupName || catName(category), data.price ? won(data.price) : "", memo].filter(Boolean).join(" · "),
    });
  }

  // 결혼식 날짜·시간·장소
  if (isDate(str(src.w.d))) {
    const data = { date: str(src.w.d) };
    if (/^\d{2}:\d{2}$/.test(str(src.w.t))) data.time = str(src.w.t);
    if (str(src.w.p)) data.place = str(src.w.p);
    entries.push({
      key: "config", kind: "config", col: "settings", id: "wedding", data, merge: true,
      title: "결혼식 날짜·시간·장소", detail: [data.date, data.time, data.place].filter(Boolean).join(" · "),
    });
  }
  return entries;
}

// ── 기존 데이터와 대조 ────────────────────────────────────────

// 비교용 이름 — 공백·기호를 빼고 소문자로
export const norm = s => String(s ?? "").toLowerCase().replace(/[\s·・,./()[\]\-_~:'"‘’“”+&]/g, "");

function dice(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const grams = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
  const A = grams(a), B = grams(b);
  let hit = 0;
  for (const [g, n] of A) hit += Math.min(n, B.get(g) ?? 0);
  return (2 * hit) / (a.length - 1 + b.length - 1);
}

// 같은 것을 가리키는 이름인가 — 같거나, 한쪽이 다른 쪽을 품거나, 글자 쌍이 절반 넘게 겹치면
export function similarName(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 2 && long.includes(short)) return true;
  return dice(x, y) >= 0.5;
}

const isImported = d => String(d.id ?? "").startsWith(IMPORT_PREFIX);

// 이름을 낱말로 — "부모님 한복 예복 메이크업" → 부모님, 한복, 예복, 메이크업 (두 글자 이상)
const words = s => String(s ?? "").toLowerCase().split(/[\s·・,./()[\]\-_~:+&]+/).filter(w => w.length >= 2);
// 여러 가지를 한 줄에 뭉쳐 적은 기존 항목("피부 케어 및 미용")과 낱말이 겹치는가
function sharedWord(a, b) {
  const B = words(b);
  return words(a).find(w => B.some(x => x.includes(w) || w.includes(x))) ?? null;
}

function matchItem(data, items) {
  // ① 같은 결제가 이미 있다 (금액이 같고, 둘 다 날짜가 있으면 날짜도 같음) — 이름이 달라도 같은 항목일 가능성이 가장 높다
  for (const ex of items) {
    for (const p of data.payments) {
      if (p.amount < 10000) continue;
      const hit = (ex.payments ?? []).find(q => (Number(q.amount) || 0) === p.amount && (!p.date || !q.date || p.date === q.date));
      if (hit) return { state: "dup", ex, why: `같은 결제가 있음 (${hit.label ?? "결제"} ${won(hit.amount)})` };
    }
  }
  // ② 이름이 같거나 비슷하다
  const byName = items.find(ex => similarName(ex.name, data.name));
  if (byName) return { state: "dup", ex: byName, why: "이름이 같거나 비슷함" };
  // ③ 같은 분류에 같은 계획 금액
  const byAmount = items.find(ex => ex.category === data.category && data.planned > 0 && (Number(ex.planned) || 0) === data.planned);
  if (byAmount) return { state: "dup", ex: byAmount, why: "같은 분류·같은 계획 금액" };
  // ④ 같은 분류에 기존 항목이 있다 — 기존 항목의 금액에 이미 들어 있을 수 있다
  const sameCat = items.filter(ex => ex.category === data.category);
  if (sameCat.length) return { state: "overlap", ex: sameCat[0], why: `같은 분류에 기존 항목 ${sameCat.length}개`, others: sameCat };
  // ⑤ 분류는 달라도 이름의 낱말이 겹친다 — 뭉쳐 적은 기존 항목("부모님 한복 예복 메이크업")에 들어 있을 수 있다
  const byWord = items.filter(ex => sharedWord(ex.name, data.name));
  if (byWord.length) return { state: "overlap", ex: byWord[0], why: `이름이 겹치는 기존 항목 ${byWord.length}개`, others: byWord };
  return null;
}

const describeItem = ex => `"${ex.name}" (계획 ${won(ex.planned)} · 결제 ${(ex.payments ?? []).length}건)`;

// entries: buildImportEntries 결과 / existing: { items, tasks, vendors, events, config } (문서마다 id 포함)
// 반환: 같은 순서의 행 — entry에 state·match·matchId·checked가 붙는다
//  state: "new"(새 항목) | "overlap"(겹칠 수 있음) | "dup"(중복 의심) | "imported"(이미 가져옴) | "conflict"(앱 값과 달라 가져오지 않음)
export function planImport(entries, existing) {
  const ex = {
    items: existing.items ?? [], tasks: existing.tasks ?? [],
    vendors: existing.vendors ?? [], events: existing.events ?? [], config: existing.config ?? null,
  };
  const ids = {
    wedding_items: new Set(ex.items.map(d => d.id)), wedding_tasks: new Set(ex.tasks.map(d => d.id)),
    wedding_vendors: new Set(ex.vendors.map(d => d.id)), wedding_events: new Set(ex.events.map(d => d.id)),
  };
  // 비슷한지 볼 때는 전에 가져온 문서(art_…)를 뺀다 — 같은 자료 안의 서로 다른 항목끼리 중복으로 묶이지 않게
  const own = { items: ex.items.filter(d => !isImported(d)), tasks: ex.tasks.filter(d => !isImported(d)),
                vendors: ex.vendors.filter(d => !isImported(d)), events: ex.events.filter(d => !isImported(d)) };
  const nextOrder = list => list.reduce((m, d) => Math.max(m, Number(d.order) || 0), -1) + 1;
  const itemBase = nextOrder(ex.items), taskBase = nextOrder(ex.tasks);
  // 자료의 결혼식 날짜가 앱과 다르면, 그 날짜에 맞춰 적힌 일정(결혼식·본식 스냅 등)도 그대로 넣지 않는다
  const srcDate = entries.find(e => e.kind === "config")?.data.date ?? null;
  const dateClash = srcDate && ex.config?.date && ex.config.date !== srcDate ? ex.config.date : null;
  const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

  const rows = entries.map(entry => {
    const row = { ...entry, data: structuredClone(entry.data), state: "new", match: null, matchId: null };
    if (row.kind === "item") row.data.order = itemBase + entry.data.order;
    if (row.kind === "task") row.data.order = taskBase + entry.data.order;

    if (row.kind === "config") {
      const cur = ex.config ?? {};
      if (cur.date && cur.date !== row.data.date) {
        row.state = "conflict";
        row.match = `앱에 저장된 날짜는 ${cur.date}예요. 앱의 값을 그대로 둡니다.`;
      } else {
        // 앱에 비어 있는 값만 채운다
        const fill = {};
        for (const k of ["date", "time", "place"]) if (row.data[k] && !cur[k]) fill[k] = row.data[k];
        if (!Object.keys(fill).length) { row.state = "imported"; row.match = "앱에 이미 같은 값이 있어요."; }
        row.data = fill;
      }
    } else if (ids[row.col].has(row.id)) {
      row.state = "imported";
    } else if (row.kind === "item") {
      const m = matchItem(row.data, own.items);
      if (m) {
        row.state = m.state; row.matchId = m.state === "dup" ? m.ex.id : null;
        row.match = m.state === "dup"
          ? `${m.why} — 기존 ${describeItem(m.ex)}`
          : `${m.why}: ${m.others.slice(0, 3).map(describeItem).join(", ")}${m.others.length > 3 ? " …" : ""}`;
      }
    } else if (row.kind === "event") {
      const sameDay = own.events.filter(e => e.date === row.data.date);
      const dup = sameDay.find(e => similarName(e.title, row.data.title) || (row.data.time && e.time === row.data.time));
      if (dup) { row.state = "dup"; row.matchId = dup.id; row.match = `같은 날 비슷한 일정 — 기존 "${dup.title}"${dup.time ? ` ${dup.time}` : ""}`; }
      else if (sameDay.length) { row.state = "overlap"; row.match = `같은 날 다른 일정이 있음: ${sameDay.map(e => `"${e.title}"`).join(", ")}`; }
      else if (dateClash && row.data.date === srcDate) {
        row.state = "overlap"; row.match = `자료의 결혼식 날짜(${srcDate})에 맞춘 일정이에요. 앱에 저장된 결혼식 날짜는 ${dateClash}예요.`;
      } else {
        // 날짜는 다르지만 2주 안에 이름이 겹치는 일정 — 같은 일정의 날짜가 서로 다르게 적혔을 수 있다
        const near = own.events.find(e => e.date && dayGap(e.date, row.data.date) <= 14 && sharedWord(e.title, row.data.title));
        if (near) { row.state = "overlap"; row.match = `가까운 날짜에 비슷한 일정이 있음: "${near.title}" ${near.date}${near.time ? ` ${near.time}` : ""}`; }
      }
    } else if (row.kind === "task") {
      const t = own.tasks.find(x => similarName(x.title, row.data.title));
      const e = t ? null : own.events.find(x => similarName(x.title, row.data.title));
      if (t) { row.state = "dup"; row.matchId = t.id; row.match = `비슷한 할 일 — 기존 "${t.title}"${t.done ? " (완료)" : ""}`; }
      else if (e) { row.state = "dup"; row.match = `비슷한 일정이 있음 — 기존 "${e.title}" ${e.date}`; }
    } else if (row.kind === "vendor") {
      const v = own.vendors.find(x => similarName(x.name, row.data.name));
      if (v) { row.state = "dup"; row.matchId = v.id; row.match = `비슷한 업체 — 기존 "${v.name}"${v.status === "chosen" ? " (확정)" : ""}`; }
    }
    return row;
  });

  // 같은 분류의 다른 항목이 기존 항목과 중복이면, 남은 "새 항목"도 그 기존 항목에 뭉쳐 있을 수 있다
  // (예: "피부·경락"이 기존 "피부 케어 및 미용"과 같은 결제 → 같은 분류의 염색·네일도 그 금액에 들어 있을 수 있음)
  const lumps = new Map(); // 분류 → 기존 항목
  for (const r of rows) {
    if (r.kind === "item" && r.state === "dup" && r.matchId && !lumps.has(r.data.category)) {
      lumps.set(r.data.category, own.items.find(x => x.id === r.matchId));
    }
  }
  for (const r of rows) {
    const lump = r.kind === "item" && r.state === "new" ? lumps.get(r.data.category) : null;
    if (lump) { r.state = "overlap"; r.match = `같은 분류의 다른 항목이 기존 ${describeItem(lump)}과 겹침 — 그 금액에 들어 있을 수 있음`; }
  }

  for (const r of rows) r.checked = r.state === "new";
  return rows;
}

export const canImport = row => row.state === "new" || row.state === "overlap" || row.state === "dup";

// 고른 행 → 실제로 쓸 문서. 일정의 연결 항목(itemId)은 이때 정한다:
// 그 항목을 이번에 가져오거나 전에 가져왔으면 그 문서, 중복이라 건너뛰면 겹친 기존 항목.
export function buildImportOps(rows, checkedKeys) {
  const checked = new Set(checkedKeys);
  const itemRows = new Map(rows.filter(r => r.kind === "item").map(r => [r.srcId, r]));
  const ops = [];
  for (const row of rows) {
    if (!canImport(row) || !checked.has(row.key)) continue;
    const data = structuredClone(row.data);
    if (row.kind === "event" && row.linkItem) {
      const it = itemRows.get(row.linkItem);
      const target = !it ? null
        : (canImport(it) && checked.has(it.key)) || it.state === "imported" ? it.id
        : it.matchId;
      if (target) data.itemId = target;
    }
    ops.push({ col: row.col, id: row.id, data, ...(row.merge ? { merge: true } : {}) });
  }
  return ops;
}

export function countStates(rows) {
  const n = { new: 0, overlap: 0, dup: 0, imported: 0, conflict: 0 };
  for (const r of rows) n[r.state]++;
  return n;
}
