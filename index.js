/**
 * TurboSerial v0.5.0
 *
 * Wire format v8. Reads v6, v7 and v8 payloads; always writes v8.
 *
 * Changes since v0.4.0 (see REVIEW-CHANGELOG.md for the full list):
 *   Corruption fixes
 *     - Reader now reserves a reference slot for every object tag, in one
 *       place, mirroring the writer exactly (Date/RegExp/Error/ArrayBuffer/
 *       Blob previously desynchronized every later REFERENCE).
 *     - _wV() grows the buffer itself; the four writers that emitted bytes
 *       past the pool boundary can no longer silently drop them.
 *     - __proto__ keys are defined as own properties on read.
 *     - Truncated/corrupt input throws TurboSerialError; every length-
 *       prefixed read is bounds-checked before it allocates.
 *     - Typed-array views only share an underlying buffer when the whole
 *       buffer was emitted.
 *     - v6 payloads decode correctly after a v7/v8 read on the same instance.
 *     - -0 survives packed arrays; data-URI compaction is canonical-only and
 *       rejects non-ASCII headers; lone surrogates are written as UTF-16;
 *       a leading U+FEFF is no longer stripped on read; DataView contents
 *       are no longer written as length 0.
 *   Loss fixes
 *     - Subclasses and cross-realm objects (Node Buffer, class X extends Map,
 *       DOMException, ...) are serialized as their nearest built-in type.
 *     - Errors keep name, message, stack, cause, own enumerable properties
 *       and (for AggregateError) errors; custom error classes keep their
 *       base class and name.
 *     - Blob/File throw instead of decoding to {_type:"Binary"}.
 *     - `strict: true` throws on anything that cannot round-trip.
 *   Security
 *     - Function source is never evaluated on read (legacy payloads that
 *       contain source are skipped). No `new Function` anywhere.
 *   Defaults / API
 *     - preservePropertyDescriptors now defaults to false.
 *     - detectCircular is gone: cycles are always handled when deduplication
 *       is on; with deduplication:false (tree mode) a cycle is reported as
 *       E_DEPTH. serializeFunctions and compression are gone.
 *     - simdOptimization is now packArrays (old name still accepted).
 *     - Instances no longer retain the last payload or object graph.
 *   Performance
 *     - Plain objects take the fast path by default; no WeakSet; packed and
 *       typed arrays are bulk-copied; long strings are encoded without a
 *       3x reservation or a whole-string memmove; short ASCII strings are
 *       copied in one pass; ASCII decode is one monomorphic function
 *       (CSP-safe); large BigInts are extracted 64 bits at a time; integers
 *       up to 2^47 use a 7-byte INT48 instead of 9-byte FLOAT64.
 */
"use strict";

// ── Environment ───────────────────────────────────────────────────────
const LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const SAB_CTOR = typeof SharedArrayBuffer === "function" ? SharedArrayBuffer : null;
const HAS_AGG = typeof AggregateError === "function";

// ── Errors ────────────────────────────────────────────────────────────
class TurboSerialError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "TurboSerialError";
    this.code = code;
  }
}
function fail(code, message) { throw new TurboSerialError(code, message); }

// ── Base64 codec (data:*/*;base64,... compaction) ─────────────────────
// Standard alphabet only, padded, canonical trailing bits. Anything else is
// left alone as an ordinary string so it round-trips byte for byte.
const _b64Lookup = new Uint8Array(64);
const _b64Rev = new Int8Array(256).fill(-1);
{
  const code = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < 64; i++) { const c = code.charCodeAt(i); _b64Lookup[i] = c; _b64Rev[c] = i; }
}

// Decoded byte length of src[start,end), or -1 if it is not canonical base64.
function _b64DecodedLen(src, start, end) {
  const len = end - start;
  if (len === 0 || (len & 3) !== 0) return -1;
  let pad = 0;
  if (src.charCodeAt(end - 1) === 0x3D) { pad = 1; if (src.charCodeAt(end - 2) === 0x3D) pad = 2; }
  const validEnd = end - pad;
  for (let i = start; i < validEnd; i++) if (_b64Rev[src.charCodeAt(i)] < 0) return -1;
  if (pad === 2 && (_b64Rev[src.charCodeAt(validEnd - 1)] & 0x0F) !== 0) return -1;
  if (pad === 1 && (_b64Rev[src.charCodeAt(validEnd - 1)] & 0x03) !== 0) return -1;
  return (len >> 2) * 3 - pad;
}

function _b64DecodeInto(src, start, end, dst, dstPos) {
  const rev = _b64Rev;
  const len = end - start;
  let validLen = len;
  if (src.charCodeAt(end - 1) === 0x3D) { validLen--; if (src.charCodeAt(end - 2) === 0x3D) validLen--; }
  const pad = len - validLen;
  const fullLen = pad > 0 ? validLen - 4 : validLen;
  let o = dstPos, i = start;
  const fullEnd = start + fullLen;
  for (; i < fullEnd; i += 4) {
    const tmp = (rev[src.charCodeAt(i)] << 18) | (rev[src.charCodeAt(i + 1)] << 12) |
                (rev[src.charCodeAt(i + 2)] << 6) | rev[src.charCodeAt(i + 3)];
    dst[o++] = (tmp >> 16) & 0xFF; dst[o++] = (tmp >> 8) & 0xFF; dst[o++] = tmp & 0xFF;
  }
  if (pad === 2) {
    const tmp = (rev[src.charCodeAt(i)] << 2) | (rev[src.charCodeAt(i + 1)] >> 4);
    dst[o++] = tmp & 0xFF;
  } else if (pad === 1) {
    const tmp = (rev[src.charCodeAt(i)] << 10) | (rev[src.charCodeAt(i + 1)] << 4) | (rev[src.charCodeAt(i + 2)] >> 2);
    dst[o++] = (tmp >> 8) & 0xFF; dst[o++] = tmp & 0xFF;
  }
  return o - dstPos;
}

function _b64EncodeFrom(src, srcPos, byteLen) {
  const lk = _b64Lookup;
  const extra = byteLen % 3, fullLen = byteLen - extra;
  const outLen = ((byteLen + 2) / 3 | 0) * 4;
  const out = new Uint8Array(outLen);
  let o = 0;
  const end = srcPos + fullLen;
  for (let i = srcPos; i < end; i += 3) {
    const tmp = ((src[i] << 16) & 0xFF0000) | ((src[i + 1] << 8) & 0x00FF00) | (src[i + 2] & 0x0000FF);
    out[o++] = lk[(tmp >> 18) & 0x3F]; out[o++] = lk[(tmp >> 12) & 0x3F];
    out[o++] = lk[(tmp >> 6) & 0x3F];  out[o++] = lk[tmp & 0x3F];
  }
  if (extra === 1) {
    const tmp = src[srcPos + byteLen - 1];
    out[o++] = lk[tmp >> 2]; out[o++] = lk[(tmp << 4) & 0x3F]; out[o++] = 0x3D; out[o++] = 0x3D;
  } else if (extra === 2) {
    const tmp = (src[srcPos + byteLen - 2] << 8) | src[srcPos + byteLen - 1];
    out[o++] = lk[tmp >> 10]; out[o++] = lk[(tmp >> 4) & 0x3F]; out[o++] = lk[(tmp << 2) & 0x3F]; out[o++] = 0x3D;
  }
  return _charsToString(out, 0, outLen);
}

const _DATA_URI_MIN_PAYLOAD = 32;

// ── String helpers ────────────────────────────────────────────────────
const _fcc = String.fromCharCode;

// Build a string from code units in `arr[o, o+n)` (Uint8Array or Uint16Array).
function _charsToString(arr, o, n) {
  let s = "";
  for (let i = o, end = o + n; i < end; i += 8192) s += _fcc.apply(null, arr.subarray(i, Math.min(i + 8192, end)));
  return s;
}

// ASCII bytes -> string. One monomorphic function instead of 128 generated ones.
// Measured: direct fromCharCode wins to ~8 bytes, an 8-at-a-time loop to ~32, TextDecoder above.
function _asciiStr(b, o, n, dec) {
  switch (n) {
    case 0: return "";
    case 1: return _fcc(b[o]);
    case 2: return _fcc(b[o], b[o + 1]);
    case 3: return _fcc(b[o], b[o + 1], b[o + 2]);
    case 4: return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3]);
    case 5: return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4]);
    case 6: return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5]);
    case 7: return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6]);
    case 8: return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  }
  if (n > 32) return dec.decode(b.subarray(o, o + n));
  let s = "";
  const end = o + n;
  for (; o + 8 <= end; o += 8) s += _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  for (; o < end; o++) s += _fcc(b[o]);
  return s;
}

// UTF-16LE bytes -> string, preserving lone surrogates (TextDecoder would not).
function _utf16Str(b, o, n) {
  const u16 = new Uint16Array(n);
  if (LE) new Uint8Array(u16.buffer).set(b.subarray(o, o + n * 2));
  else for (let i = 0; i < n; i++) u16[i] = b[o + 2 * i] | (b[o + 2 * i + 1] << 8);
  return _charsToString(u16, 0, n);
}

