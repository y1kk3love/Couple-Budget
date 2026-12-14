// Firestore의 Bytes(바이너리 필드) 흉내 — 앱이 쓰는 메서드만. sdk-firestore.js와 seed.js가 같이 쓴다.
export class Bytes {
  constructor(u8) { this._u8 = u8; }
  static fromUint8Array(u8) { return new Bytes(Uint8Array.from(u8)); }
  static fromBase64String(b64) { return new Bytes(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); }
  toUint8Array() { return Uint8Array.from(this._u8); }
  toBase64() { let s = ""; for (const b of this._u8) s += String.fromCharCode(b); return btoa(s); }
  isEqual(other) { return other instanceof Bytes && other._u8.length === this._u8.length && other._u8.every((b, i) => b === this._u8[i]); }
  toJSON() { return { $bytes: this._u8.length }; } // 리스너의 변경 비교·기록에 내용 전체가 찍히지 않게
}
