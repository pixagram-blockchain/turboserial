// The test cases. No Node or browser API beyond what TurboSerial itself needs, so that both
// `npm test` and test/index.html can run them: the two environments take different code paths.
import TurboSerial, { TurboSerial as Named, TurboSerialError, TYPES, ctorSymbol } from "../index.js";
import { randomValue, difference, rng } from "./random.mjs";
import { legacyValue, cyclicValue } from "./legacy-value.mjs";
import { LEGACY } from "./legacy-payloads.mjs";

export const cases = [];
const test = (name, run) => cases.push({ name, run });

// ── Helpers ───────────────────────────────────────────────────────────
function ok(condition, message) { if (!condition) throw new Error(message || "expected a true value"); }
function same(actual, expected, message) { if (!Object.is(actual, expected)) throw new Error(`${message || "values differ"}: got ${String(actual)}, expected ${String(expected)}`); }
function equal(actual, expected, message, topology = true) { const d = difference(expected, actual, topology); if (d) throw new Error(`${message || "values differ"}: ${d}`); }
function throwsCode(code, run, message) {
  let error;
  try { run(); } catch (e) { error = e; }
  if (!error) throw new Error(`${message || "call"}: expected ${code}, nothing was thrown`);
  if (!(error instanceof TurboSerialError) || error.code !== code) throw new Error(`${message || "call"}: expected ${code}, got ${error.code || ""} ${error.stack || error}`);
}
const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const contains = (bytes, text) => { let s = ""; for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096)); return s.includes(text); };
const now = () => performance.now();

const LACERTA = { compression: false, preservePropertyDescriptors: false, deduplication: false, simdOptimization: true, detectCircular: false, shareArrayBuffers: false, allowFunction: false, serializeFunctions: false };
const WEBAPP = { ...LACERTA, simdOptimization: false };
const MODES = [["default", {}, true], ["strings", { deduplication: "strings" }, false], ["LacertaDB", LACERTA, false], ["pixagram.com", WEBAPP, false], ["descriptors", { preservePropertyDescriptors: true }, true]];
const everyMode = (run) => { for (const [name, options, cycles] of MODES) run(new TurboSerial(options), name, cycles); };
const roundTrip = (value, options) => { const ts = new TurboSerial(options); return ts.deserialize(ts.serialize(value)); };
const survives = (value, what) => everyMode((ts, mode, cycles) => equal(ts.deserialize(ts.serialize(value)), value, `${what} (${mode})`, cycles));

// ── Values ────────────────────────────────────────────────────────────
test("exports", () => {
  same(Named, TurboSerial); same(ctorSymbol, Symbol.for("__TurboSerial_Ctor")); same(TYPES.NULL, 0);
  ok(new TurboSerialError("E_X", "m") instanceof Error); same(typeof new TurboSerial(null).serialize, "function");
});

test("primitives and numbers", () => {
  survives([null, undefined, true, false], "primitives");
  const edges = [0, -0, NaN, Infinity, -Infinity, 0.5, 0.1, 1e21, 5e-324, Number.MAX_VALUE, Math.PI, Math.fround(0.1)];
  for (let bits = 6; bits <= 53; bits++) for (const d of [-1, 0, 1]) edges.push(2 ** bits + d, -(2 ** bits) + d);
  for (const n of edges) same(roundTrip(n), n, "number");
  survives(edges, "a mixed number array");
});

test("numeric arrays: every packed type, and the values that rule one out", () => {
  const base = [1, 2, 3, 4, 5, 6, 7];
  for (const last of [8, -128, 127, 128, -129, 32767, 32768, -32769, 2147483647, 2147483648, 0.5, 0.1, -0, NaN, Infinity, "8", null, undefined, 8n]) {
    survives([...base, last], `last element ${String(last)}`); survives([last, ...base], `first element ${String(last)}`);
  }
  survives([16777217, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], "an integer that float32 cannot hold");
  survives(base, "seven elements");
});