const _isWellFormed = typeof String.prototype.isWellFormed === "function"
  ? (s) => s.isWellFormed()
  : (s) => {
      for (let i = 0, n = s.length; i < n; i++) {
        const c = s.charCodeAt(i);
        if (c < 0xD800 || c > 0xDFFF) continue;
        if (c > 0xDBFF) return false;                       // lone low surrogate
        const d = i + 1 < n ? s.charCodeAt(i + 1) : 0;
        if (d < 0xDC00 || d > 0xDFFF) return false;         // lone high surrogate
        i++;
      }
      return true;
    };

// ── Well-known symbols (built from the runtime, so new ones are covered) ─
const WELLKNOWN_SYMBOLS = new Map();
const WELLKNOWN_BY_NAME = new Map();
for (const n of Object.getOwnPropertyNames(Symbol)) {
  const s = Symbol[n];
  if (typeof s === "symbol") { WELLKNOWN_SYMBOLS.set(s, n); WELLKNOWN_BY_NAME.set(n, s); }
}

// ── Type constants ────────────────────────────────────────────────────
const T = {
  NULL:0x00,UNDEFINED:0x01,FALSE:0x02,TRUE:0x03,
  INT8:0x10,INT16:0x11,INT32:0x12,UINT32:0x13,FLOAT32:0x14,FLOAT64:0x15,
  NAN:0x16,INFINITY:0x17,NEG_INFINITY:0x18,NEG_ZERO:0x19,INT48:0x1A,
  BIGINT_POS_SMALL:0x20,BIGINT_NEG_SMALL:0x21,BIGINT_POS_LARGE:0x22,BIGINT_NEG_LARGE:0x23,
  STRING_EMPTY:0x30,STRING_ASCII_TINY:0x31,STRING_ASCII_SHORT:0x32,STRING_ASCII_LONG:0x33,
  STRING_UTF8_TINY:0x34,STRING_UTF8_SHORT:0x35,STRING_UTF8_LONG:0x36,STRING_REF:0x37,
  STRING_DATA_URI_B64:0x38,STRING_UTF16:0x39,
  ARRAY_EMPTY:0x40,ARRAY_DENSE:0x41,ARRAY_SPARSE:0x42,
  ARRAY_PACKED_I8:0x43,ARRAY_PACKED_I16:0x44,ARRAY_PACKED_I32:0x45,
  ARRAY_PACKED_F32:0x46,ARRAY_PACKED_F64:0x47,
  OBJECT_EMPTY:0x50,OBJECT_PLAIN:0x51,OBJECT_LITERAL:0x52,
  OBJECT_CONSTRUCTOR:0x53,OBJECT_WITH_DESCRIPTORS:0x54,OBJECT_WITH_METHODS:0x55,
  UINT8ARRAY:0x60,INT8ARRAY:0x61,UINT8CLAMPEDARRAY:0x62,UINT16ARRAY:0x63,
  INT16ARRAY:0x64,UINT32ARRAY:0x65,INT32ARRAY:0x66,FLOAT32ARRAY:0x67,
  FLOAT64ARRAY:0x68,BIGINT64ARRAY:0x69,BIGUINT64ARRAY:0x6A,DATAVIEW:0x6B,
  ARRAYBUFFER:0x70,BUFFER_REF:0x71,SHAREDARRAYBUFFER:0x72,
  MAP:0x80,SET:0x81,
  DATE:0x90,DATE_INVALID:0x91,
  ERROR:0xA0,EVAL_ERROR:0xA1,RANGE_ERROR:0xA2,REFERENCE_ERROR:0xA3,
  SYNTAX_ERROR:0xA4,TYPE_ERROR:0xA5,URI_ERROR:0xA6,AGGREGATE_ERROR:0xA7,CUSTOM_ERROR:0xA8,
  REGEXP:0xB0,
  BLOB:0xC0,FILE:0xC1,                      // legacy read only
  REFERENCE:0xD0,CIRCULAR_REF:0xD1,         // CIRCULAR_REF: legacy read only
  SYMBOL:0xE0,SYMBOL_GLOBAL:0xE1,SYMBOL_WELLKNOWN:0xE2,SYMBOL_NO_DESC:0xE3,
  FUNCTION_PLACEHOLDER:0xF0,
};

// ── Lookup tables ─────────────────────────────────────────────────────
const TA_NAMES = ["Uint8Array","Int8Array","Uint8ClampedArray","Uint16Array","Int16Array",
  "Uint32Array","Int32Array","Float32Array","Float64Array","BigInt64Array","BigUint64Array","DataView"];
const BPE = [];            // bytes per element by tag
const TCTOR = [];          // constructor by tag
const CTOR_MAP = new Map();   // exact constructor -> tag
const TAG_BY_NAME = new Map();// toStringTag / class name -> tag (cross-realm)
{
  const bpe = [1,1,1,2,2,4,4,4,8,8,8,1];
  for (let i = 0; i < TA_NAMES.length; i++) {
    const t = 0x60 + i, c = globalThis[TA_NAMES[i]];
    BPE[t] = bpe[i];
    TAG_BY_NAME.set(TA_NAMES[i], t);
    if (c) { TCTOR[t] = c; CTOR_MAP.set(c, t); }
  }
  BPE[T.ARRAY_PACKED_I8] = 1; BPE[T.ARRAY_PACKED_I16] = 2; BPE[T.ARRAY_PACKED_I32] = 4;
  BPE[T.ARRAY_PACKED_F32] = 4; BPE[T.ARRAY_PACKED_F64] = 8;

  const pairs = [[Date,T.DATE],[RegExp,T.REGEXP],[Map,T.MAP],[Set,T.SET],[ArrayBuffer,T.ARRAYBUFFER],
    [Error,T.ERROR],[EvalError,T.EVAL_ERROR],[RangeError,T.RANGE_ERROR],[ReferenceError,T.REFERENCE_ERROR],
    [SyntaxError,T.SYNTAX_ERROR],[TypeError,T.TYPE_ERROR],[URIError,T.URI_ERROR]];
  if (SAB_CTOR) pairs.push([SAB_CTOR, T.SHAREDARRAYBUFFER]);
  if (HAS_AGG) pairs.push([AggregateError, T.AGGREGATE_ERROR]);
  for (const [c, t] of pairs) { CTOR_MAP.set(c, t); TAG_BY_NAME.set(c.name, t); }
}
const ERR_CTORS = {
  [T.ERROR]:Error,[T.EVAL_ERROR]:EvalError,[T.RANGE_ERROR]:RangeError,[T.REFERENCE_ERROR]:ReferenceError,
  [T.SYNTAX_ERROR]:SyntaxError,[T.TYPE_ERROR]:TypeError,[T.URI_ERROR]:URIError,
  [T.AGGREGATE_ERROR]: HAS_AGG ? AggregateError : Error,
};
// Duck-type confirmation for cross-realm classification via Object.prototype.toString.
const CROSS_REALM_CHECK = {
  Date: (v) => typeof v.getTime === "function",
  RegExp: (v) => typeof v.source === "string" && typeof v.flags === "string",
  Map: (v) => typeof v.entries === "function" && typeof v.set === "function" && typeof v.size === "number",
  Set: (v) => typeof v.values === "function" && typeof v.add === "function" && typeof v.size === "number",
  ArrayBuffer: (v) => typeof v.byteLength === "number" && typeof v.slice === "function",
  SharedArrayBuffer: (v) => typeof v.byteLength === "number",
  Error: (v) => typeof v.message === "string",
};

// ── Brand checks (internal-slot tests; `constructor` and prototypes are spoofable) ──
const _getTime = Date.prototype.getTime;
const _mapHas = Map.prototype.has, _setHas = Set.prototype.has;
const _abLen = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
const _sabLen = SAB_CTOR ? Object.getOwnPropertyDescriptor(SAB_CTOR.prototype, "byteLength").get : null;
const _objToString = Object.prototype.toString;
function _dateValue(v) { try { return _getTime.call(v); } catch (e) { return undefined; } }
function _isMap(v) { try { _mapHas.call(v, undefined); return true; } catch (e) { return false; } }
function _isSet(v) { try { _setHas.call(v, undefined); return true; } catch (e) { return false; } }
function _bufferLength(v, t) {
  try { return t === T.ARRAYBUFFER ? _abLen.call(v) : _sabLen ? _sabLen.call(v) : undefined; } catch (e) { return undefined; }
}
// Real errors carry [[ErrorData]]; platform errors (DOMException) are Error instances with a string message.
function _isErrorObject(v) { return _objToString.call(v) === "[object Error]" || (v instanceof Error && typeof v.message === "string"); }

const MAGIC = 0x54425236;      // appears as "6RBT" on the wire; kept for compatibility
const VERSION = 8;
const HEADER_LEN = 17;         // magic(4) version(1) refCount(4) strCount(4) bufCount(4)
const MAX_BUFFER = 0xFFFFFFFF; // everything on the wire is varint-addressed (32-bit)
const MAX_PREALLOC = 1 << 20;  // header counts above this are not pre-allocated
const ctorSymbol = Symbol.for("__TurboSerial_Ctor");

