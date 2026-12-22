// ================================================================
// js/reads.js — 서버에서 확인된 결과만 돌려주는 조회
//
// Firestore는 연결이 없으면 getDocs를 실패로 끝내지 않고, 기기에 있던 만큼만(대개 0건) 돌려준다
// (metadata.fromCache). 그대로 쓰면 "내역이 하나도 없다"로 보이고, 빈 백업 파일이 만들어지고,
// CSV·체크리스트 가져오기가 "겹치는 것 없음"으로 판단해 연결이 돌아온 뒤 기존 데이터를 덮어쓴다.
// 그래서 서버에서 확인되지 않은 결과는 오류로 돌린다.
// ================================================================

import { getDocs, getDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// 실시간 리스너가 서버본을 한 번이라도 받은 컬렉션 — 리스너가 도는 동안에는 기기의 사본이 전체라서,
// 잠깐 끊겨도 화면에 보여 주는 용도로는 믿을 수 있다 (sync.js가 표시한다)
const synced = new Set();
export const markSynced  = name => synced.add(name);
export const clearSynced = name => (name ? synced.delete(name) : synced.clear());

function offlineError() {
  const err = new Error("서버에 연결되지 않아 읽지 못했습니다");
  err.code = "unavailable";
  return err;
}

/** 컬렉션·쿼리 조회. listening: 실시간 리스너가 도는 컬렉션 이름 — 화면에 보여 주기만 하는 조회에 넘긴다 */
export async function readDocs(q, listening = null) {
  const snap = await getDocs(q);
  if (snap.metadata.fromCache && !(listening && synced.has(listening))) throw offlineError();
  return snap;
}

/** 문서 하나의 서버 최신본 — 쓰기 직전 확인·백업처럼 기기의 사본으로 판단하면 안 되는 곳에 쓴다 */
export async function readDoc(ref) {
  const snap = await getDoc(ref);
  if (snap.metadata.fromCache) throw offlineError();
  return snap;
}
