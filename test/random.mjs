// Reproducible random values, and a comparison that is stricter than deepEqual: it also checks which
// references are shared, holes, -0, NaN, the order of keys and entries, bytes behind views, and errors.
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const NAMES = ["id", "name", "x", "author", "permlink", "created", "__proto__", "constructor", "é", "0", "17", "", "a key with spaces", "𝒳", "json_metadata", "toString", "length", "a name that is longer than thirty-two characters"];
const LETTERS = ["a", "b", "Z", "0", " ", "\n", "é", "ł", "…", "日", "😀", "\ud800", "\udc00", "\0", "\ufeff", "\x7f", "\x80", "\xff"];
const NUMBERS = [0, -0, 1, 127, 128, 255, -1, -128, -129, 32767, 32768, -32768, -32769, 65535, 2147483647, 2147483648, -2147483648, -2147483649, 4294967295, 4294967296, 0x7fffffffffff, 0x800000000000, -0x800000000000, -0x800000000001, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 1e21, 0.5, 0.1, -1.5, 1e-310, 3.4028234663852886e38, 1e308, NaN, Infinity, -Infinity];
const BIGINTS = [0n, 1n, -1n, 2n ** 63n - 1n, 2n ** 63n, -(2n ** 63n), -(2n ** 63n) - 1n, 2n ** 64n, 123456789012345678901234567890n, -(3n ** 200n)];
const VIEWS = [Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array];
const ERRORS = [Error, TypeError, RangeError, SyntaxError, URIError, EvalError, ReferenceError];

// cycles: may the result contain shared references and cycles?
export function randomValue(seed, { cycles = true, depth = 4 } = {}) {
  const r = rng(seed), int = (n) => Math.floor(r() * n), pick = (a) => a[int(a.length)], seen = [];
  const keep = (v) => { seen.push(v); return v; };
  const letters = (n) => { let s = ""; while (n-- > 0) s += pick(LETTERS); return s; };
  const num = () => { const k = int(NUMBERS.length + 4); return k < NUMBERS.length ? NUMBERS[k] : k % 2 ? int(1e6) : r() * 1e6; };
  const str = () => {
    switch (int(8)) {
      case 0: return pick(["", "a", "abc"]);
      case 1: return pick(NAMES);
      case 2: return "x".repeat(int(40));
      case 3: return "abcdefghij".repeat(int(30)) + "q".repeat(int(5));
      case 4: return letters(int(20));
      case 5: { let s = ""; for (const n = 100 + int(1400); s.length < n;) s += pick(LETTERS) + "lorem"; return s; }
      case 6: { let s = "data:" + pick(["image/png", "text/plain;charset=utf-8", "é/x", ""]) + ";base64,"; for (let i = int(80); i > 0; i--) s += pick(["A", "b", "9", "+", "/"]); return s + pick(["", "=", "==", "…", "ł", "é", " ", "\n"]); }
      default: return "user_" + int(50);
    }
  };
  const value = (d) => {
    if (cycles && seen.length > 0 && r() < 0.08) return pick(seen);
    switch (d <= 0 ? int(7) : int(19)) {
      case 0: case 1: return str();
      case 2: return num();
      case 3: return r() < 0.5;
      case 4: return null;
      case 5: return undefined;
      case 6: return pick(BIGINTS);
      case 7: case 8: { const o = keep({}); for (let i = int(8); i > 0; i--) Object.defineProperty(o, pick(NAMES), { value: value(d - 1), writable: true, enumerable: true, configurable: true }); return o; }
      case 9: { const a = keep([]); for (let i = int(20); i > 0; i--) a.push(value(d - 1)); return a; }
      case 10: { const a = keep([]); for (let i = int(40); i > 0; i--) a.push(num()); return a; }
      case 11: { const a = keep(new Array(int(12))); for (let i = int(5); i > 0 && a.length > 0; i--) a[int(a.length)] = value(d - 1); return a; }
      case 12: { const m = keep(new Map()); for (let i = int(5); i > 0; i--) m.set(value(d - 1), value(d - 1)); return m; }
      case 13: { const s = keep(new Set()); for (let i = int(5); i > 0; i--) s.add(value(d - 1)); return s; }
      case 14: return keep(new Date(r() < 0.1 ? NaN : int(2e12)));
      case 15: return keep(pick([/a/g, /\/x[\]]+/iu, /é/y].map((x) => new RegExp(x.source, x.flags))));
      case 16: { const T = pick(VIEWS), a = keep(new T(int(20))); for (let i = 0; i < a.length; i++) a[i] = T === BigInt64Array || T === BigUint64Array ? BigInt(int(1e9)) : int(1e5) / 3; return a; }
      case 17: {
        const ab = keep(new ArrayBuffer(8 * int(6)));
        new Uint8Array(ab).fill(int(256));
        if (r() < 0.4) return ab;
        const out = [ab, new Uint8Array(ab), new DataView(ab)];
        if (ab.byteLength >= 16) out.push(new Int32Array(ab, 4, 2), new Uint8Array(ab, 3, 5));
        return out;
      }
      default: {
        const E = pick(ERRORS), e = new E(str());
        if (r() < 0.5) Object.defineProperty(e, "cause", { value: value(d - 1), writable: true, enumerable: false, configurable: true });
        if (r() < 0.3) e.code = value(d - 1);
        if (r() < 0.2 && typeof AggregateError === "function") return new AggregateError([e, value(d - 1)], "aggregate");
        return keep(e);
      }
    }
  };
  return value(depth);
}