const _placeholderFn = function () { throw new TurboSerialError("E_FUNCTION", "This function was not serialized"); };

function _setProp(obj, key, value) {
  if (key === "__proto__") Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
  else obj[key] = value;
}

// Nearest built-in type for subclasses and cross-realm objects; undefined if none.
function _classify(value) {
  let p = Object.getPrototypeOf(value);
  while (p !== null) {
    const c = p.constructor;
    if (typeof c === "function") { const t = CTOR_MAP.get(c); if (t !== undefined) return t; }
    p = Object.getPrototypeOf(p);
  }
  if (ArrayBuffer.isView(value)) return TAG_BY_NAME.get(value[Symbol.toStringTag]);
  const name = Object.prototype.toString.call(value).slice(8, -1);
  const check = CROSS_REALM_CHECK[name];
  return check && check(value) ? TAG_BY_NAME.get(name) : undefined;
}

// Write `v` as a varint of exactly `width` bytes at `p` (non-minimal encodings are
// valid input for _rV). Used to patch a count whose final value is <= the reserved one.
function _patchV(buf, p, v, width) {
  for (let i = 0; i < width - 1; i++) { buf[p + i] = (v & 0x7F) | 0x80; v >>>= 7; }
  buf[p + width - 1] = v & 0x7F;
}

// ── TurboSerial ───────────────────────────────────────────────────────
class TurboSerial {
  /**
   * @param {object} [options]
   * @param {boolean|"strings"} [options.deduplication=true]  true: object and string identity are tracked, so shared
   *        references and cycles round-trip. "strings": only repeated strings (keys!) are deduplicated — no per-object
   *        identity map, the fastest mode for tree-shaped data such as record arrays. false: nothing is tracked.
   *        In "strings" and false modes a cycle is reported as E_DEPTH.
   * @param {boolean} [options.shareArrayBuffers=true]  Views over one ArrayBuffer stay views over one buffer.
   * @param {boolean} [options.packArrays=true]  Numeric JS arrays (>= 8 elements) are stored as packed binary.
   * @param {boolean} [options.allowFunction=false]  Functions become throwing placeholders instead of undefined.
   * @param {boolean} [options.preservePropertyDescriptors=false]  Keep non-enumerable/non-writable/non-configurable data
   *        properties and symbol keys of plain objects (slower).
   * @param {boolean} [options.assumePlainObjects=false]  Skip the descriptor scan even when descriptors are preserved.
   * @param {boolean} [options.sortKeys=false]  Deterministic output for plain objects.
   * @param {boolean} [options.strict=false]  Throw (E_UNSUPPORTED) instead of degrading: functions, class instances,
   *        accessors, unknown exotic objects.
   * @param {number}  [options.maxDepth=1024]  Nesting limit on both write and read.
   * @param {number}  [options.memoryPoolSize=65536]  Initial scratch buffer size.
   */
  constructor(options = {}) {
    const o = options;
    const pack = o.packArrays !== undefined ? !!o.packArrays : o.simdOptimization !== false;
    this.options = {
      deduplication: o.deduplication === "strings" ? "strings" : o.deduplication !== false,
      shareArrayBuffers: o.shareArrayBuffers !== false,
      packArrays: pack,
      allowFunction: !!o.allowFunction,
      preservePropertyDescriptors: !!o.preservePropertyDescriptors,
      assumePlainObjects: !!o.assumePlainObjects,
      sortKeys: !!o.sortKeys,
      strict: !!o.strict,
      maxDepth: o.maxDepth > 0 ? o.maxDepth | 0 : 1024,
      memoryPoolSize: o.memoryPoolSize > 0 ? Math.max(o.memoryPoolSize | 0, 1024) : 65536,
    };

    // Hot options as direct fields (monomorphic loads).
    this._dedup        = this.options.deduplication === true;      // object identity
    this._dedupStr     = this.options.deduplication !== false;     // string identity (keys)
    this._shareBufs    = this.options.shareArrayBuffers;
    this._pack         = this.options.packArrays;
    this._allowFn      = this.options.allowFunction;
    this._preserveDescs= this.options.preservePropertyDescriptors;
    this._assumePlain  = this.options.assumePlainObjects;
    this._sortKeys     = this.options.sortKeys;
    this._strict       = this.options.strict;
    this._maxDepth     = this.options.maxDepth;

    // Write state
    this._setBuffer(this.options.memoryPoolSize);
    this.pos = 0;
    this.enc = new TextEncoder();
    this.dec = new TextDecoder("utf-8", { ignoreBOM: true });   // ignoreBOM:true = do NOT strip a leading U+FEFF
    this.refs = new Map();
    this.strings = new Map();
    this.buffers = new Map();
    this._depth = 0;

    // Read state (only populated during deserialize)
    this.buffer = null; this.view = null; this.end = 0; this._ver = 0;
    this._refs = null; this._strs = null; this._bufs = null;
    this._ri = 0; this._si = 0; this._bi = 0;
  }

  _setBuffer(size) {
    this.buf = new Uint8Array(size);
    this.dv = new DataView(this.buf.buffer);
  }

  // Ensure `need` more bytes fit after this.pos.
  _grow(need) {
    const req = this.pos + need;
    if (req <= this.buf.length) return;
    if (req > MAX_BUFFER) fail("E_TOO_LARGE", `Serialized size would exceed ${MAX_BUFFER} bytes`);
    let ns = this.buf.length;
    while (ns < req) ns *= 2;
    if (ns > MAX_BUFFER) ns = MAX_BUFFER;
    const nb = new Uint8Array(ns);
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
    this.dv = new DataView(nb.buffer);
  }

  // ── Public API ────────────────────────────────────────────────────

  serialize(value) {
    try { this._writeAll(value); return this.buf.slice(0, this.pos); }
    finally { this._clearWriteState(); }
  }

  // Zero-copy variant: a view into the internal buffer, valid until the next
  // serialize/serializeView/resetMemory call on this instance.
  serializeView(value) {
    try { this._writeAll(value); return this.buf.subarray(0, this.pos); }
    finally { this._clearWriteState(); }
  }

  deserialize(input) {
    let u8;
    if (ArrayBuffer.isView(input)) {
      u8 = input.constructor === Uint8Array ? input : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    } else if (input instanceof ArrayBuffer || (SAB_CTOR && input instanceof SAB_CTOR)) {
      u8 = new Uint8Array(input);
    } else {
      fail("E_INPUT", "deserialize() expects a Uint8Array, ArrayBuffer or ArrayBufferView");
    }
    const n = u8.byteLength;
    if (n < 5) fail("E_TRUNCATED", "Payload shorter than the TurboSerial header");
    const view = new DataView(u8.buffer, u8.byteOffset, n);
    if (view.getUint32(0, true) !== MAGIC) fail("E_MAGIC", "Invalid TurboSerial data");
    const ver = u8[4];
    let refCount = 0, strCount = 0, bufCount = 0, pos;
    if (ver === 8 || ver === 7) {
      if (n < HEADER_LEN) fail("E_TRUNCATED", "Payload shorter than the TurboSerial header");
      refCount = view.getUint32(5, true);
      strCount = view.getUint32(9, true);
      bufCount = view.getUint32(13, true);
      // Every registered item occupies at least one byte, so this is a free sanity bound.
      if (refCount + strCount + bufCount > n) fail("E_CORRUPT", "Header counts exceed payload size");
      pos = HEADER_LEN;
    } else if (ver === 6) {
      pos = 5;
    } else {
      fail("E_VERSION", `Unsupported TurboSerial format version ${ver}`);
    }
    this.buffer = u8; this.view = view; this.end = n; this.pos = pos; this._ver = ver;
    this._refs = refCount && refCount <= MAX_PREALLOC ? new Array(refCount) : [];
    this._strs = strCount && strCount <= MAX_PREALLOC ? new Array(strCount) : [];
    this._bufs = bufCount && bufCount <= MAX_PREALLOC ? new Array(bufCount) : [];
    this._ri = 0; this._si = 0; this._bi = 0; this._depth = 0;
    try {
      const v = this.readValue();
      if (this.pos !== this.end) fail("E_TRAILING", `${this.end - this.pos} unexpected trailing byte(s)`);
      return v;
    } finally {
      this.buffer = null; this.view = null; this.end = 0;
      this._refs = null; this._strs = null; this._bufs = null;
    }
  }

  resetState() { this._clearWriteState(); this.pos = 0; }

  resetMemory(opts = {}) {
    this._setBuffer(opts.shrink ? this.options.memoryPoolSize : this.buf.length);
    this.pos = 0;
    this._clearWriteState();
    return this;
  }

  _clearWriteState() {
    if (this.refs.size) this.refs.clear();
    if (this.strings.size) this.strings.clear();
    if (this.buffers.size) this.buffers.clear();
    this._depth = 0;
  }

  _writeAll(value) {
    this.pos = HEADER_LEN;
    this._depth = 0;
    this.dv.setUint32(0, MAGIC, true);
    this.buf[4] = VERSION;
    this.writeValue(value);
    this.dv.setUint32(5, this.refs.size, true);
    this.dv.setUint32(9, this.strings.size, true);
    this.dv.setUint32(13, this.buffers.size, true);
  }