test("bigint", () => {
  for (let bits = 1n; bits < 700n; bits += 7n) for (const d of [-1n, 0n, 1n]) { const n = (1n << bits) + d; same(roundTrip(n), n, "bigint"); same(roundTrip(-n), -n, "bigint"); }
  for (const bytes of [1023, 1024, 1025, 1031, 5000]) { const n = (1n << BigInt(bytes * 8 - 3)) + 12345678901234567890n; same(roundTrip(n), n, `${bytes}-byte bigint`); same(roundTrip(-n), -n, `${bytes}-byte bigint`); }
  // Long ones must take about as long as the engine needs to convert them. (0.5.2: a minute for 1 MiB.)
  const n = (1n << BigInt(127 * 8192)) - 987654321n; let t0 = now();
  same(BigInt("0x" + n.toString(16)), n); const engine = now() - t0; t0 = now();
  same(roundTrip(n), n, "127 KiB bigint"); const took = now() - t0;
  ok(took < 100 + 10 * engine, `a 127 KiB bigint took ${took.toFixed(0)} ms, ${engine.toFixed(0)} ms of it unavoidable`);
  // Firefox and Safari hold 128 KiB at most. Beyond that, an error of ours.
  const u = new Uint8Array(17 + 1 + 3 + 200000).fill(1); u.set(new TurboSerial().serialize(null)); u[17] = TYPES.BIGINT_POS_LARGE; u.set([0xC0, 0x9A, 0x0C], 18);
  let limit = null; try { BigInt("0x" + "1".repeat(400000)); } catch (e) { limit = e; }
  if (limit) throwsCode("E_UNSUPPORTED", () => new TurboSerial().deserialize(u)); else same(typeof new TurboSerial().deserialize(u), "bigint");
});

test("strings of every length around the internal thresholds", () => {
  const alphabets = ["abcdefghijklmnopqrstuvwxyz", "é", "aé", "日本語", "a日", "😀", "a😀", "\u0080\u07ff\u0800\uffff", "\ufeff", "\0"];
  const lengths = [];
  for (let n = 0; n < 40; n++) lengths.push(n);
  for (const c of [64, 85, 112, 128, 256, 341, 512, 1024, 8192]) for (let d = -2; d <= 2; d++) lengths.push(c + d);
  const ts = new TurboSerial(), tree = new TurboSerial(LACERTA);
  for (const a of alphabets) for (const n of lengths) {
    const s = a.repeat(Math.ceil(n / a.length)).slice(0, a === "😀" || a === "a😀" ? n - n % 3 : n);
    same(ts.deserialize(ts.serialize(s)), s, `${JSON.stringify(a)} × ${n}`); same(tree.deserialize(tree.serialize(s)), s, `${JSON.stringify(a)} × ${n}`);
  }
});

test("lone surrogates survive", () => {
  for (const s of ["\ud800", "\udc00", "a\ud800", "\ud800a", "\udc00\ud800", "ok 😀 \ud83d", "é\ud800é", "\ud800".repeat(20), "x".repeat(300) + "\udfff", "x".repeat(2000) + "\ud800y"]) { same(roundTrip(s), s); survives({ [s]: s }, "as key and value"); }
});