const tag = (v) => Object.prototype.toString.call(v);
const bytesOf = (v) => ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v);

// null if equal, else where and how they differ. topology: compare which references are shared, too.
export function difference(a, b, topology = true) {
  const seenA = new Map(), seenB = new Map(), stack = [[a, b, "value"]];
  while (stack.length > 0) {
    const [x, y, at] = stack.pop();
    if (typeof x !== "object" || x === null) { if (!Object.is(x, y)) return `${at}: ${String(x).slice(0, 60)} became ${String(y).slice(0, 60)}`; continue; }
    if (typeof y !== "object" || y === null) return `${at}: an object became ${String(y)}`;
    if (topology) {
      const ia = seenA.get(x), ib = seenB.get(y);
      if (ia !== ib) return `${at}: refers to ${ib} instead of ${ia}`;
      if (ia !== undefined) continue;
      seenA.set(x, at); seenB.set(y, at);
    }
    const kind = tag(x);
    if (kind !== tag(y)) return `${at}: ${kind} became ${tag(y)}`;
    if (kind === "[object Date]") { if (!Object.is(x.getTime(), y.getTime())) return `${at}: ${x.getTime()} became ${y.getTime()}`; continue; }
    if (kind === "[object RegExp]") { if (String(x) !== String(y)) return `${at}: ${x} became ${y}`; continue; }
    if (kind === "[object Map]" || kind === "[object Set]") {
      const ex = [...x], ey = [...y];
      if (ex.length !== ey.length) return `${at}: ${ex.length} entries became ${ey.length}`;
      ex.forEach((e, i) => { if (kind === "[object Set]") stack.push([e, ey[i], `${at}{${i}}`]); else stack.push([e[0], ey[i][0], `${at}{key ${i}}`], [e[1], ey[i][1], `${at}{value ${i}}`]); });
      continue;
    }
    if (ArrayBuffer.isView(x) || kind === "[object ArrayBuffer]" || kind === "[object SharedArrayBuffer]") {
      const u = bytesOf(x), v = bytesOf(y);
      if (u.length !== v.length) return `${at}: ${u.length} bytes became ${v.length}`;
      for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return `${at}: byte ${i} differs`;
      continue;
    }
    if (kind === "[object Error]") {
      for (const k of ["name", "message", "stack"]) if (x[k] !== y[k]) return `${at}.${k}: ${x[k]} became ${y[k]}`;
      if (("cause" in x) !== ("cause" in y)) return `${at}: cause appeared or vanished`;
      if ("cause" in x) stack.push([x.cause, y.cause, `${at}.cause`]);
      if (x.errors) stack.push([[...x.errors], [...y.errors], `${at}.errors`]);
    }
    if (Array.isArray(x) && x.length !== y.length) return `${at}: length ${x.length} became ${y.length}`;
    const kx = Object.keys(x), ky = Object.keys(y);
    if (kx.length !== ky.length || kx.some((k, i) => k !== ky[i])) return `${at}: keys [${kx}] became [${ky}]`;
    for (const k of kx) stack.push([x[k], y[k], `${at}.${k}`]);
  }
  return null;
}