  // ── Write: varint (self-growing) ──────────────────────────────────

  _wV(v) {
    if (!(v <= 0xFFFFFFFF && v >= 0)) fail("E_TOO_LARGE", `Value ${v} does not fit a 32-bit varint`);
    v = v >>> 0;
    if (this.pos + 5 > this.buf.length) this._grow(5);
    const b = this.buf;
    let p = this.pos;
    if (v < 0x80) { b[p] = v; this.pos = p + 1; return; }
    if (v < 0x4000) { b[p] = (v & 0x7F) | 0x80; b[p + 1] = v >>> 7; this.pos = p + 2; return; }
    while (v >= 0x80) { b[p++] = (v & 0x7F) | 0x80; v >>>= 7; }
    b[p++] = v;
    this.pos = p;
  }

  // ── Write: main dispatch ──────────────────────────────────────────

  writeValue(value) {
    switch (typeof value) {
      case "string": this._wStrDedup(value); return;
      case "number": this._wNum(value); return;
      case "boolean": this._grow(1); this.buf[this.pos++] = value ? T.TRUE : T.FALSE; return;
      case "undefined": this._grow(1); this.buf[this.pos++] = T.UNDEFINED; return;
      case "bigint": this._wBigInt(value); return;
      case "symbol": this._wSymbol(value); return;
      case "function":
        if (this._strict) fail("E_UNSUPPORTED", "Functions cannot be serialized (strict mode)");
        this._grow(1); this.buf[this.pos++] = this._allowFn ? T.FUNCTION_PLACEHOLDER : T.UNDEFINED; return;
    }
    if (value === null) { this._grow(1); this.buf[this.pos++] = T.NULL; return; }

    // Object path. The registration rule must match the reader's slot rule exactly:
    // every object *tag* gets a slot; REFERENCE / BUFFER_REF do not.
    if (this._dedup) {
      const rid = this.refs.get(value);
      if (rid !== undefined) { this._grow(6); this.buf[this.pos++] = T.REFERENCE; this._wV(rid); return; }
    }
    if (this._shareBufs) {
      const c = value.constructor;
      if (c === ArrayBuffer || (SAB_CTOR !== null && c === SAB_CTOR)) {
        const bid = this.buffers.get(value);
        if (bid !== undefined) { this._grow(6); this.buf[this.pos++] = T.BUFFER_REF; this._wV(bid); return; }
      }
    }
    if (this._dedup) this.refs.set(value, this.refs.size);
    if (++this._depth > this._maxDepth) {
      fail("E_DEPTH", `Nesting deeper than maxDepth (${this._maxDepth}): cyclic input without object deduplication, or raise maxDepth`);
    }
    this._wObj(value);
    this._depth--;
  }

  _wSymbol(value) {
    this._grow(1);
    const key = Symbol.keyFor(value);
    if (key !== undefined) { this.buf[this.pos++] = T.SYMBOL_GLOBAL; this._wStrDedup(key); return; }
    const wk = WELLKNOWN_SYMBOLS.get(value);
    if (wk !== undefined) { this.buf[this.pos++] = T.SYMBOL_WELLKNOWN; this._wStrDedup(wk); return; }
    if (value.description === undefined) { this.buf[this.pos++] = T.SYMBOL_NO_DESC; return; }
    this.buf[this.pos++] = T.SYMBOL; this._wStrDedup(value.description);
  }

  // ── Write: string with dedup ──────────────────────────────────────

  _wStrDedup(value) {
    if (this._dedupStr && value.length > 3) {
      const sid = this.strings.get(value);
      if (sid !== undefined) { this._grow(6); this.buf[this.pos++] = T.STRING_REF; this._wV(sid); return; }
      this.strings.set(value, this.strings.size);
    }
    this._wStr(value);
  }

  // ── Write: numbers ────────────────────────────────────────────────

  _wNum(v) {
    // Fast path 0..127 (rejects NaN, negatives, fractions and -0; divides only for zero).
    if (v >= 0 && v < 128 && (v | 0) === v && (v !== 0 || 1 / v > 0)) {
      this._grow(2);
      const p = this.pos;
      this.buf[p] = T.INT8; this.buf[p + 1] = v; this.pos = p + 2;
      return;
    }
    this._grow(10);
    const b = this.buf, dv = this.dv, p = this.pos;
    if (v !== v) { b[p] = T.NAN; this.pos = p + 1; return; }
    if (v === Infinity) { b[p] = T.INFINITY; this.pos = p + 1; return; }
    if (v === -Infinity) { b[p] = T.NEG_INFINITY; this.pos = p + 1; return; }
    if (v === 0) { b[p] = T.NEG_ZERO; this.pos = p + 1; return; }      // +0 took the fast path
    const iv = v | 0;
    if (v === iv) {
      if (iv >= -0x80 && iv <= 0x7F) { b[p] = T.INT8; b[p + 1] = iv & 0xFF; this.pos = p + 2; }
      else if (iv >= -0x8000 && iv <= 0x7FFF) { b[p] = T.INT16; dv.setInt16(p + 1, iv, true); this.pos = p + 3; }
      else { b[p] = T.INT32; dv.setInt32(p + 1, iv, true); this.pos = p + 5; }
      return;
    }
    if (v === (v >>> 0)) { b[p] = T.UINT32; dv.setUint32(p + 1, v, true); this.pos = p + 5; return; }
    if (Math.fround(v) === v) { b[p] = T.FLOAT32; dv.setFloat32(p + 1, v, true); this.pos = p + 5; return; }
    if (v >= -0x800000000000 && v < 0x800000000000 && Number.isInteger(v)) {
      const hi = Math.floor(v / 4294967296);
      b[p] = T.INT48; dv.setUint32(p + 1, v - hi * 4294967296, true); dv.setInt16(p + 5, hi, true); this.pos = p + 7;
      return;
    }
    b[p] = T.FLOAT64; dv.setFloat64(p + 1, v, true); this.pos = p + 9;
  }

  // ── Write: bigint ─────────────────────────────────────────────────

  _wBigInt(v) {
    this._grow(10);
    const neg = v < 0n, abs = neg ? -v : v;
    if (abs <= 0x7FFFFFFFFFFFFFFFn) {
      this.buf[this.pos++] = neg ? T.BIGINT_NEG_SMALL : T.BIGINT_POS_SMALL;
      this.dv.setBigInt64(this.pos, v, true);
      this.pos += 8;
      return;
    }
    this.buf[this.pos++] = neg ? T.BIGINT_NEG_LARGE : T.BIGINT_POS_LARGE;
    const byteCount = (abs.toString(16).length + 1) >> 1;   // one O(n) native pass
    this._wV(byteCount);
    this._grow(byteCount + 8);                              // +8: the tail chunk is written as a full u64
    const start = this.pos, dv = this.dv;
    let t = abs, p = start;
    const chunks = (byteCount + 7) >> 3;
    for (let i = 0; i < chunks; i++) { dv.setBigUint64(p, BigInt.asUintN(64, t), true); t >>= 64n; p += 8; }
    this.pos = start + byteCount;
  }

  // ── Write: strings ────────────────────────────────────────────────

  _wStr(value) {
    const len = value.length;
    if (len === 0) { this._grow(1); this.buf[this.pos++] = T.STRING_EMPTY; return; }

    if (len > 64 && value.charCodeAt(0) === 0x64 && value.charCodeAt(1) === 0x61 &&
        value.charCodeAt(2) === 0x74 && value.charCodeAt(3) === 0x61 && value.charCodeAt(4) === 0x3A &&
        this._wDataUri(value, len)) return;

    if (len < 128) {
      // Optimistic single-pass ASCII copy straight into place.
      this._grow(len + 2);
      let b = this.buf;
      const p = this.pos, d = p + 2;
      let i = 0;
      for (; i < len; i++) { const c = value.charCodeAt(i); if (c > 0x7F) break; b[d + i] = c; }
      if (i === len) {
        b[p] = len < 16 ? T.STRING_ASCII_TINY : T.STRING_ASCII_SHORT; b[p + 1] = len;
        this.pos = d + len;
        return;
      }
      if (!_isWellFormed(value)) { this._wUtf16(value, len); return; }
      const maxBytes = len * 3;
      this._grow(maxBytes + 7);
      b = this.buf;
      const bl = this.enc.encodeInto(value, b.subarray(d, d + maxBytes)).written;
      if (bl < 256) {
        b[p] = bl < 16 ? T.STRING_UTF8_TINY : T.STRING_UTF8_SHORT; b[p + 1] = bl;
        this.pos = d + bl;
        return;
      }
      // 256..383 bytes: tag + 2-byte varint; shift the data right by one.
      b.copyWithin(d + 1, d, d + bl);
      b[p] = T.STRING_UTF8_LONG;
      this.pos = p + 1; this._wV(bl);
      this.pos = d + 1 + bl;
      return;
    }

    // Long path. Reserve len+8 (ASCII is the common case) and extend only if needed —
    // no 3x reservation and no whole-string memmove for strings >= 1024 chars.
    if (!_isWellFormed(value)) { this._wUtf16(value, len); return; }
    this._grow(len + 8);
    const p = this.pos, d = p + 6;
    const r = this.enc.encodeInto(value, this.buf.subarray(d));
    let bl = r.written;
    if (r.read < len) {
      this.pos = d + bl;                       // _grow only preserves [0, pos): protect what is encoded so far
      this._grow((len - r.read) * 3);
      this.pos = p;
      bl += this.enc.encodeInto(value.slice(r.read), this.buf.subarray(d + bl)).written;
    }
    const b = this.buf, ascii = bl === len;
    if (len >= 1024) {
      b[p] = ascii ? T.STRING_ASCII_LONG : T.STRING_UTF8_LONG;
      _patchV(b, p + 1, bl, 5);            // fixed 6-byte header, data already in place
      this.pos = d + bl;
      return;
    }
    let hp = p;
    if (bl < 256) { b[hp++] = ascii ? T.STRING_ASCII_SHORT : T.STRING_UTF8_SHORT; b[hp++] = bl; }
    else { b[hp++] = ascii ? T.STRING_ASCII_LONG : T.STRING_UTF8_LONG; this.pos = hp; this._wV(bl); hp = this.pos; }
    b.copyWithin(hp, d, d + bl);
    this.pos = hp + bl;
  }