test("data URIs: compacted when canonical, kept as text otherwise", () => {
  const p = "QUJD".repeat(20), uri = (s) => "data:image/png;base64," + s, ts = new TurboSerial();
  for (const s of [p, p + "QUI=", p + "QQ=="]) { const u = ts.serialize(uri(s)); same(u[17], TYPES.STRING_DATA_URI_B64, "tag"); same(ts.deserialize(u), uri(s)); }
  const odd = { "non-canonical bits": p + "QUJ=", "two pads, bits set": p + "QR==", space: "QUJ " + p, newline: p + "\nQUJ", "four spaces": p + "    ", "URL-safe alphabet": p + "-_-_", "U+0142": p + "QU\u0142D", ellipsis: p + "QUJ\u2026", "U+0141, whose low byte is a letter": p + "QU\u0141D", "U+00E9": p + "QU\u00e9D", "pad in the middle": "QQ==" + p, "three pads": p + "Q===", "not a multiple of 4": p + "QU" };
  for (const [what, s] of Object.entries(odd)) { const u = ts.serialize(uri(s)); ok(u[17] !== TYPES.STRING_DATA_URI_B64, what + " was compacted"); same(ts.deserialize(u), uri(s), what); }
  for (const s of ["data:;base64," + p, "data:é/x;base64," + p, "data:text/plain," + p, "data:" + p, uri("QUJD")]) same(roundTrip(s), s);
});

test("containers", () => {
  survives({ a: { b: { c: [1, [2, [3, {}], []]] } } }, "nested"); survives([[], {}, [[]], [{}]], "empty");
  survives(new Map([[1, "one"], ["two", { deep: new Map([[NaN, -0]]) }], [{ k: 1 }, new Set([1, "1", null])]]), "map and set");
  survives([1, , 3, undefined, , "x"], "holes"); survives(new Array(5), "only holes"); survives(Object.assign([], { 1000000: 1 }), "very sparse");
  survives([new Date(0), new Date(-1), new Date(8.64e15), new Date(NaN)], "dates"); survives([/a/, /\/[/\]]+/gimsuy, new RegExp("é\n", "u")], "regexps");
  const many = {}; for (let i = 0; i < 300; i++) many["key" + i] = i;
  survives(many, "300 properties"); const huge = {}; for (let i = 0; i < 20000; i++) huge["k" + i] = i % 7;
  survives(huge, "20 000 properties"); survives({ 2: "b", 1: "a", z: 1, a: 2 }, "integer-like names");
});

test("property names that need care", () => {
  const o = JSON.parse('{"__proto__":{"polluted":true},"constructor":1,"hasOwnProperty":2,"toString":3,"":4,"0":5}');
  const back = roundTrip(o);
  equal(back, o); same(Object.getPrototypeOf(back), Object.prototype); same({}.polluted, undefined);
  survives({ é: 1, "日本": 2, "😀": 3, ["n".repeat(32)]: 4, ["n".repeat(33)]: 5, ["n".repeat(400)]: 6 }, "names");
  Object.defineProperty(Object.prototype, "inherited", { value: 1, enumerable: true, configurable: true });
  try { equal(Object.keys(roundTrip({ own: 1 })), ["own"]); } finally { delete Object.prototype.inherited; }
});

test("shared references and cycles", () => {
  const shared = { s: 1 }, cyc = { shared, again: shared, list: [shared] };
  cyc.self = cyc; cyc.map = new Map([[cyc, cyc.list]]); cyc.set = new Set([cyc.map]); cyc.err = Object.defineProperty(new Error("e"), "cause", { value: cyc, writable: true, enumerable: false, configurable: true });
  equal(roundTrip(cyc), cyc);
  for (const deduplication of ["strings", false]) {
    throwsCode("E_DEPTH", () => new TurboSerial({ deduplication }).serialize(cyc), "cycle without object deduplication");
    const twice = roundTrip({ a: shared, b: shared }, { deduplication }); equal(twice, { a: { s: 1 }, b: { s: 1 } }); ok(twice.a !== twice.b);
  }
});

test("maxDepth applies to writing and reading", () => {
  const nest = (n) => { let v = 1; while (n-- > 0) v = [v]; return v; };
  equal(roundTrip(nest(1000)), nest(1000)); throwsCode("E_DEPTH", () => roundTrip(nest(1100)));
  const deep = new TurboSerial({ maxDepth: 3000 }).serialize(nest(2000)); throwsCode("E_DEPTH", () => new TurboSerial().deserialize(deep));
});

