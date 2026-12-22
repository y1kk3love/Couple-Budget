// 실제 firebase.js가 앱이 가져다 쓰는 이름을 모두 내보내는지 — 다른 테스트와 목업은 가짜 firebase.js를 쓰므로,
// 가짜에만 있는 이름을 가져와도 전부 통과하고 실제 사이트만 열리지 않는다 (2026-12-22에 실제로 있었던 일)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const names = list => list.split(",").map(s => s.trim().split(/\s+as\s+/)).filter(([n]) => n);

function exportsOf(src) {
  const out = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|function|class)\s+(\w+)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const n of names(m[1])) out.add(n.at(-1));
  return out;
}

test("앱이 firebase.js에서 가져오는 이름은 실제 파일과 목업에 모두 있다", () => {
  const real = exportsOf(read("firebase.js")), mock = exportsOf(read("tools/mock/firebase.js"));
  let checked = 0;
  for (const f of readdirSync(new URL("js/", root), { recursive: true }).filter(f => f.endsWith(".js"))) {
    const file = "js/" + f.replaceAll("\\", "/");
    for (const m of read(file).matchAll(/import\s*\{([^}]*)\}\s*from\s*"(?:\.\.\/)+firebase\.js"/g)) {
      for (const [name] of names(m[1])) {
        assert.ok(real.has(name), `${file}: 실제 firebase.js에 ${name} 내보내기가 없음`);
        assert.ok(mock.has(name), `${file}: 목업 firebase.js에 ${name} 내보내기가 없음`);
        checked++;
      }
    }
  }
  assert.ok(checked > 5, "가져오기를 찾지 못했다 — 정규식을 확인할 것");
});