  // UTF-16LE for strings that contain lone surrogates (UTF-8 cannot represent them).
  _wUtf16(value, len) {
    this._grow(6 + len * 2);
    this.buf[this.pos++] = T.STRING_UTF16;
    this._wV(len);
    const b = this.buf;
    let p = this.pos;
    for (let i = 0; i < len; i++) { const c = value.charCodeAt(i); b[p++] = c & 0xFF; b[p++] = c >>> 8; }
    this.pos = p;
  }

  // data:<mime>;base64,<payload> -> [tag][varint headerLen][header ASCII][varint binLen][bytes]
  _wDataUri(value, len) {
    const m = value.indexOf(";base64,", 5);
    if (m <= 5) return false;
    const ps = m + 8;
    if (len - ps < _DATA_URI_MIN_PAYLOAD) return false;
    for (let i = 5; i < m; i++) if (value.charCodeAt(i) > 0x7F) return false;   // header must be ASCII
    const bin = _b64DecodedLen(value, ps, len);
    if (bin < 0) return false;
    this._grow(12 + ps + bin);
    this.buf[this.pos++] = T.STRING_DATA_URI_B64;
    this._wV(ps);
    const b = this.buf;
    let p = this.pos;
    for (let i = 0; i < ps; i++) b[p + i] = value.charCodeAt(i);
    this.pos = p + ps;
    this._wV(bin);
    this.pos += _b64DecodeInto(value, ps, len, this.buf, this.pos);
    return true;
  }

  // ── Write: objects (dispatch) ─────────────────────────────────────

  _wObj(value) {
    if (Array.isArray(value)) { this._wArr(value); return; }
    const ctor = value.constructor;
    if (ctor === Object) {
      if (!this._allowFn && !(this._preserveDescs && !this._assumePlain)) this._wFastPlainObj(value);
      else this._wPlainObj(value);
      return;
    }
    let t = CTOR_MAP.get(ctor);
    const exact = t !== undefined;
    if (!exact) t = _classify(value);
    // `constructor` is ordinary data (spoofable by a key or an unusual prototype), so every
    // type-specific writer is gated on a brand check of the internal slot before it commits.
    if (t !== undefined) {
      const g = t & 0xF0;
      if (g === 0x60) {
        if (ArrayBuffer.isView(value)) { this._wTypedArr(value, t); return; }
      } else if (g === 0xA0) {
        if (_isErrorObject(value)) { this._wError(value, t, !exact); return; }
      } else if (t === T.DATE) {
        const time = _dateValue(value);
        if (time !== undefined) {
          this._grow(9);
          if (time !== time) { this.buf[this.pos++] = T.DATE_INVALID; }
          else { this.buf[this.pos++] = T.DATE; this.dv.setFloat64(this.pos, time, true); this.pos += 8; }
          return;
        }
      } else if (t === T.REGEXP) {
        let src, flags;
        try { src = value.source; flags = value.flags; } catch (e) { src = undefined; }
        if (typeof src === "string" && typeof flags === "string") {
          this._grow(1); this.buf[this.pos++] = T.REGEXP;
          this._wStrDedup(src); this._wStrDedup(flags);
          return;
        }
      } else if (t === T.MAP) {
        if (_isMap(value)) {
          this._grow(1); this.buf[this.pos++] = T.MAP; this._wV(value.size);
          for (const [k, v] of value) { this.writeValue(k); this.writeValue(v); }
          return;
        }
      } else if (t === T.SET) {
        if (_isSet(value)) {
          this._grow(1); this.buf[this.pos++] = T.SET; this._wV(value.size);
          for (const item of value) this.writeValue(item);
          return;
        }
      } else if (t === T.ARRAYBUFFER || t === T.SHAREDARRAYBUFFER) {
        const n = _bufferLength(value, t);
        if (n !== undefined) {
          this._grow(1); this.buf[this.pos++] = t; this._wV(n);
          this._grow(n);
          this.buf.set(new Uint8Array(value), this.pos);
          this.pos += n;
          if (this._shareBufs) this.buffers.set(value, this.buffers.size);
          return;
        }
      }
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) {
      fail("E_UNSUPPORTED", "Blob/File cannot be serialized synchronously; serialize `await blob.arrayBuffer()` instead");
    }
    this._wPlainObj(value);
  }

  // ── Write: arrays ─────────────────────────────────────────────────

  _wArr(arr) {
    const len = arr.length;
    if (len === 0) { this._grow(1); this.buf[this.pos++] = T.ARRAY_EMPTY; return; }
    // Holes read as undefined, so only arrays containing undefined can be sparse.
    if (arr.includes(undefined)) {
      for (let i = 0; i < len; i++) {
        if (arr[i] === undefined && !(i in arr)) { this._wSparseArr(arr, len); return; }
      }
    }
    if (this._pack && len >= 8 && typeof arr[0] === "number" && this._wPackedArr(arr, len)) return;
    this._grow(1); this.buf[this.pos++] = T.ARRAY_DENSE; this._wV(len);
    for (let i = 0; i < len; i++) this.writeValue(arr[i]);
  }