test("typed arrays, views and buffers", () => {
  for (const name of ["Uint8Array", "Int8Array", "Uint8ClampedArray", "Uint16Array", "Int16Array", "Uint32Array", "Int32Array", "Float32Array", "Float64Array", "Float16Array"]) {
    const T = globalThis[name]; if (!T) continue;
    const back = roundTrip({ v: new T([0, 1, 2.5, 200, 60000]) }).v; same(back.constructor, T, name); equal(back, new T([0, 1, 2.5, 200, 60000]), name); survives([new T(0), new T(3)], name);
  }
  survives([new BigInt64Array([-1n, 2n]), new BigUint64Array([2n ** 64n - 1n])], "bigint arrays");
  const ab = new ArrayBuffer(16), v = roundTrip([ab, new Uint16Array(ab, 2, 3), new DataView(ab, 1, 5), new Uint8Array(ab)]);
  ok(v[1].buffer === v[0] && v[2].buffer === v[0] && v[3].buffer === v[0], "views over one buffer stay together"); same(v[1].byteOffset, 2); same(v[2].byteLength, 5);
  const w = roundTrip([new Uint8Array(ab), ab]); ok(w[0].buffer === w[1], "a buffer after its view");
  const x = roundTrip([new Uint8Array(ab, 0, 8), new Uint8Array(ab, 8)]); ok(x[0].buffer !== x[1].buffer && x[0].buffer.byteLength === 8, "partial views are independent and carry only their own bytes");
  const y = roundTrip([ab, new Uint8Array(ab)], { shareArrayBuffers: false }); ok(y[0] !== y[1].buffer);
});

test("input: any view, any offset, shared memory", () => {
  const value = { text: "été 日本", long: "x".repeat(200), n: [1.5, 2, 3, 4, 5, 6, 7, 8], b: new Uint8Array([1, 2, 3]).buffer }, u = new TurboSerial().serialize(value), ts = new TurboSerial();
  const padded = new Uint8Array(u.length + 7); padded.set(u, 3);
  equal(ts.deserialize(padded.subarray(3, 3 + u.length)), value); equal(ts.deserialize(new DataView(padded.buffer, 3, u.length)), value); equal(ts.deserialize(u.buffer), value);
  if (typeof SharedArrayBuffer === "function") { const s = new Uint8Array(new SharedArrayBuffer(u.length)); s.set(u); for (const input of [s, s.buffer]) { const back = ts.deserialize(input); equal(back, value, "shared memory"); same(back.b.constructor, ArrayBuffer); } }
  for (const bad of [null, undefined, "text", 5, {}, []]) throwsCode("E_INPUT", () => ts.deserialize(bad));
});

test("errors keep class, name, message, stack, cause and extra properties", () => {
  const list = [new Error("a"), new TypeError("b"), new RangeError(""), Object.assign(new Error("c"), { code: "ENOENT", info: { path: "/x" } })];
  if (typeof AggregateError === "function") list.push(new AggregateError([new Error("inner"), 5], "many"));
  survives(list, "errors"); class MyError extends RangeError { constructor(m) { super(m); this.name = "MyError"; this.extra = 1; } }
  const back = roundTrip(new MyError("own")); ok(back instanceof RangeError); same(back.name, "MyError"); same(back.extra, 1);
});

test("symbols", () => {
  same(roundTrip(Symbol.for("app.key")), Symbol.for("app.key")); same(roundTrip(Symbol.iterator), Symbol.iterator); same(roundTrip(Symbol("d")).description, "d"); same(roundTrip(Symbol()).description, undefined);
});

// ── What cannot be represented, and strict mode ───────────────────────
test("functions, class instances and boxed primitives", () => {
  equal(roundTrip({ a: 1, f() {} }), { a: 1 }); equal(roundTrip([() => 1]), [undefined]);
  throwsCode("E_FUNCTION", () => roundTrip({ f() {} }, { allowFunction: true }).f());
  class Point { constructor() { this.x = 1; } } const p = roundTrip(new Point()); same(p.x, 1); same(p[ctorSymbol], "Point"); same(Object.keys(p).length, 1);
  const five = new Number(5), later = { deep: 1 }; equal(roundTrip([five, new String("abc"), new Boolean(false), Object(1n), five, later, later]), [5, "abc", false, 1n, 5, later, later], "boxed primitives become primitives");
});

test("strict refuses everything that would not come back the same", () => {
  class MyMap extends Map {} class MyArray extends Array {} class Bytes extends Uint8Array {}
  const refused = { function: { f() {} }, "function in an array": [() => 1], "symbol key": { [Symbol.for("k")]: 1 }, accessor: { get a() { return 1; } }, "hidden property": Object.defineProperty({}, "h", { value: 1 }), "extra array property": Object.assign([1], { x: 1 }), "extra map property": Object.assign(new Map(), { x: 1 }), "class instance": new (class Point {})(), "Map subclass": new MyMap(), "Array subclass": new MyArray(1, 2), "typed array subclass": new Bytes(2), "boxed number": new Number(5), "custom prototype": Object.create({ a: 1 }) };
  const strict = new TurboSerial({ strict: true }); for (const [what, v] of Object.entries(refused)) throwsCode("E_UNSUPPORTED", () => strict.serialize({ v }), what);
  const fine = { o: { a: 1 }, n: Object.assign(Object.create(null), { a: 1 }), f: Object.freeze({ a: 1 }), a: [1, , 3], big: Array(20).fill(0), m: new Map([[1, 2]]), s: new Set([1]), d: new Date(1), r: /a/g, u: new Uint8Array(3), v: new DataView(new ArrayBuffer(2)), b: new ArrayBuffer(2), e: Object.assign(new TypeError("x"), { code: 1 }) };
  equal(strict.deserialize(strict.serialize(fine)), fine);
  const kept = new TurboSerial({ strict: true, preservePropertyDescriptors: true }); same(kept.deserialize(kept.serialize({ [Symbol.for("k")]: 7 }))[Symbol.for("k")], 7);
});

test("property descriptors", () => {
  const o = Object.defineProperties({ plain: 1 }, { hidden: { value: 2, enumerable: false, writable: true, configurable: true }, fixed: { value: 3, enumerable: true } }); o[Symbol.for("s")] = 4;
  const back = roundTrip(o, { preservePropertyDescriptors: true });
  same(JSON.stringify(Object.getOwnPropertyDescriptors(back)), JSON.stringify(Object.getOwnPropertyDescriptors(o))); same(back[Symbol.for("s")], 4); equal(roundTrip(o), { plain: 1, fixed: 3 });
});

test("sortKeys makes the output independent of insertion order", () => {
  const ts = new TurboSerial({ sortKeys: true }); same(String(ts.serialize({ b: 1, a: { d: 1, c: 2 } })), String(ts.serialize({ a: { c: 2, d: 1 }, b: 1 })));
});

if (typeof Blob === "function") test("Blob is refused with a usable message", () => throwsCode("E_UNSUPPORTED", () => new TurboSerial().serialize({ b: new Blob(["x"]) })));

// ── Instances, memory, caches ─────────────────────────────────────────
test("an instance can be used from a getter while it is serializing", () => {
  const ts = new TurboSerial(); let inner; const v = { before: "before", get b() { inner = ts.deserialize(ts.serialize({ before: "inner", list: ["before", "after"] })); return "x"; }, after: "after", again: ["before", "after"] };
  const back = ts.deserialize(ts.serialize(v)); equal(back, { before: "before", b: "x", after: "after", again: ["before", "after"] }); equal(inner, { before: "inner", list: ["before", "after"] });
  throwsCode("E_BUSY", () => ts.serialize({ get a() { ts.resetMemory(); return 1; } })); equal(ts.deserialize(ts.serialize([1])), [1], "usable after a failure");
});