  _wSparseArr(arr, len) {
    // Object.keys on a sparse array is proportional to the entries present, not to length.
    const keys = Object.keys(arr), idx = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], n = +k;
      if (n >= 0 && n < len && Number.isInteger(n) && String(n) === k) idx.push(n);
    }
    idx.sort((a, b) => a - b);
    this._grow(1); this.buf[this.pos++] = T.ARRAY_SPARSE; this._wV(len); this._wV(idx.length);
    for (let i = 0; i < idx.length; i++) { this._wV(idx[i]); this.writeValue(arr[idx[i]]); }
  }

  // Single scan; returns false (nothing written) if any element is not a number.
  _wPackedArr(arr, len) {
    let allInt = true, canF32 = true, min = 0, max = 0;
    for (let i = 0; i < len; i++) {
      const v = arr[i];
      if (typeof v !== "number") return false;
      if (allInt) {
        if (v !== (v | 0) || (v === 0 && 1 / v < 0)) allInt = false;
        else if (v < min) min = v;
        else if (v > max) max = v;
      }
      if (canF32 && Math.fround(v) !== v) canF32 = false;
    }
    let type;
    if (allInt) type = (min >= -0x80 && max <= 0x7F) ? T.ARRAY_PACKED_I8 : (min >= -0x8000 && max <= 0x7FFF) ? T.ARRAY_PACKED_I16 : T.ARRAY_PACKED_I32;
    else type = canF32 ? T.ARRAY_PACKED_F32 : T.ARRAY_PACKED_F64;
    const es = BPE[type], tb = len * es;
    this._grow(6 + tb);
    this.buf[this.pos++] = type;
    this._wV(len);
    const b = this.buf, dv = this.dv, p = this.pos;
    // Per-element DataView writes are inlined by V8 and beat a typed-array bulk copy at every size.
    switch (type) {
      case T.ARRAY_PACKED_I8:  for (let i = 0; i < len; i++) b[p + i] = arr[i]; break;
      case T.ARRAY_PACKED_I16: for (let i = 0; i < len; i++) dv.setInt16(p + 2 * i, arr[i], true); break;
      case T.ARRAY_PACKED_I32: for (let i = 0; i < len; i++) dv.setInt32(p + 4 * i, arr[i], true); break;
      case T.ARRAY_PACKED_F32: for (let i = 0; i < len; i++) dv.setFloat32(p + 4 * i, arr[i], true); break;
      case T.ARRAY_PACKED_F64: for (let i = 0; i < len; i++) dv.setFloat64(p + 8 * i, arr[i], true); break;
    }
    this.pos = p + tb;
    return true;
  }

  // ── Write: typed arrays / DataView ────────────────────────────────
  // [tag][flag][varint byteOffset][varint length][bytes]     flag 0: whole buffer, registered
  // [tag][1][varint bufId][varint byteOffset][varint length]  flag 1: view over an already-emitted buffer
  //                                                          flag 2: a slice; not registered (independent copy on read)
  _wTypedArr(arr, type) {
    const isDV = type === T.DATAVIEW;
    const tb = arr.byteLength, len = isDV ? tb : arr.length;
    const buffer = arr.buffer;
    this._grow(2);
    this.buf[this.pos++] = type;
    if (this._shareBufs) {
      const bid = this.buffers.get(buffer);
      if (bid !== undefined) {
        this.buf[this.pos++] = 1;
        this._wV(bid); this._wV(arr.byteOffset); this._wV(len);
        return;
      }
      if (arr.byteOffset === 0 && tb === buffer.byteLength) { this.buffers.set(buffer, this.buffers.size); this.buf[this.pos++] = 0; }
      else this.buf[this.pos++] = 2;
    } else {
      this.buf[this.pos++] = 2;
    }
    this._wV(arr.byteOffset); this._wV(len);
    this._grow(tb);
    const es = BPE[type];
    if (LE || es === 1 || isDV) {
      this.buf.set(new Uint8Array(buffer, arr.byteOffset, tb), this.pos);
    } else {
      const dv = this.dv, p = this.pos;
      switch (type) {
        case T.UINT16ARRAY: case T.INT16ARRAY: for (let i = 0; i < len; i++) dv.setUint16(p + 2 * i, arr[i], true); break;
        case T.UINT32ARRAY: case T.INT32ARRAY: for (let i = 0; i < len; i++) dv.setUint32(p + 4 * i, arr[i], true); break;
        case T.FLOAT32ARRAY: for (let i = 0; i < len; i++) dv.setFloat32(p + 4 * i, arr[i], true); break;
        case T.FLOAT64ARRAY: for (let i = 0; i < len; i++) dv.setFloat64(p + 8 * i, arr[i], true); break;
        case T.BIGINT64ARRAY: case T.BIGUINT64ARRAY: for (let i = 0; i < len; i++) dv.setBigUint64(p + 8 * i, BigInt.asUintN(64, arr[i]), true); break;
      }
    }
    this.pos += tb;
  }

  // ── Write: errors (v8 layout) ─────────────────────────────────────
  // [tag]                      built-in class, or
  // [CUSTOM_ERROR][baseTag][name]
  // [message][stack]
  // AggregateError: [varint n][errors...]
  // [flags: bit0 = has cause][cause?]
  // [varint propCount][key, value]*   own enumerable props except message/stack/cause
  _wError(value, base, custom) {
    this._grow(2);
    if (custom) { this.buf[this.pos++] = T.CUSTOM_ERROR; this.buf[this.pos++] = base; this._wStrDedup(String(value.name)); }
    else { this.buf[this.pos++] = base; }
    const msg = value.message, stack = value.stack;
    this._wStrDedup(typeof msg === "string" ? msg : msg === undefined ? "" : String(msg));
    this._wStrDedup(typeof stack === "string" ? stack : "");
    if (base === T.AGGREGATE_ERROR) {
      const errs = Array.isArray(value.errors) ? value.errors : [];
      this._wV(errs.length);
      for (let i = 0; i < errs.length; i++) this.writeValue(errs[i]);
    }
    const hasCause = "cause" in value;
    this._grow(1); this.buf[this.pos++] = hasCause ? 1 : 0;
    if (hasCause) this.writeValue(value.cause);
    const keys = Object.keys(value).filter((k) => k !== "message" && k !== "stack" && k !== "cause");
    this._wProps(value, keys);
  }

  // ── Write: plain objects ──────────────────────────────────────────

  // Writes [varint count][key value]* for the given string keys, skipping function
  // values unless allowFunction. The count is patched in place if anything was skipped.
  _wProps(obj, keys) {
    const n = keys.length;
    const cp = this.pos;
    this._wV(n);
    const cw = this.pos - cp;
    let written = 0;
    for (let i = 0; i < n; i++) {
      const k = keys[i], v = obj[k];
      if (typeof v === "function" && !this._allowFn) {
        if (this._strict) fail("E_UNSUPPORTED", `Property "${k}" is a function (strict mode)`);
        continue;
      }
      this._wStrDedup(k);
      this.writeValue(v);
      written++;
    }
    if (written !== n) _patchV(this.buf, cp, written, cw);
  }

  _wFastPlainObj(obj) {
    const keys = Object.keys(obj);
    if (keys.length === 0) { this._grow(1); this.buf[this.pos++] = T.OBJECT_EMPTY; return; }
    if (this._sortKeys) keys.sort();
    this._grow(1); this.buf[this.pos++] = T.OBJECT_LITERAL;
    this._wProps(obj, keys);
  }

  _wPlainObj(obj) {
    const proto = Object.getPrototypeOf(obj), ctor = obj.constructor;
    const isPlain = ctor === Object || proto === Object.prototype || proto === null ||
      (Object.getPrototypeOf(proto) === null && typeof ctor === "function" && ctor.name === "Object");  // cross-realm
    if (!isPlain) {
      if (this._strict) fail("E_UNSUPPORTED", `Cannot serialize an instance of ${(typeof ctor === "function" && ctor.name) || "an unknown class"} (strict mode)`);
      this._wConstructorObj(obj);
      return;
    }
    if (this._preserveDescs && !this._assumePlain) {
      const names = Object.getOwnPropertyNames(obj), syms = Object.getOwnPropertySymbols(obj);
      let complex = syms.length > 0;
      if (!complex) {
        for (let i = 0; i < names.length; i++) {
          const d = Object.getOwnPropertyDescriptor(obj, names[i]);
          if (d.get || d.set || !d.enumerable || !d.writable || !d.configurable) { complex = true; break; }
        }
      }
      if (complex) { this._wDescriptorObj(obj, syms.length ? names.concat(syms) : names); return; }
    }
    this._wFastPlainObj(obj);
  }

  // [tag][varint count]([key][flags][value])*   flags: 1 enumerable, 2 writable, 4 configurable
  _wDescriptorObj(obj, allKeys) {
    this._grow(1); this.buf[this.pos++] = T.OBJECT_WITH_DESCRIPTORS;
    const cp = this.pos;
    this._wV(allKeys.length);
    const cw = this.pos - cp;
    let written = 0;
    for (let i = 0; i < allKeys.length; i++) {
      const k = allKeys[i];
      const d = Object.getOwnPropertyDescriptor(obj, k);
      if (!d) continue;
      if (d.get || d.set) {
        if (this._strict) fail("E_UNSUPPORTED", `Property ${String(k)} is an accessor (strict mode)`);
        continue;
      }
      if (typeof d.value === "function" && !this._allowFn) {
        if (this._strict) fail("E_UNSUPPORTED", `Property ${String(k)} is a function (strict mode)`);
        continue;
      }
      this.writeValue(k);
      this._grow(1);
      this.buf[this.pos++] = (d.enumerable ? 1 : 0) | (d.writable ? 2 : 0) | (d.configurable ? 4 : 0);
      this.writeValue(d.value);
      written++;
    }
    if (written !== allKeys.length) _patchV(this.buf, cp, written, cw);
  }

  // Class instances: [tag][ctor name][varint count][key value]*. Read back as a plain
  // object carrying the name under ctorSymbol; restoring the prototype is the caller's job.
  _wConstructorObj(obj) {
    this._grow(1); this.buf[this.pos++] = T.OBJECT_CONSTRUCTOR;
    const ctor = obj.constructor;
    this._wStrDedup(typeof ctor === "function" && typeof ctor.name === "string" ? ctor.name : "");
    const keys = Object.keys(obj);
    if (this._sortKeys) keys.sort();
    this._wProps(obj, keys);
  }

  // ══════════════════════════════════════════════════════════════════
  // ── DESERIALIZATION ───────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════

  _need(n) { if (this.pos + n > this.end) fail("E_TRUNCATED", `Unexpected end of data at offset ${this.pos}`); }
  _corrupt(what) { fail("E_CORRUPT", `${what} at offset ${this.pos}`); }
  _enter() { if (++this._depth > this._maxDepth) fail("E_DEPTH", `Nesting deeper than maxDepth (${this._maxDepth})`); }

  readValue() {
    if (this.pos >= this.end) fail("E_TRUNCATED", `Unexpected end of data at offset ${this.pos}`);
    const type = this.buffer[this.pos++];
    switch (type >> 4) {                     // dense 0..15: compiled to a jump table
      case 0x0:
        if (type === T.NULL) return null;
        if (type === T.UNDEFINED) return undefined;
        if (type === T.FALSE) return false;
        if (type === T.TRUE) return true;
        break;
      case 0x1: return this._rNum(type);
      case 0x2: return this._rBigInt(type);
      case 0x3: {
        if (type !== T.STRING_REF) return this._rStr(type);
        const id = this._rV();
        if (id >= this._si) this._corrupt(`Bad string reference #${id}`);
        return this._strs[id];
      }
      case 0x4: {
        const slot = this._ri++;
        if (type >= T.ARRAY_PACKED_I8 && type <= T.ARRAY_PACKED_F64) {   // no children: decode, then register
          const packed = this._rPacked(type);
          this._refs[slot] = packed;
          return packed;
        }
        const arr = [];
        this._refs[slot] = arr;              // register BEFORE filling: cycles resolve
        this._enter(); this._rFillArr(arr, type); this._depth--;
        return arr;
      }
      case 0x5: {
        const slot = this._ri++;
        const obj = {};
        this._refs[slot] = obj;
        this._enter(); this._rFillObj(obj, type); this._depth--;
        return obj;
      }
      case 0x6: {
        const slot = this._ri++;
        const v = this._rTypedArr(type);
        this._refs[slot] = v;
        return v;
      }
      case 0x7: {
        if (type === T.BUFFER_REF) {
          const id = this._rV();
          if (id >= this._bi) this._corrupt(`Bad buffer reference #${id}`);
          return this._bufs[id];
        }
        if (type !== T.ARRAYBUFFER && type !== T.SHAREDARRAYBUFFER) break;
        const slot = this._ri++;
        const v = this._rArrayBuf(type);
        this._refs[slot] = v;
        this._bufs[this._bi++] = v;
        return v;
      }
      case 0x8: {
        if (type !== T.MAP && type !== T.SET) break;
        const slot = this._ri++;
        const col = type === T.MAP ? new Map() : new Set();
        this._refs[slot] = col;
        this._enter();
        const sz = this._rV();
        if (type === T.MAP) for (let i = 0; i < sz; i++) { const k = this.readValue(); col.set(k, this.readValue()); }
        else for (let i = 0; i < sz; i++) col.add(this.readValue());
        this._depth--;
        return col;
      }
      case 0x9: {
        if (type !== T.DATE && type !== T.DATE_INVALID) break;
        const slot = this._ri++;
        let d;
        if (type === T.DATE_INVALID) d = new Date(NaN);
        else { this._need(8); d = new Date(this.view.getFloat64(this.pos, true)); this.pos += 8; }
        this._refs[slot] = d;
        return d;
      }
      case 0xA: {
        const slot = this._ri++;
        this._enter();
        const err = this._ver >= 8 ? this._rError(type, slot) : this._rErrorLegacy(type, slot);
        this._depth--;
        return err;
      }
      case 0xB: {
        if (type !== T.REGEXP) break;
        const slot = this._ri++;
        const src = this.readValue(), flags = this.readValue();
        if (typeof src !== "string" || typeof flags !== "string") this._corrupt("Bad RegExp");
        let re;
        try { re = new RegExp(src, flags); } catch (e) { this._corrupt("Bad RegExp"); }
        this._refs[slot] = re;
        return re;
      }
      case 0xC: {                             // legacy Blob/File placeholder (v6/v7 only)
        if (type !== T.BLOB && type !== T.FILE) break;
        const slot = this._ri++;
        this._rV(); this._rV();
        const v = { _type: "Binary" };
        this._refs[slot] = v;
        return v;
      }
      case 0xD: {
        if (type !== T.REFERENCE && type !== T.CIRCULAR_REF) break;
        const id = this._rV();
        if (id >= this._ri) this._corrupt(`Bad object reference #${id}`);
        return this._refs[id];
      }
      case 0xE: return this._rSpecial(type);
      case 0xF:
        if (type === T.FUNCTION_PLACEHOLDER) return this._allowFn ? _placeholderFn : undefined;
        break;
    }
    this.pos--;
    this._corrupt(`Unknown type tag 0x${type.toString(16)}`);
  }

  // ── Read: varint ──────────────────────────────────────────────────

  _rV() {
    const b = this.buffer;
    let p = this.pos, byte = b[p++];
    if (!(byte & 0x80)) { if (p > this.end) fail("E_TRUNCATED", "Unexpected end of data"); this.pos = p; return byte; }
    let val = byte & 0x7F, shift = 7;
    do {
      if (shift > 28) this._corrupt("Varint too long");
      byte = b[p++];
      val |= (byte & 0x7F) << shift;
      shift += 7;
    } while (byte & 0x80);
    if (p > this.end) fail("E_TRUNCATED", "Unexpected end of data");
    this.pos = p;
    return val >>> 0;
  }

  // Keys are strings (or symbols in descriptor objects); a narrower dispatch than readValue.
  _rKey() {
    if (this.pos >= this.end) fail("E_TRUNCATED", "Unexpected end of data");
    const type = this.buffer[this.pos++];
    const g = type & 0xF0;
    if (g === 0x30) {
      if (type !== T.STRING_REF) return this._rStr(type);
      const id = this._rV();
      if (id >= this._si) this._corrupt(`Bad string reference #${id}`);
      return this._strs[id];
    }
    if (g === 0xE0) return this._rSpecial(type);
    this.pos--;
    this._corrupt(`Expected a property key, got tag 0x${type.toString(16)}`);
  }

  // ── Read: containers ──────────────────────────────────────────────

  _rFillArr(arr, type) {
    switch (type) {
      case T.ARRAY_EMPTY: return;
      case T.ARRAY_DENSE: { const n = this._rV(); for (let i = 0; i < n; i++) arr[i] = this.readValue(); return; }
      case T.ARRAY_SPARSE: {
        const len = this._rV(), c = this._rV();
        if (c > len) this._corrupt("Sparse array has more entries than length");
        arr.length = len;
        for (let i = 0; i < c; i++) {
          const idx = this._rV();
          if (idx >= len) this._corrupt("Sparse array index out of range");
          arr[idx] = this.readValue();
        }
        return;
      }
    }
    this.pos--;
    this._corrupt(`Unknown array tag 0x${type.toString(16)}`);
  }

  _rPacked(type) {
    const n = this._rV(), es = BPE[type], tb = n * es;
    this._need(tb);                                   // bounds n by the payload before allocating
    const arr = new Array(n), b = this.buffer, dv = this.view, p = this.pos;
    switch (type) {
      case T.ARRAY_PACKED_I8:  for (let i = 0; i < n; i++) arr[i] = (b[p + i] << 24) >> 24; break;
      case T.ARRAY_PACKED_I16: for (let i = 0; i < n; i++) arr[i] = dv.getInt16(p + 2 * i, true); break;
      case T.ARRAY_PACKED_I32: for (let i = 0; i < n; i++) arr[i] = dv.getInt32(p + 4 * i, true); break;
      case T.ARRAY_PACKED_F32: for (let i = 0; i < n; i++) arr[i] = dv.getFloat32(p + 4 * i, true); break;
      case T.ARRAY_PACKED_F64: for (let i = 0; i < n; i++) arr[i] = dv.getFloat64(p + 8 * i, true); break;
    }
    this.pos = p + tb;
    return arr;
  }

  _rFillObj(obj, type) {
    switch (type) {
      case T.OBJECT_EMPTY: return;
      case T.OBJECT_LITERAL: case T.OBJECT_PLAIN: {
        const n = this._rV();
        for (let i = 0; i < n; i++) { const k = this._rKey(); _setProp(obj, k, this.readValue()); }
        return;
      }
      case T.OBJECT_WITH_DESCRIPTORS: {
        const n = this._rV();
        for (let i = 0; i < n; i++) {
          const key = this._rKey();
          this._need(1);
          const flags = this.buffer[this.pos++];
          if (flags & 24) {                  // legacy accessor entries: values were placeholders; skip
            if (flags & 8) this.readValue();
            if (flags & 16) this.readValue();
            continue;
          }
          const value = this.readValue();
          Object.defineProperty(obj, key, { value, enumerable: !!(flags & 1), writable: !!(flags & 2), configurable: !!(flags & 4) });
        }
        return;
      }
      case T.OBJECT_WITH_METHODS: {          // legacy (v6/v7); never written by v8
        const n = this._rV();
        for (let i = 0; i < n; i++) {
          const key = this._rKey();
          this._need(1);
          const isFunc = this.buffer[this.pos++];
          if (!isFunc) { _setProp(obj, key, this.readValue()); continue; }
          if (this.pos < this.end && this.buffer[this.pos] === T.FUNCTION_PLACEHOLDER) this.pos++;
          else { this.readValue(); this.readValue(); }   // legacy [source][name]: read and discard, never evaluated
          _setProp(obj, key, this._allowFn ? _placeholderFn : undefined);
        }
        return;
      }
      case T.OBJECT_CONSTRUCTOR: {
        const name = this.readValue();
        if (typeof name !== "string") this._corrupt("Bad constructor name");
        const n = this._rV();
        for (let i = 0; i < n; i++) { const k = this._rKey(); _setProp(obj, k, this.readValue()); }
        obj[ctorSymbol] = name;
        return;
      }
    }
    this.pos--;
    this._corrupt(`Unknown object tag 0x${type.toString(16)}`);
  }

  // ── Read: numbers ─────────────────────────────────────────────────

  _rNum(type) {
    const p = this.pos, dv = this.view;
    switch (type) {
      case T.INT8: this._need(1); this.pos = p + 1; return (this.buffer[p] << 24) >> 24;
      case T.INT16: this._need(2); this.pos = p + 2; return dv.getInt16(p, true);
      case T.INT32: this._need(4); this.pos = p + 4; return dv.getInt32(p, true);
      case T.UINT32: this._need(4); this.pos = p + 4; return dv.getUint32(p, true);
      case T.FLOAT32: this._need(4); this.pos = p + 4; return dv.getFloat32(p, true);
      case T.FLOAT64: this._need(8); this.pos = p + 8; return dv.getFloat64(p, true);
      case T.INT48: this._need(6); this.pos = p + 6; return dv.getInt16(p + 4, true) * 4294967296 + dv.getUint32(p, true);
      case T.NAN: return NaN;
      case T.INFINITY: return Infinity;
      case T.NEG_INFINITY: return -Infinity;
      case T.NEG_ZERO: return -0;
    }
    this.pos--;
    this._corrupt(`Unknown number tag 0x${type.toString(16)}`);
  }

  // ── Read: bigint ──────────────────────────────────────────────────

  _rBigInt(type) {
    if (type === T.BIGINT_POS_SMALL || type === T.BIGINT_NEG_SMALL) {
      this._need(8);
      const v = this.view.getBigInt64(this.pos, true); this.pos += 8; return v;
    }
    if (type !== T.BIGINT_POS_LARGE && type !== T.BIGINT_NEG_LARGE) { this.pos--; this._corrupt("Unknown bigint tag"); }
    const neg = type === T.BIGINT_NEG_LARGE;
    const n = this._rV();
    this._need(n);
    const b = this.buffer, p = this.pos, full = n >> 3, tail = n & 7;
    let v = 0n;
    if (tail) for (let i = tail - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[p + full * 8 + i]);
    for (let c = full - 1; c >= 0; c--) v = (v << 64n) | this.view.getBigUint64(p + c * 8, true);
    this.pos = p + n;
    return neg ? -v : v;
  }

  // ── Read: strings ─────────────────────────────────────────────────

  _rStr(type) {
    if (type === T.STRING_EMPTY) return "";
    const b = this.buffer;
    let str;
    if (type === T.STRING_DATA_URI_B64) {
      const hl = this._rV(); this._need(hl);
      const header = _asciiStr(b, this.pos, hl, this.dec); this.pos += hl;
      const bl = this._rV(); this._need(bl);
      str = header + _b64EncodeFrom(b, this.pos, bl); this.pos += bl;
    } else if (type === T.STRING_UTF16) {
      const n = this._rV(); this._need(n * 2);
      str = _utf16Str(b, this.pos, n); this.pos += n * 2;
    } else {
      let len;
      switch (type) {
        case T.STRING_ASCII_TINY: case T.STRING_ASCII_SHORT: case T.STRING_UTF8_TINY: case T.STRING_UTF8_SHORT:
          this._need(1); len = b[this.pos++]; break;
        case T.STRING_ASCII_LONG: case T.STRING_UTF8_LONG:
          len = this._rV(); break;
        default:
          this.pos--; this._corrupt(`Unknown string tag 0x${type.toString(16)}`);
      }
      this._need(len);
      const isAsc = type === T.STRING_ASCII_TINY || type === T.STRING_ASCII_SHORT || type === T.STRING_ASCII_LONG;
      str = isAsc ? _asciiStr(b, this.pos, len, this.dec) : this.dec.decode(b.subarray(this.pos, this.pos + len));
      this.pos += len;
    }
    if (str.length > 3) this._strs[this._si++] = str;   // same rule as the writer
    return str;
  }

  // ── Read: typed arrays / DataView ─────────────────────────────────

  _rTypedArr(type) {
    const Ctor = TCTOR[type];
    if (!Ctor) fail("E_UNSUPPORTED", `${TA_NAMES[type - 0x60]} is not available in this environment`);
    this._need(1);
    const flag = this.buffer[this.pos++];
    const es = BPE[type], isDV = type === T.DATAVIEW;
    if (flag === 1) {
      const bid = this._rV(), bo = this._rV(), len = this._rV();
      if (bid >= this._bi) this._corrupt(`Bad buffer reference #${bid}`);
      const ab = this._bufs[bid];
      if (bo + len * es > ab.byteLength) this._corrupt("Typed array view exceeds its buffer");
      return new Ctor(ab, bo, len);
    }
    if (flag !== 0 && flag !== 2) this._corrupt("Bad typed array flag");
    this._rV();                                   // byteOffset of the original view; the copy starts at 0
    const len = this._rV(), tb = len * es;
    this._need(tb);
    const ab = new ArrayBuffer(tb);
    if (LE || es === 1 || isDV) {
      new Uint8Array(ab).set(this.buffer.subarray(this.pos, this.pos + tb));
    } else {
      const src = this.view, dst = new DataView(ab), p = this.pos;
      for (let i = 0; i < tb; i += es) {
        if (es === 2) dst.setUint16(i, src.getUint16(p + i, true));
        else if (es === 4) dst.setUint32(i, src.getUint32(p + i, true));
        else dst.setBigUint64(i, src.getBigUint64(p + i, true));
      }
    }
    this.pos += tb;
    if (flag === 0) this._bufs[this._bi++] = ab;
    return isDV ? new DataView(ab) : new Ctor(ab, 0, len);
  }

  _rArrayBuf(type) {
    const len = this._rV();
    this._need(len);
    const start = this.buffer.byteOffset + this.pos;
    let buf;
    if (type === T.SHAREDARRAYBUFFER && SAB_CTOR) {
      buf = new SAB_CTOR(len);
      new Uint8Array(buf).set(this.buffer.subarray(this.pos, this.pos + len));
    } else {
      buf = this.buffer.buffer.slice(start, start + len);
    }
    this.pos += len;
    return buf;
  }

  // ── Read: errors ──────────────────────────────────────────────────

  _rError(type, slot) {
    let base = type, name = null;
    if (type === T.CUSTOM_ERROR) {
      this._need(1);
      base = this.buffer[this.pos++];
      if (!ERR_CTORS[base]) base = T.ERROR;
      name = this.readValue();
      if (typeof name !== "string") this._corrupt("Bad error name");
    } else if (!ERR_CTORS[type]) {
      this.pos--; this._corrupt(`Unknown error tag 0x${type.toString(16)}`);
    }
    const message = this.readValue(), stack = this.readValue();
    if (typeof message !== "string" || typeof stack !== "string") this._corrupt("Bad error fields");
    let err;
    if (base === T.AGGREGATE_ERROR) {
      err = HAS_AGG ? new AggregateError([], message) : Object.assign(new Error(message), { errors: [] });
      this._refs[slot] = err;                 // registered before its children so cycles through .errors resolve
      const n = this._rV(), errs = err.errors;
      for (let i = 0; i < n; i++) errs.push(this.readValue());
    } else {
      err = new ERR_CTORS[base](message);
      this._refs[slot] = err;
    }
    if (name !== null && name !== err.name) Object.defineProperty(err, "name", { value: name, writable: true, enumerable: false, configurable: true });
    if (stack) err.stack = stack;
    this._need(1);
    const flags = this.buffer[this.pos++];
    if (flags & 1) {
      const cause = this.readValue();
      Object.defineProperty(err, "cause", { value: cause, writable: true, enumerable: false, configurable: true });
    }
    const n = this._rV();
    for (let i = 0; i < n; i++) {
      const k = this._rKey(), v = this.readValue();
      Object.defineProperty(err, k, { value: v, writable: true, enumerable: true, configurable: true });
    }
    return err;
  }

  // v6/v7 layout: [tag][message][stack]([varint n][errors]* for AggregateError)
  _rErrorLegacy(type, slot) {
    const message = this.readValue(), stack = this.readValue();
    let err;
    if (type === T.AGGREGATE_ERROR) {
      err = HAS_AGG ? new AggregateError([], String(message)) : Object.assign(new Error(String(message)), { errors: [] });
      this._refs[slot] = err;
      const n = this._rV();
      for (let i = 0; i < n; i++) err.errors.push(this.readValue());
    } else {
      err = new (ERR_CTORS[type] || Error)(String(message));
      this._refs[slot] = err;
    }
    if (typeof stack === "string" && stack) err.stack = stack;
    return err;
  }

  // ── Read: symbols ─────────────────────────────────────────────────

  _rSpecial(type) {
    switch (type) {
      case T.SYMBOL_NO_DESC: return Symbol();
      case T.SYMBOL: case T.SYMBOL_GLOBAL: case T.SYMBOL_WELLKNOWN: {
        const s = this.readValue();
        if (typeof s !== "string") this._corrupt("Bad symbol description");
        if (type === T.SYMBOL) return Symbol(s);
        if (type === T.SYMBOL_GLOBAL) return Symbol.for(s);
        const wk = WELLKNOWN_BY_NAME.get(s);
        return wk !== undefined ? wk : Symbol(s);
      }
    }
    this.pos--;
    this._corrupt(`Unknown symbol tag 0x${type.toString(16)}`);
  }
}

export { TurboSerial, TurboSerialError, ctorSymbol, T as TYPES };
export default TurboSerial;