test("a failed call leaves nothing behind", () => {
  const ts = new TurboSerial({ maxDepth: 5 }), deep = [[[[[["too deep"]]]]]], v = { a: "hello", b: "hello", c: {} };
  const clean = String(ts.serialize(v)); throwsCode("E_DEPTH", () => ts.serialize(deep)); same(String(ts.serialize(v)), clean); throwsCode("E_MAGIC", () => ts.deserialize(new Uint8Array(40))); equal(ts.deserialize(ts.serialize(v)), v);
});

test("no copy of a secret stays in memory", () => {
  const secret = "5KQwrPbwdL6PhXujxW37FSSQZ1JiwsST4cqQzDeyXtP79zkvFD3", value = { key: secret, raw: secret, list: [secret, "tail value", "tail value"] };
  const zeroing = new TurboSerial({ zeroMemory: true }); equal(zeroing.deserialize(zeroing.serialize(value)), value); ok(zeroing.buf.every((x) => x === 0), "zeroMemory");
  const ts = new TurboSerial(); ts.serialize(value); ts.serialize(1); ts.resetMemory(); ok(ts.buf.every((x) => x === 0), "resetMemory");
  const tree = new TurboSerial(LACERTA), view = tree.serializeView(value); ok(contains(view, secret)); view.fill(0); ok(!contains(tree.buf, secret), "a zeroed view clears the buffer");
  const small = new TurboSerial({ memoryPoolSize: 1024, zeroMemory: true }), first = small.buf; small.serialize([secret, "x".repeat(5000)]); ok(small.buf !== first && first.every((x) => x === 0), "a buffer that was outgrown");
});

test("the scratch buffer grows, is reused and is given back", () => {
  const ts = new TurboSerial(); ts.serialize("x".repeat(3e6)); const grown = ts.buf.length; ok(grown > 3e6); ts.serialize("x".repeat(3e6)); same(ts.buf.length, grown);
  for (let i = 0; i < 20; i++) ts.serialize({ i }); same(ts.buf.length, 65536); ts.serialize("x".repeat(3e5)); ts.resetMemory({ shrink: true }); same(ts.buf.length, 65536);
  const a = ts.serialize({ a: 1 }), b = ts.serialize({ b: 2 }); ok(a.buffer !== b.buffer && a.byteOffset === 0 && a.buffer.byteLength === a.length, "results own their bytes");
});

test("the name cache never changes the output", () => {
  const values = []; for (let i = 0; i < 40; i++) values.push(randomValue(i + 1, { cycles: false }));
  const ids = (from, n) => { const o = {}; for (let i = from; i < from + n; i++) o["id" + i * 7919] = { id: i, name: "name" }; return o; }; values.push(ids(0, 3000), ids(0, 3000), ids(5000, 100), { name: "id0", id: "name" }, [{ name: "name" }, { author: "author", votes: "votes" }]);
  for (const options of [{}, { deduplication: "strings" }, LACERTA]) {
    const cold = values.map((v) => { const ts = new TurboSerial(options); ts.resetMemory(); return String(ts.serialize(v)); }), warm = new TurboSerial(options), other = new TurboSerial(options);
    for (let round = 0; round < 3; round++) values.forEach((v, i) => { const u = (i % 2 ? warm : other).serialize(v); same(String(u) === cold[i], true, `value ${i}, round ${round}`); equal(warm.deserialize(u), v, `value ${i}`, false); });
  }
});

test("strings with colliding hashes stay distinct", () => {
  const a = []; for (let i = 0; i < 2000; i++) { let s = ""; for (let b = 0; b < 11; b++) s += (i >> b) & 1 ? "Aa" : "BB"; a.push(s, s); } survives(a, "Aa/BB strings");
  const n = []; for (let i = 0; i < 70000; i++) n.push("s" + i); equal(roundTrip(n), n, "70 000 strings"); equal(roundTrip(n.concat(n), { deduplication: "strings" }), n.concat(n), "and again");
});

// ── Compatibility and hostile input ───────────────────────────────────
test("payloads written by past releases", () => {
  const ts = new TurboSerial(), expected = legacyValue();
  for (const [version, p] of Object.entries(LEGACY)) {
    for (const k of ["default", "lacerta", "webapp"]) { const u = fromBase64(p[k]); same(u[4], p.wire, "wire version"); equal(ts.deserialize(u), expected, `${version} ${k}`, false); }
    equal(ts.deserialize(fromBase64(p.cyclic)), cyclicValue(), `${version} cyclic`);
  }
});

test("writes exactly the bytes 0.5.2 wrote", () => {
  for (const [k, options] of [["default", {}], ["lacerta", LACERTA], ["webapp", WEBAPP]]) same(String(new TurboSerial(options).serialize(legacyValue())), String(fromBase64(LEGACY["0.5.2"][k])), k);
});

test("truncated and damaged payloads throw TurboSerialError", () => {
  const ab = new ArrayBuffer(16), ts = new TurboSerial({ preservePropertyDescriptors: true });
  const values = [{ a: new Uint8Array([1, 2]).buffer, b: null }, { m: new Map([[1, "abcd"]]), s: new Set(["abcd"]), d: new Date(5) }, [new TypeError("x"), /a/g, Symbol.for("q")], [1.5, 70000, 2 ** 40, 2n ** 70n, "é", "x".repeat(40)], Object.defineProperty({ a: 1 }, "b", { value: 2 }), [ab, new Int32Array(ab, 4, 2), new BigInt64Array(ab)]];
  for (const v of values) {
    const u = ts.serialize(v);
    for (let n = 0; n < u.length; n++) { let e; try { ts.deserialize(u.slice(0, n)); } catch (x) { e = x; } ok(e instanceof TurboSerialError, `cut to ${n} of ${u.length} bytes: ${e}`); }
    for (let p = 5; p < u.length; p++) { const keep = u[p]; for (let x = 0; x < 256; x += 3) { u[p] = x; try { ts.deserialize(u); } catch (e) { ok(e instanceof TurboSerialError, `byte ${p} = ${x}: ${e.stack}`); } } u[p] = keep; }
  }
  throwsCode("E_VERSION", () => { const u = ts.serialize(1); u[4] = 99; ts.deserialize(u); }); throwsCode("E_TRAILING", () => { const u = ts.serialize(1), w = new Uint8Array(u.length + 1); w.set(u); ts.deserialize(w); });
});

test("random values, every mode", () => {
  everyMode((ts, mode, cycles) => { for (let seed = 1; seed <= 1500; seed++) { const v = randomValue(seed * 7919, { cycles }); equal(ts.deserialize(ts.serialize(v)), v, `seed ${seed} (${mode})`, cycles); } });
});

test("random damage", () => {
  const ts = new TurboSerial(), r = rng(4242);
  for (let i = 1; i <= 8000; i++) {
    let u = ts.serialize(randomValue(i % 900 + 1));
    for (let k = 1 + Math.floor(r() * 4); k > 0; k--) { const p = 5 + Math.floor(r() * (u.length - 5)); if (r() < 0.8) u[p] = Math.floor(r() * 256); else u = u.slice(0, Math.max(p, 6)); }
    const t0 = now(); try { ts.deserialize(u); } catch (e) { ok(e instanceof TurboSerialError, `round ${i}: ${e.stack}`); } ok(now() - t0 < 1000, `round ${i} took too long`);
  }
});

// ── Runner ────────────────────────────────────────────────────────────
export async function runAll(report) {
  let failed = 0;
  for (const { name, run } of cases) { const t0 = now(); let error = null; try { await run(); } catch (e) { error = e; failed++; } report(name, error, now() - t0); await new Promise((r) => setTimeout(r, 0)); }
  return failed;
}
