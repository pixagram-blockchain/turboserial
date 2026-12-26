/*! @pixagram/turboserial 0.6.0 | MIT */
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// index.js
var index_exports = {};
__export(index_exports, {
  TYPES: () => T,
  TurboSerial: () => TurboSerial,
  TurboSerialError: () => TurboSerialError,
  ctorSymbol: () => ctorSymbol,
  default: () => index_default
});
module.exports = __toCommonJS(index_exports);
var LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
var SAB_CTOR = typeof SharedArrayBuffer === "function" ? SharedArrayBuffer : null;
var HAS_AGG = typeof AggregateError === "function";
var _proc = globalThis.process;
var IS_NODE = typeof window === "undefined" && !!_proc && !!_proc.versions && !!_proc.versions.node;
var ENC_NATIVE_MIN = IS_NODE ? 25 : 256;
var DEC_NATIVE_MIN = IS_NODE ? 33 : 112;
var _enc = new TextEncoder();
var _dec = new TextDecoder("utf-8", { ignoreBOM: true });
var TurboSerialError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "TurboSerialError";
    this.code = code;
  }
};
function fail(code, message) {
  throw new TurboSerialError(code, message);
}
var _b64Lookup = new Uint8Array(64);
var _b64Rev = new Int8Array(256).fill(-1);
{
  const code = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < 64; i++) {
    const c = code.charCodeAt(i);
    _b64Lookup[i] = c;
    _b64Rev[c] = i;
  }
}
var B64_NATIVE = typeof Uint8Array.prototype.setFromBase64 === "function" && typeof Uint8Array.prototype.toBase64 === "function";
var _b64Strict = { alphabet: "base64", lastChunkHandling: "strict" };
function _b64Len(src, start, end) {
  const len = end - start;
  if (len === 0 || (len & 3) !== 0) return -1;
  if (src.charCodeAt(end - 1) !== 61) return (len >> 2) * 3;
  return (len >> 2) * 3 - (src.charCodeAt(end - 2) === 61 ? 2 : 1);
}
function _b64DecodeInto(src, start, end, dst, dstPos, byteLen) {
  if (B64_NATIVE) {
    try {
      return dst.subarray(dstPos, dstPos + byteLen).setFromBase64(src.slice(start, end), _b64Strict).written === byteLen;
    } catch (e) {
      return false;
    }
  }
  const rev = _b64Rev, pad = (end - start >> 2) * 3 - byteLen;
  let o = dstPos, i = start, bad = 0, wide = 0;
  for (const fullEnd = pad > 0 ? end - 4 : end; i < fullEnd; i += 4) {
    const a = src.charCodeAt(i), b = src.charCodeAt(i + 1), c = src.charCodeAt(i + 2), d = src.charCodeAt(i + 3);
    wide |= a | b | c | d;
    const w = rev[a & 255] << 18 | rev[b & 255] << 12 | rev[c & 255] << 6 | rev[d & 255];
    bad |= w;
    dst[o++] = w >> 16;
    dst[o++] = w >> 8;
    dst[o++] = w;
  }
  if (pad > 0) {
    const a = src.charCodeAt(i), b = src.charCodeAt(i + 1), c = pad === 1 ? src.charCodeAt(i + 2) : 65;
    wide |= a | b | c;
    const w = rev[a & 255] << 18 | rev[b & 255] << 12 | rev[c & 255] << 6;
    bad |= w;
    if ((w & (pad === 2 ? 65535 : 255)) !== 0) return false;
    dst[o++] = w >> 16;
    if (pad === 1) dst[o++] = w >> 8;
  }
  return bad >= 0 && wide < 256;
}
function _b64EncodeFrom(src, srcPos, byteLen) {
  if (B64_NATIVE) return src.subarray(srcPos, srcPos + byteLen).toBase64();
  const lk = _b64Lookup;
  const extra = byteLen % 3, fullLen = byteLen - extra;
  const outLen = ((byteLen + 2) / 3 | 0) * 4;
  const out = new Uint8Array(outLen);
  let o = 0;
  const end = srcPos + fullLen;
  for (let i = srcPos; i < end; i += 3) {
    const tmp = src[i] << 16 | src[i + 1] << 8 | src[i + 2];
    out[o++] = lk[tmp >> 18];
    out[o++] = lk[tmp >> 12 & 63];
    out[o++] = lk[tmp >> 6 & 63];
    out[o++] = lk[tmp & 63];
  }
  if (extra === 1) {
    const tmp = src[end];
    out[o++] = lk[tmp >> 2];
    out[o++] = lk[tmp << 4 & 63];
    out[o++] = 61;
    out[o++] = 61;
  } else if (extra === 2) {
    const tmp = src[end] << 8 | src[end + 1];
    out[o++] = lk[tmp >> 10];
    out[o++] = lk[tmp >> 4 & 63];
    out[o++] = lk[tmp << 2 & 63];
    out[o++] = 61;
  }
  return _charsToString(out, 0, outLen);
}
var _DATA_URI_MIN_PAYLOAD = 32;
var _fcc = String.fromCharCode;
function _charsToString(arr, o, n) {
  let s = "";
  for (let i = o, end = o + n; i < end; i += 8192) s += _fcc.apply(null, arr.subarray(i, Math.min(i + 8192, end)));
  return s;
}
function _asciiStr(b, o, n) {
  if (n > 16) {
    let s = _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12], b[o + 13], b[o + 14], b[o + 15]);
    for (o += 16, n -= 16; n > 16; o += 16, n -= 16) {
      s += _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12], b[o + 13], b[o + 14], b[o + 15]);
    }
    return s + _asciiStr16(b, o, n);
  }
  return _asciiStr16(b, o, n);
}
function _asciiStr16(b, o, n) {
  switch (n) {
    case 0:
      return "";
    case 1:
      return _fcc(b[o]);
    case 2:
      return _fcc(b[o], b[o + 1]);
    case 3:
      return _fcc(b[o], b[o + 1], b[o + 2]);
    case 4:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3]);
    case 5:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4]);
    case 6:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5]);
    case 7:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6]);
    case 8:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    case 9:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8]);
    case 10:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9]);
    case 11:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10]);
    case 12:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11]);
    case 13:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12]);
    case 14:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12], b[o + 13]);
    case 15:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12], b[o + 13], b[o + 14]);
    default:
      return _fcc(b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], b[o + 5], b[o + 6], b[o + 7], b[o + 8], b[o + 9], b[o + 10], b[o + 11], b[o + 12], b[o + 13], b[o + 14], b[o + 15]);
  }
}
var _units = new Uint16Array(128);
function _utf8Str(b, p, n) {
  const u = _units, end = p + n;
  let o = 0;
  while (p < end) {
    const c = b[p++];
    if (c < 128) {
      u[o++] = c;
      continue;
    }
    if (c < 194) return "";
    const c1 = p < end ? b[p++] : 0;
    if ((c1 & 192) !== 128) return "";
    if (c < 224) {
      u[o++] = (c & 31) << 6 | c1 & 63;
      continue;
    }
    const c2 = p < end ? b[p++] : 0;
    if ((c2 & 192) !== 128) return "";
    if (c < 240) {
      const x2 = (c & 15) << 12 | (c1 & 63) << 6 | c2 & 63;
      if (x2 < 2048 || x2 >= 55296 && x2 <= 57343) return "";
      u[o++] = x2;
      continue;
    }
    const c3 = p < end ? b[p++] : 0;
    if ((c3 & 192) !== 128) return "";
    const x = (c & 7) << 18 | (c1 & 63) << 12 | (c2 & 63) << 6 | c3 & 63;
    if (x < 65536 || x > 1114111 || c > 244) return "";
    u[o++] = 55232 + (x >> 10);
    u[o++] = 56320 | x & 1023;
  }
  let s = "", i = 0;
  for (; i + 8 <= o; i += 8) s += _fcc(u[i], u[i + 1], u[i + 2], u[i + 3], u[i + 4], u[i + 5], u[i + 6], u[i + 7]);
  switch (o - i) {
    case 1:
      return s + _fcc(u[i]);
    case 2:
      return s + _fcc(u[i], u[i + 1]);
    case 3:
      return s + _fcc(u[i], u[i + 1], u[i + 2]);
    case 4:
      return s + _fcc(u[i], u[i + 1], u[i + 2], u[i + 3]);
    case 5:
      return s + _fcc(u[i], u[i + 1], u[i + 2], u[i + 3], u[i + 4]);
    case 6:
      return s + _fcc(u[i], u[i + 1], u[i + 2], u[i + 3], u[i + 4], u[i + 5]);
    case 7:
      return s + _fcc(u[i], u[i + 1], u[i + 2], u[i + 3], u[i + 4], u[i + 5], u[i + 6]);
  }
  return s;
}
function _utf16Str(b, o, n) {
  const u16 = new Uint16Array(n);
  if (LE) new Uint8Array(u16.buffer).set(b.subarray(o, o + n * 2));
  else for (let i = 0; i < n; i++) u16[i] = b[o + 2 * i] | b[o + 2 * i + 1] << 8;
  return _charsToString(u16, 0, n);
}
var _isWellFormed = typeof String.prototype.isWellFormed === "function" ? (s) => s.isWellFormed() : (s) => {
  for (let i = 0, n = s.length; i < n; i++) {
    const c = s.charCodeAt(i);
    if (c < 55296 || c > 57343) continue;
    if (c > 56319) return false;
    const d = i + 1 < n ? s.charCodeAt(i + 1) : 0;
    if (d < 56320 || d > 57343) return false;
    i++;
  }
  return true;
};
var WELLKNOWN_SYMBOLS = /* @__PURE__ */ new Map();
var WELLKNOWN_BY_NAME = /* @__PURE__ */ new Map();
for (const n of Object.getOwnPropertyNames(Symbol)) {
  const s = Symbol[n];
  if (typeof s === "symbol") {
    WELLKNOWN_SYMBOLS.set(s, n);
    WELLKNOWN_BY_NAME.set(n, s);
  }
}
var T = {
  NULL: 0,
  UNDEFINED: 1,
  FALSE: 2,
  TRUE: 3,
  INT8: 16,
  INT16: 17,
  INT32: 18,
  UINT32: 19,
  FLOAT32: 20,
  FLOAT64: 21,
  NAN: 22,
  INFINITY: 23,
  NEG_INFINITY: 24,
  NEG_ZERO: 25,
  INT48: 26,
  BIGINT_POS_SMALL: 32,
  BIGINT_NEG_SMALL: 33,
  BIGINT_POS_LARGE: 34,
  BIGINT_NEG_LARGE: 35,
  STRING_EMPTY: 48,
  STRING_ASCII_TINY: 49,
  STRING_ASCII_SHORT: 50,
  STRING_ASCII_LONG: 51,
  STRING_UTF8_TINY: 52,
  STRING_UTF8_SHORT: 53,
  STRING_UTF8_LONG: 54,
  STRING_REF: 55,
  STRING_DATA_URI_B64: 56,
  STRING_UTF16: 57,
  ARRAY_EMPTY: 64,
  ARRAY_DENSE: 65,
  ARRAY_SPARSE: 66,
  ARRAY_PACKED_I8: 67,
  ARRAY_PACKED_I16: 68,
  ARRAY_PACKED_I32: 69,
  ARRAY_PACKED_F32: 70,
  ARRAY_PACKED_F64: 71,
  OBJECT_EMPTY: 80,
  OBJECT_PLAIN: 81,
  OBJECT_LITERAL: 82,
  OBJECT_CONSTRUCTOR: 83,
  OBJECT_WITH_DESCRIPTORS: 84,
  OBJECT_WITH_METHODS: 85,
  UINT8ARRAY: 96,
  INT8ARRAY: 97,
  UINT8CLAMPEDARRAY: 98,
  UINT16ARRAY: 99,
  INT16ARRAY: 100,
  UINT32ARRAY: 101,
  INT32ARRAY: 102,
  FLOAT32ARRAY: 103,
  FLOAT64ARRAY: 104,
  BIGINT64ARRAY: 105,
  BIGUINT64ARRAY: 106,
  DATAVIEW: 107,
  FLOAT16ARRAY: 108,
  // since 0.6.0; older readers reject it with E_UNSUPPORTED
  ARRAYBUFFER: 112,
  BUFFER_REF: 113,
  SHAREDARRAYBUFFER: 114,
  MAP: 128,
  SET: 129,
  DATE: 144,
  DATE_INVALID: 145,
  ERROR: 160,
  EVAL_ERROR: 161,
  RANGE_ERROR: 162,
  REFERENCE_ERROR: 163,
  SYNTAX_ERROR: 164,
  TYPE_ERROR: 165,
  URI_ERROR: 166,
  AGGREGATE_ERROR: 167,
  CUSTOM_ERROR: 168,
  REGEXP: 176,
  BLOB: 192,
  FILE: 193,
  // legacy read only
  REFERENCE: 208,
  CIRCULAR_REF: 209,
  // CIRCULAR_REF: legacy read only
  SYMBOL: 224,
  SYMBOL_GLOBAL: 225,
  SYMBOL_WELLKNOWN: 226,
  SYMBOL_NO_DESC: 227,
  FUNCTION_PLACEHOLDER: 240
};
var TA_NAMES = [
  "Uint8Array",
  "Int8Array",
  "Uint8ClampedArray",
  "Uint16Array",
  "Int16Array",
  "Uint32Array",
  "Int32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "DataView",
  "Float16Array"
];
var BPE = [];
var TCTOR = [];
var CTOR_MAP = /* @__PURE__ */ new Map();
var TAG_BY_NAME = /* @__PURE__ */ new Map();
{
  const bpe = [1, 1, 1, 2, 2, 4, 4, 4, 8, 8, 8, 1, 2];
  for (let i = 0; i < TA_NAMES.length; i++) {
    const t = 96 + i, c = globalThis[TA_NAMES[i]];
    BPE[t] = bpe[i];
    TAG_BY_NAME.set(TA_NAMES[i], t);
    if (c) {
      TCTOR[t] = c;
      CTOR_MAP.set(c, t);
    }
  }
  BPE[T.ARRAY_PACKED_I8] = 1;
  BPE[T.ARRAY_PACKED_I16] = 2;
  BPE[T.ARRAY_PACKED_I32] = 4;
  BPE[T.ARRAY_PACKED_F32] = 4;
  BPE[T.ARRAY_PACKED_F64] = 8;
  const pairs = [
    [Date, T.DATE],
    [RegExp, T.REGEXP],
    [Map, T.MAP],
    [Set, T.SET],
    [ArrayBuffer, T.ARRAYBUFFER],
    [Error, T.ERROR],
    [EvalError, T.EVAL_ERROR],
    [RangeError, T.RANGE_ERROR],
    [ReferenceError, T.REFERENCE_ERROR],
    [SyntaxError, T.SYNTAX_ERROR],
    [TypeError, T.TYPE_ERROR],
    [URIError, T.URI_ERROR]
  ];
  if (SAB_CTOR) pairs.push([SAB_CTOR, T.SHAREDARRAYBUFFER]);
  if (HAS_AGG) pairs.push([AggregateError, T.AGGREGATE_ERROR]);
  for (const [c, t] of pairs) {
    CTOR_MAP.set(c, t);
    TAG_BY_NAME.set(c.name, t);
  }
}
var ERR_CTORS = {
  [T.ERROR]: Error,
  [T.EVAL_ERROR]: EvalError,
  [T.RANGE_ERROR]: RangeError,
  [T.REFERENCE_ERROR]: ReferenceError,
  [T.SYNTAX_ERROR]: SyntaxError,
  [T.TYPE_ERROR]: TypeError,
  [T.URI_ERROR]: URIError,
  [T.AGGREGATE_ERROR]: HAS_AGG ? AggregateError : Error
};
var CROSS_REALM_CHECK = {
  Date: (v) => typeof v.getTime === "function",
  RegExp: (v) => typeof v.source === "string" && typeof v.flags === "string",
  Map: (v) => typeof v.entries === "function" && typeof v.set === "function" && typeof v.size === "number",
  Set: (v) => typeof v.values === "function" && typeof v.add === "function" && typeof v.size === "number",
  ArrayBuffer: (v) => typeof v.byteLength === "number" && typeof v.slice === "function",
  SharedArrayBuffer: (v) => typeof v.byteLength === "number",
  Error: (v) => typeof v.message === "string"
};
var _getTime = Date.prototype.getTime;
var _mapHas = Map.prototype.has;
var _setHas = Set.prototype.has;
var _abLen = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
var _sabLen = SAB_CTOR ? Object.getOwnPropertyDescriptor(SAB_CTOR.prototype, "byteLength").get : null;
var _objToString = Object.prototype.toString;
var _hasOwn = Object.prototype.hasOwnProperty;
function _dateValue(v) {
  try {
    return _getTime.call(v);
  } catch (e) {
    return void 0;
  }
}
function _isMap(v) {
  try {
    _mapHas.call(v, void 0);
    return true;
  } catch (e) {
    return false;
  }
}
function _isSet(v) {
  try {
    _setHas.call(v, void 0);
    return true;
  } catch (e) {
    return false;
  }
}
function _bufferLength(v, t) {
  try {
    return t === T.ARRAYBUFFER ? _abLen.call(v) : _sabLen ? _sabLen.call(v) : void 0;
  } catch (e) {
    return void 0;
  }
}
function _isErrorObject(v) {
  return _objToString.call(v) === "[object Error]" || v instanceof Error && typeof v.message === "string";
}
var _unboxers = [Number, String, Boolean, BigInt, Symbol].map((C) => C.prototype.valueOf);
function _unbox(v) {
  for (let i = 0; i < _unboxers.length; i++) {
    try {
      return _unboxers[i].call(v);
    } catch (e) {
    }
  }
  return void 0;
}
var MAGIC = 1413632566;
var VERSION = 8;
var HEADER_LEN = 17;
var MAX_BUFFER = 4294967295;
var MAX_PREALLOC = 1 << 20;
var POOL_TRIM_MIN = 1 << 20;
var POOL_TRIM_AFTER = 16;
var POOL_SLACK = 256;
var ctorSymbol = /* @__PURE__ */ Symbol.for("__TurboSerial_Ctor");
var _placeholderFn = function() {
  throw new TurboSerialError("E_FUNCTION", "This function was not serialized");
};
function _setProp(obj, key, value) {
  if (key === "__proto__") Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
  else obj[key] = value;
}
function _setHidden(obj, key, value) {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: false, configurable: true });
}
function _classify(value) {
  let p = Object.getPrototypeOf(value), byName;
  while (p !== null) {
    const c = p.constructor;
    if (typeof c === "function") {
      const t = CTOR_MAP.get(c);
      if (t !== void 0) return t;
      if (byName === void 0) byName = TAG_BY_NAME.get(c.name);
    }
    p = Object.getPrototypeOf(p);
  }
  if (ArrayBuffer.isView(value)) return TAG_BY_NAME.get(value[Symbol.toStringTag]);
  const name = _objToString.call(value).slice(8, -1);
  const check = CROSS_REALM_CHECK[name];
  if (!check || !check(value)) return void 0;
  return name === "Error" && (byName & 240) === 160 ? byName : TAG_BY_NAME.get(name);
}
function _protoDepth(v) {
  let n = 0;
  while ((v = Object.getPrototypeOf(v)) !== null) n++;
  return n;
}
function _patchV(buf, p, v, width) {
  for (let i = 0; i < width - 1; i++) {
    buf[p + i] = v & 127 | 128;
    v >>>= 7;
  }
  buf[p + width - 1] = v & 127;
}
function _copy(b, from, to) {
  return new Uint8Array(b.subarray(from, to));
}
function _swapBytes(b, p, n, es) {
  if (es === 1) return;
  for (const end = p + n; p < end; p += es) {
    for (let i = p, j = p + es - 1; i < j; i++, j--) {
      const t = b[i];
      b[i] = b[j];
      b[j] = t;
    }
  }
}
var KEY_MAX = 32;
var KEY_STRIDE = KEY_MAX + 4;
var KEY_ENTRIES = 1024;
var KEY_RELEARN = 1 << 16;
var KEY_COLD = 32;
var KEY_SKIP = 512;
var KEY_SLOTS = 4096;
var KEY_SHIFT = 20;
var HASH_MUL = 2654435761;
var STR_MUL = 16777619;
function _canonicalName(s) {
  const o = /* @__PURE__ */ Object.create(null);
  o[s] = 0;
  for (const k in o) return k;
  return s;
}
var _names = null;
var _payload = 0;
var KeyCache = class {
  constructor() {
    this.names = [null];
    this.byName = /* @__PURE__ */ new Map();
    this.slots = new Uint16Array(KEY_SLOTS);
    this.seen = new Int32Array(KEY_SLOTS);
    this.hash = new Int32Array(KEY_ENTRIES);
    this.len = new Uint8Array(KEY_ENTRIES);
    this.next = new Uint16Array(KEY_ENTRIES);
    this.gen = new Int32Array(KEY_ENTRIES);
    this.ref = new Int32Array(KEY_ENTRIES);
    this.bytes = new Uint8Array(KEY_ENTRIES * KEY_STRIDE);
    this.words = new DataView(this.bytes.buffer);
    this.last = 0;
    this.cold = 0;
    this.skip = 0;
    this.failed = 0;
  }
  clear() {
    this.names.length = 1;
    this.byName.clear();
    this.slots.fill(0);
    this.seen.fill(0);
    this.next.fill(0);
    this.gen.fill(0);
    this.bytes.fill(0);
    this.last = 0;
    this.failed = 0;
  }
  // A lookup failed: may the name with hash h be admitted?
  admits(h) {
    if (++this.cold === KEY_COLD) {
      this.cold = 0;
      this.skip = KEY_SKIP;
    }
    if (this.names.length === KEY_ENTRIES) {
      if (++this.failed < KEY_RELEARN) return false;
      this.clear();
    }
    const s = Math.imul(h, HASH_MUL) >>> KEY_SHIFT;
    if (this.seen[s] === h) return true;
    this.seen[s] = h;
    return false;
  }
  // Admit `name` (ASCII, 1..KEY_MAX characters, hash h). Returns its entry.
  add(name, h) {
    const s = Math.imul(h, HASH_MUL) >>> KEY_SHIFT;
    const e = this.names.length, n = name.length, o = e * KEY_STRIDE, b = this.bytes;
    name = _canonicalName(name);
    this.names.push(name);
    this.byName.set(name, e);
    this.hash[e] = h;
    this.len[e] = n;
    b[o] = n < 16 ? T.STRING_ASCII_TINY : T.STRING_ASCII_SHORT;
    b[o + 1] = n;
    for (let i = 0; i < n; i++) b[o + 2 + i] = name.charCodeAt(i);
    for (let i = 0; i < 8; i++) {
      const q = s + i & KEY_SLOTS - 1;
      if (this.slots[q] === 0) {
        this.slots[q] = e;
        break;
      }
    }
    return e;
  }
  _is(e, b, p, n) {
    if (this.len[e] !== n) return false;
    const k = this.bytes, o = e * KEY_STRIDE + 2;
    for (let i = 0; i < n; i++) if (k[o + i] !== b[p + i]) return false;
    return true;
  }
  // Entry for the name encoded in b[p, p+n), or 0 if it is not cached.
  find(b, p, n) {
    const last = this.last;
    let e = this.next[last];
    if (e !== 0 && this._is(e, b, p, n)) {
      this.last = e;
      this.cold = 0;
      return e;
    }
    if (this.skip !== 0) {
      this.skip--;
      return 0;
    }
    let h = n, wide = 0;
    for (let i = 0; i < n; i++) {
      const c = b[p + i];
      wide |= c;
      h = Math.imul(h ^ c, STR_MUL);
    }
    if (wide > 127) return 0;
    const s = Math.imul(h, HASH_MUL) >>> KEY_SHIFT;
    for (let i = 0; i < 8; i++) {
      e = this.slots[s + i & KEY_SLOTS - 1];
      if (e === 0) break;
      if (this.hash[e] === h && this._is(e, b, p, n)) {
        this.next[last] = e;
        this.last = e;
        this.cold = 0;
        return e;
      }
    }
    if (!this.admits(h)) return 0;
    e = this.add(_asciiStr(b, p, n), h);
    this.next[this.last] = e;
    this.last = e;
    return e;
  }
};
var STR_SHORT = 32;
var _spareTable = null;
var StringTable = class {
  constructor() {
    this.n = 0;
    this._alloc(8);
  }
  _alloc(bits) {
    const half = 1 << bits - 1, h = new Int32Array(half + 1), id = new Int32Array(half + 1), at = new Int32Array(half + 1);
    const slots = new Int32Array(1 << bits), mask = (1 << bits) - 1, shift = 32 - bits, n = this.n;
    if (n > 0) {
      h.set(this.hash);
      id.set(this.ids);
    } else this.strs = [""];
    for (let e = 1; e <= n; e++) {
      let s = Math.imul(h[e], HASH_MUL) >>> shift;
      while (slots[s] !== 0) s = s + 1 & mask;
      slots[s] = e;
      at[e] = s;
    }
    this.bits = bits;
    this.cap = half;
    this.slots = slots;
    this.hash = h;
    this.ids = id;
    this.at = at;
  }
  // Id under which `str` (hash h) was registered, or -1 after registering it as `id`.
  intern(str, h, id) {
    if (this.n === this.cap) this._alloc(this.bits + 1);
    const slots = this.slots, mask = slots.length - 1;
    let s = Math.imul(h, HASH_MUL) >>> 32 - this.bits;
    for (let i = 0; i < 24; i++, s = s + 1 & mask) {
      const e = slots[s];
      if (e === 0) {
        const k = ++this.n;
        slots[s] = k;
        this.hash[k] = h;
        this.ids[k] = id;
        this.at[k] = s;
        this.strs[k] = str;
        return -1;
      }
      if (this.hash[e] === h && this.strs[e] === str) return this.ids[e];
    }
    return -1;
  }
  clear() {
    const n = this.n;
    this.n = 0;
    if (this.bits > 13) {
      this._alloc(8);
      return;
    }
    for (let e = 1; e <= n; e++) {
      this.slots[this.at[e]] = 0;
      this.strs[e] = "";
    }
  }
};
var TurboSerial = class _TurboSerial {
  /**
   * @param {object} [options]
   * @param {boolean|"strings"} [options.deduplication=true]  true: object and string identity are tracked, so shared
   *        references and cycles round-trip. "strings": only repeated strings (keys!) are deduplicated — no per-object
   *        identity map; the best mode for tree-shaped data such as documents and record arrays. false: nothing is
   *        tracked. In "strings" and false modes a cycle is reported as E_DEPTH.
   * @param {boolean} [options.shareArrayBuffers=true]  Views stay views over one buffer when the buffer itself, or a
   *        view covering all of it, was written before them. Other partial views are read back as independent copies.
   * @param {boolean} [options.packArrays=true]  Numeric JS arrays (>= 8 elements) are stored as packed binary.
   * @param {boolean} [options.allowFunction=false]  Functions become throwing placeholders instead of undefined.
   * @param {boolean} [options.preservePropertyDescriptors=false]  Keep non-enumerable/non-writable/non-configurable data
   *        properties and symbol keys of plain objects (slower).
   * @param {boolean} [options.assumePlainObjects=false]  Skip the descriptor scan even when descriptors are preserved.
   * @param {boolean} [options.sortKeys=false]  Deterministic output for plain objects.
   * @param {boolean} [options.strict=false]  Throw (E_UNSUPPORTED) instead of dropping, evaluating or changing the class
   *        of anything: functions, accessors, symbol keys, hidden properties, extra properties on arrays and built-ins,
   *        class instances and subclasses of built-ins. (Errors keep their name and base class and are accepted.)
   * @param {boolean} [options.zeroMemory=false]  Overwrite the scratch buffer with zeros after every serialize(), for
   *        key material. With serializeView(), call resetMemory() once the bytes have been used.
   * @param {number}  [options.maxDepth=1024]  Nesting limit on both write and read.
   * @param {number}  [options.memoryPoolSize=65536]  Initial scratch buffer size.
   */
  constructor(options) {
    const o = options || {};
    const pack = o.packArrays !== void 0 ? !!o.packArrays : o.simdOptimization !== false;
    this.options = {
      deduplication: o.deduplication === "strings" ? "strings" : o.deduplication !== false,
      shareArrayBuffers: o.shareArrayBuffers !== false,
      packArrays: pack,
      allowFunction: !!o.allowFunction,
      preservePropertyDescriptors: !!o.preservePropertyDescriptors,
      assumePlainObjects: !!o.assumePlainObjects,
      sortKeys: !!o.sortKeys,
      strict: !!o.strict,
      zeroMemory: !!o.zeroMemory,
      maxDepth: o.maxDepth > 0 ? o.maxDepth | 0 : 1024,
      memoryPoolSize: o.memoryPoolSize > 0 ? Math.max(o.memoryPoolSize | 0, 1024) : 65536
    };
    this._dedup = this.options.deduplication === true;
    this._dedupStr = this.options.deduplication !== false;
    this._shareBufs = this.options.shareArrayBuffers;
    this._pack = this.options.packArrays;
    this._allowFn = this.options.allowFunction;
    this._scanDescs = this.options.preservePropertyDescriptors && !this.options.assumePlainObjects;
    this._sortKeys = this.options.sortKeys;
    this._strict = this.options.strict;
    this._simple = !this._allowFn && !this._scanDescs && !this._strict;
    this._maxDepth = this.options.maxDepth;
    this._setBuffer(this.options.memoryPoolSize);
    this.pos = 0;
    this.refs = /* @__PURE__ */ new Map();
    this.strings = /* @__PURE__ */ new Map();
    this.buffers = /* @__PURE__ */ new Map();
    this._table = null;
    this._keys = _names !== null ? _names : _names = new KeyCache();
    this._gen = 0;
    this._sn = 0;
    this._depth = 0;
    this._peak = 0;
    this._small = 0;
    this._busy = false;
    this._child = null;
    this.buffer = null;
    this.view = null;
    this.end = 0;
    this._ver = 0;
    this._refs = null;
    this._strs = null;
    this._bufs = null;
    this._ri = 0;
    this._si = 0;
    this._bi = 0;
    this._trackRefs = false;
    this._trackStrs = false;
  }
  _setBuffer(size) {
    this.buf = new Uint8Array(size);
    this.dv = new DataView(this.buf.buffer);
    this._peak = 0;
    this._small = 0;
  }
  // Ensure `need` more bytes fit after this.pos.
  _grow(need) {
    const req = this.pos + need, old = this.buf;
    if (req <= old.length) return;
    if (req > MAX_BUFFER) fail("E_TOO_LARGE", `Serialized size would exceed ${MAX_BUFFER} bytes`);
    let ns = old.length;
    while (ns < req) ns *= 2;
    if (ns > MAX_BUFFER) ns = MAX_BUFFER;
    const used = Math.min(old.length, Math.max(this._peak, this.pos + POOL_SLACK));
    this._setBuffer(ns);
    this.buf.set(old.subarray(0, this.pos));
    old.fill(0, 0, used);
  }
  // ── Public API ────────────────────────────────────────────────────
  // Returns a Uint8Array that owns its bytes.
  serialize(value) {
    if (this._busy) return this._spare().serialize(value);
    try {
      this._writeAll(value);
      return _copy(this.buf, 0, this.pos);
    } finally {
      this._endWrite();
      if (this.options.zeroMemory) this._zero();
      if (this.buf.length > POOL_TRIM_MIN) this._trim();
    }
  }
  // Zero-copy variant: a view into the internal buffer, valid until the next
  // serialize/serializeView/resetMemory call on this instance.
  serializeView(value) {
    if (this._busy) return this._spare().serializeView(value);
    try {
      this._writeAll(value);
      return this.buf.subarray(0, this.pos);
    } finally {
      this._endWrite();
    }
  }
  deserialize(input) {
    if (this._busy) return this._spare().deserialize(input);
    let u8;
    if (ArrayBuffer.isView(input)) {
      u8 = input.constructor === Uint8Array ? input : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    } else if (input instanceof ArrayBuffer || SAB_CTOR !== null && input instanceof SAB_CTOR) {
      u8 = new Uint8Array(input);
    } else {
      fail("E_INPUT", "deserialize() expects a Uint8Array, ArrayBuffer or ArrayBufferView");
    }
    if (SAB_CTOR !== null && u8.buffer instanceof SAB_CTOR) u8 = new Uint8Array(u8);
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
      if (refCount + strCount + bufCount > n) fail("E_CORRUPT", "Header counts exceed payload size");
      pos = HEADER_LEN;
    } else if (ver === 6) {
      pos = 5;
    } else {
      fail("E_VERSION", `Unsupported TurboSerial format version ${ver}`);
    }
    this.buffer = u8;
    this.view = view;
    this.end = n;
    this.pos = pos;
    this._ver = ver;
    this._trackRefs = ver < 8 || refCount !== 0;
    this._trackStrs = ver < 8 || strCount !== 0;
    this._refs = refCount !== 0 && refCount <= MAX_PREALLOC ? new Array(refCount) : [];
    this._strs = strCount !== 0 && strCount <= MAX_PREALLOC ? new Array(strCount) : [];
    this._bufs = [];
    this._ri = 0;
    this._si = 0;
    this._bi = 0;
    this._depth = 0;
    try {
      const v = this.readValue();
      if (this.pos !== this.end) fail("E_TRAILING", `${this.end - this.pos} unexpected trailing byte(s)`);
      return v;
    } finally {
      this.buffer = null;
      this.view = null;
      this.end = 0;
      this.pos = 0;
      this._refs = null;
      this._strs = null;
      this._bufs = null;
    }
  }
  // Forget the state of an interrupted write. Runs by itself after every call.
  resetState() {
    this._idle("resetState");
    this._endWrite();
    this.pos = 0;
  }
  // Zero the scratch buffer and forget the cached property names. `shrink` also gives back memory
  // beyond memoryPoolSize.
  resetMemory(opts) {
    const o = opts || {};
    this._idle("resetMemory");
    this._endWrite();
    if (o.zero !== false) this._zero();
    if (o.shrink && this.buf.length > this.options.memoryPoolSize) this._setBuffer(this.options.memoryPoolSize);
    this._keys.clear();
    this._child = null;
    this.pos = 0;
    return this;
  }
  _idle(what) {
    if (this._busy) fail("E_BUSY", `${what}() called while this instance is serializing`);
  }
  // A getter or proxy may use the same instance in the middle of a serialize() call.
  _spare() {
    return this._child !== null ? this._child : this._child = new _TurboSerial(this.options);
  }
  // One large payload must not pin its scratch buffer for the lifetime of the page.
  _trim() {
    if (this.pos > this.buf.length >> 3) this._small = 0;
    else if (++this._small >= POOL_TRIM_AFTER && this.buf.length > this.options.memoryPoolSize) {
      this._zero();
      this._setBuffer(this.options.memoryPoolSize);
    }
  }
  _zero() {
    this.buf.fill(0, 0, Math.min(this._peak, this.buf.length));
    this._peak = 0;
  }
  _writeAll(value) {
    this._busy = true;
    this.pos = HEADER_LEN;
    this._depth = 0;
    this._sn = 0;
    this._gen = _payload = _payload + 1 | 0;
    if (_payload === 0) {
      this._keys.gen.fill(0);
      this._gen = _payload = 1;
    }
    if (this._dedupStr) {
      this._table = _spareTable !== null ? _spareTable : new StringTable();
      _spareTable = null;
    }
    this.dv.setUint32(0, MAGIC, true);
    this.buf[4] = VERSION;
    this.writeValue(value);
    this.dv.setUint32(5, this.refs.size, true);
    this.dv.setUint32(9, this._sn, true);
    this.dv.setUint32(13, this.buffers.size, true);
  }
  _endWrite() {
    if (this.refs.size !== 0) this.refs.clear();
    if (this.strings.size !== 0) this.strings.clear();
    if (this.buffers.size !== 0) this.buffers.clear();
    if (this._table !== null) {
      this._table.clear();
      _spareTable = this._table;
      this._table = null;
    }
    if (this.pos + POOL_SLACK > this._peak) this._peak = this.pos + POOL_SLACK;
    this._depth = 0;
    this._busy = false;
  }
  // ── Write: single tags and varints (self-growing) ─────────────────
  _wTag(t) {
    if (this.pos === this.buf.length) this._grow(1);
    this.buf[this.pos++] = t;
  }
  _wV(v) {
    if (!(v <= 4294967295 && v >= 0)) fail("E_TOO_LARGE", `Value ${v} does not fit a 32-bit varint`);
    v = v >>> 0;
    if (this.pos + 5 > this.buf.length) this._grow(5);
    const b = this.buf;
    let p = this.pos;
    if (v < 128) {
      b[p] = v;
      this.pos = p + 1;
      return;
    }
    if (v < 16384) {
      b[p] = v & 127 | 128;
      b[p + 1] = v >>> 7;
      this.pos = p + 2;
      return;
    }
    while (v >= 128) {
      b[p++] = v & 127 | 128;
      v >>>= 7;
    }
    b[p++] = v;
    this.pos = p;
  }
  // ── Write: main dispatch ──────────────────────────────────────────
  writeValue(value) {
    switch (typeof value) {
      case "string":
        this._wStrDedup(value);
        return;
      case "number":
        this._wNum(value);
        return;
      case "object":
        if (value === null) this._wTag(T.NULL);
        else this._wObject(value);
        return;
      case "boolean":
        this._wTag(value ? T.TRUE : T.FALSE);
        return;
      case "undefined":
        this._wTag(T.UNDEFINED);
        return;
      case "bigint":
        this._wBigInt(value);
        return;
      case "symbol":
        this._wSymbol(value);
        return;
    }
    if (this._strict) fail("E_UNSUPPORTED", "Functions cannot be serialized (strict mode)");
    this._wTag(this._allowFn ? T.FUNCTION_PLACEHOLDER : T.UNDEFINED);
  }
  // The registration rule must match the reader's slot rule exactly: every object *tag*
  // gets a slot; REFERENCE / BUFFER_REF do not.
  _wObject(value) {
    if (this._dedup) {
      const refs = this.refs, id = refs.get(value);
      if (id !== void 0) {
        this._wTag(T.REFERENCE);
        this._wV(id);
        return;
      }
      refs.set(value, refs.size);
    }
    if (++this._depth > this._maxDepth) {
      fail("E_DEPTH", `Nesting deeper than maxDepth (${this._maxDepth}): cyclic input without object deduplication, or raise maxDepth`);
    }
    if (Array.isArray(value)) {
      if (this._strict) this._checkStrict(value, true);
      this._wArr(value);
    } else if (this._simple && value.constructor === Object) this._wFastPlainObj(value);
    else this._wObj(value);
    this._depth--;
  }
  // Take back the slot of the object being written: what follows is not an object tag.
  _unregister(value) {
    if (this._dedup) this.refs.delete(value);
  }
  _wSymbol(value) {
    const key = Symbol.keyFor(value);
    if (key !== void 0) {
      this._wTag(T.SYMBOL_GLOBAL);
      this._wStrDedup(key);
      return;
    }
    const wk = WELLKNOWN_SYMBOLS.get(value);
    if (wk !== void 0) {
      this._wTag(T.SYMBOL_WELLKNOWN);
      this._wStrDedup(wk);
      return;
    }
    if (value.description === void 0) {
      this._wTag(T.SYMBOL_NO_DESC);
      return;
    }
    this._wTag(T.SYMBOL);
    this._wStrDedup(value.description);
  }
  // ── Write: strings and property names, with dedup ─────────────────
  _wStrRef(id) {
    if (this.pos + 6 > this.buf.length) this._grow(6);
    const b = this.buf, p = this.pos;
    b[p] = T.STRING_REF;
    if (id < 128) {
      b[p + 1] = id;
      this.pos = p + 2;
      return;
    }
    this.pos = p + 1;
    this._wV(id);
  }
  _wStrDedup(value) {
    const len = value.length;
    if (len <= 3 || !this._dedupStr) {
      this._wStr(value);
      return;
    }
    if (len > STR_SHORT) {
      const id2 = this.strings.get(value);
      if (id2 !== void 0) {
        this._wStrRef(id2);
        return;
      }
      this.strings.set(value, this._sn++);
      this._wStr(value);
      return;
    }
    const p = this.pos, id = this._table.intern(value, this._wShort(value, len), this._sn);
    if (id < 0) {
      this._sn++;
      return;
    }
    this.pos = p;
    this._wStrRef(id);
  }
  _wKey(k) {
    const kc = this._keys, last = kc.last;
    let e = kc.next[last];
    if (kc.names[e] !== k) {
      if (kc.skip !== 0) {
        kc.skip--;
        this._wStrDedup(k);
        return;
      }
      const hit = kc.byName.get(k);
      if (hit === void 0) {
        this._wNewKey(k);
        return;
      }
      kc.next[last] = e = hit;
    }
    kc.last = e;
    kc.cold = 0;
    const n = kc.len[e];
    if (n > 3 && this._dedupStr) {
      if (kc.gen[e] === this._gen) {
        this._wStrRef(kc.ref[e]);
        return;
      }
      const id = this._table.intern(k, kc.hash[e], this._sn);
      kc.gen[e] = this._gen;
      if (id >= 0) {
        kc.ref[e] = id;
        this._wStrRef(id);
        return;
      }
      kc.ref[e] = this._sn++;
    }
    if (this.pos + KEY_STRIDE > this.buf.length) this._grow(KEY_STRIDE);
    const dv = this.dv, p = this.pos, src = kc.words, o = e * KEY_STRIDE;
    for (let i = 0; i < n + 2; i += 4) dv.setUint32(p + i, src.getUint32(o + i));
    this.pos = p + n + 2;
  }
  _wNewKey(k) {
    const n = k.length;
    if (n === 0 || n > KEY_MAX) {
      this._wStrDedup(k);
      return;
    }
    const p = this.pos, h = this._wShort(k, n);
    const ascii = this.pos === p + 2 + n;
    if (n > 3 && this._dedupStr) {
      const id = this._table.intern(k, h, this._sn);
      if (id >= 0) {
        this.pos = p;
        this._wStrRef(id);
      } else this._sn++;
    }
    const kc = this._keys;
    if (kc.admits(h) && ascii) {
      const e = kc.add(k, h);
      kc.next[kc.last] = e;
      kc.last = e;
    }
  }
  // ── Write: numbers ────────────────────────────────────────────────
  _wNum(v) {
    if (this.pos + 10 > this.buf.length) this._grow(10);
    const b = this.buf, p = this.pos, iv = v | 0;
    if (v === iv && (v !== 0 || 1 / v > 0)) {
      if (iv >= -128 && iv <= 127) {
        b[p] = T.INT8;
        b[p + 1] = iv;
        this.pos = p + 2;
      } else if (iv >= -32768 && iv <= 32767) {
        b[p] = T.INT16;
        b[p + 1] = iv;
        b[p + 2] = iv >> 8;
        this.pos = p + 3;
      } else {
        b[p] = T.INT32;
        this.dv.setInt32(p + 1, iv, true);
        this.pos = p + 5;
      }
      return;
    }
    const dv = this.dv;
    if (v === v >>> 0 && v !== 0) {
      b[p] = T.UINT32;
      dv.setUint32(p + 1, v, true);
      this.pos = p + 5;
      return;
    }
    if (v === Math.fround(v)) {
      if (v === 0) {
        b[p] = T.NEG_ZERO;
        this.pos = p + 1;
        return;
      }
      if (v === Infinity) {
        b[p] = T.INFINITY;
        this.pos = p + 1;
        return;
      }
      if (v === -Infinity) {
        b[p] = T.NEG_INFINITY;
        this.pos = p + 1;
        return;
      }
      b[p] = T.FLOAT32;
      dv.setFloat32(p + 1, v, true);
      this.pos = p + 5;
      return;
    }
    if (v !== v) {
      b[p] = T.NAN;
      this.pos = p + 1;
      return;
    }
    if (v >= -140737488355328 && v < 140737488355328 && Math.floor(v) === v) {
      const hi = Math.floor(v / 4294967296);
      b[p] = T.INT48;
      dv.setUint32(p + 1, v - hi * 4294967296, true);
      dv.setInt16(p + 5, hi, true);
      this.pos = p + 7;
      return;
    }
    b[p] = T.FLOAT64;
    dv.setFloat64(p + 1, v, true);
    this.pos = p + 9;
  }
  // ── Write: bigint ─────────────────────────────────────────────────
  _wBigInt(v) {
    if (this.pos + 10 > this.buf.length) this._grow(10);
    const neg = v < 0n, abs = neg ? -v : v;
    if (abs <= 0x7FFFFFFFFFFFFFFFn) {
      this.buf[this.pos++] = neg ? T.BIGINT_NEG_SMALL : T.BIGINT_POS_SMALL;
      this.dv.setBigInt64(this.pos, v, true);
      this.pos += 8;
      return;
    }
    this.buf[this.pos++] = neg ? T.BIGINT_NEG_LARGE : T.BIGINT_POS_LARGE;
    const hex = abs.toString(16), byteCount = hex.length + 1 >> 1;
    this._wV(byteCount);
    this._grow(byteCount + 8);
    const start = this.pos, dv = this.dv;
    let p = start;
    if (byteCount <= 1024) {
      for (let t = abs; p < start + byteCount; p += 8) {
        dv.setBigUint64(p, BigInt.asUintN(64, t), true);
        t >>= 64n;
      }
    } else {
      for (let e = hex.length; e > 0; e -= 16, p += 8) dv.setBigUint64(p, BigInt("0x" + hex.slice(Math.max(e - 16, 0), e)), true);
    }
    this.pos = start + byteCount;
  }
  // ── Write: strings ────────────────────────────────────────────────
  _wStr(value) {
    const len = value.length;
    if (len === 0) {
      this._wTag(T.STRING_EMPTY);
      return;
    }
    if (len > 64 && value.charCodeAt(0) === 100 && value.charCodeAt(4) === 58 && value.startsWith("data:") && this._wDataUri(value, len)) return;
    if (len >= ENC_NATIVE_MIN) {
      this._wLong(value, len);
      return;
    }
    if (this.pos + len * 3 + 4 > this.buf.length) this._grow(len * 3 + 4);
    const b = this.buf, p = this.pos, d = p + 2;
    for (let i = 0; i < len; i++) {
      const c = value.charCodeAt(i);
      if (c > 127) {
        this._wShortUtf8(value, len, i, 0);
        return;
      }
      b[d + i] = c;
    }
    b[p] = len < 16 ? T.STRING_ASCII_TINY : T.STRING_ASCII_SHORT;
    b[p + 1] = len;
    this.pos = d + len;
  }
  // Copies a string of up to STR_SHORT characters and returns its hash, in one pass.
  _wShort(value, len) {
    if (this.pos + len * 3 + 4 > this.buf.length) this._grow(len * 3 + 4);
    const b = this.buf, p = this.pos, d = p + 2;
    let h = len;
    for (let i = 0; i < len; i++) {
      const c = value.charCodeAt(i);
      if (c > 127) return this._wShortUtf8(value, len, i, h);
      b[d + i] = c;
      h = Math.imul(h ^ c, STR_MUL);
    }
    b[p] = len < 16 ? T.STRING_ASCII_TINY : T.STRING_ASCII_SHORT;
    b[p + 1] = len;
    this.pos = d + len;
    return h;
  }
  // Continues _wShort at the first non-ASCII character `i`; the ASCII prefix is already in place.
  _wShortUtf8(value, len, i, h) {
    const b = this.buf, p = this.pos, d = p + 2;
    let o = d + i;
    for (; i < len; i++) {
      let c = value.charCodeAt(i);
      h = Math.imul(h ^ c, STR_MUL);
      if (c < 128) b[o++] = c;
      else if (c < 2048) {
        b[o++] = 192 | c >> 6;
        b[o++] = 128 | c & 63;
      } else if (c < 55296 || c > 57343) {
        b[o++] = 224 | c >> 12;
        b[o++] = 128 | c >> 6 & 63;
        b[o++] = 128 | c & 63;
      } else {
        const lo = c < 56320 && i + 1 < len ? value.charCodeAt(i + 1) : 0;
        if (lo < 56320 || lo > 57343) {
          for (i++; i < len; i++) h = Math.imul(h ^ value.charCodeAt(i), STR_MUL);
          this._wUtf16(value, len);
          return h;
        }
        h = Math.imul(h ^ lo, STR_MUL);
        i++;
        c = 65536 + ((c & 1023) << 10) + (lo & 1023);
        b[o++] = 240 | c >> 18;
        b[o++] = 128 | c >> 12 & 63;
        b[o++] = 128 | c >> 6 & 63;
        b[o++] = 128 | c & 63;
      }
    }
    const bl = o - d;
    if (bl < 256) {
      b[p] = bl < 16 ? T.STRING_UTF8_TINY : T.STRING_UTF8_SHORT;
      b[p + 1] = bl;
    } else {
      b.copyWithin(d + 1, d, o++);
      b[p] = T.STRING_UTF8_LONG;
      b[p + 1] = bl & 127 | 128;
      b[p + 2] = bl >> 7;
    }
    this.pos = o;
    return h;
  }
  // Native encoder. Reserves room for ASCII, the common case, and extends only if needed.
  _wLong(value, len) {
    if (!_isWellFormed(value)) {
      this._wUtf16(value, len);
      return;
    }
    const hl = len >= 1024 ? 6 : len >= 256 ? 3 : 2;
    this._grow(hl + len);
    const p = this.pos;
    let d = p + hl;
    const r = _enc.encodeInto(value, this.buf.subarray(d));
    let bl = r.written;
    if (r.read < len) {
      this.pos = d + bl;
      this._grow((len - r.read) * 3);
      this.pos = p;
      bl += _enc.encodeInto(value.slice(r.read), this.buf.subarray(d + bl)).written;
    }
    const ascii = bl === len;
    if (len >= 1024) {
      this.buf[p] = ascii ? T.STRING_ASCII_LONG : T.STRING_UTF8_LONG;
      _patchV(this.buf, p + 1, bl, 5);
    } else if (bl < 256) {
      this.buf[p] = ascii ? T.STRING_ASCII_SHORT : T.STRING_UTF8_SHORT;
      this.buf[p + 1] = bl;
    } else {
      if (hl === 2) {
        this.pos = d + bl;
        this._grow(1);
        this.buf.copyWithin(d + 1, d, d + bl);
        d++;
      }
      this.buf[p] = ascii ? T.STRING_ASCII_LONG : T.STRING_UTF8_LONG;
      this.buf[p + 1] = bl & 127 | 128;
      this.buf[p + 2] = bl >> 7;
    }
    this.pos = d + bl;
  }
  // UTF-16LE for strings that contain lone surrogates (UTF-8 cannot represent them).
  _wUtf16(value, len) {
    this._grow(6 + len * 2);
    this.buf[this.pos++] = T.STRING_UTF16;
    this._wV(len);
    const b = this.buf;
    let p = this.pos;
    for (let i = 0; i < len; i++) {
      const c = value.charCodeAt(i);
      b[p++] = c;
      b[p++] = c >>> 8;
    }
    this.pos = p;
  }
  // data:<mime>;base64,<payload> -> [tag][varint headerLen][header ASCII][varint binLen][bytes]
  _wDataUri(value, len) {
    const m = value.indexOf(";base64,", 5);
    if (m <= 5) return false;
    const ps = m + 8;
    if (len - ps < _DATA_URI_MIN_PAYLOAD) return false;
    for (let i = 5; i < m; i++) if (value.charCodeAt(i) > 127) return false;
    const bin = _b64Len(value, ps, len);
    if (bin < 0) return false;
    this._grow(12 + ps + bin);
    const start = this.pos;
    this.buf[this.pos++] = T.STRING_DATA_URI_B64;
    this._wV(ps);
    const b = this.buf, p = this.pos;
    for (let i = 0; i < ps; i++) b[p + i] = value.charCodeAt(i);
    this.pos = p + ps;
    this._wV(bin);
    if (!_b64DecodeInto(value, ps, len, b, this.pos, bin)) {
      this.pos = start;
      return false;
    }
    this.pos += bin;
    return true;
  }
  // ── Write: objects (dispatch) ─────────────────────────────────────
  _wObj(value) {
    const ctor = value.constructor;
    if (this._strict) this._checkStrict(value, false);
    if (ctor === Object) {
      if (this._allowFn || this._scanDescs) this._wPlainObj(value);
      else this._wFastPlainObj(value);
      return;
    }
    let t = CTOR_MAP.get(ctor);
    const exact = t !== void 0;
    if (!exact) t = _classify(value);
    if (t !== void 0) {
      const g = t & 240;
      if (g === 96) {
        if (ArrayBuffer.isView(value)) {
          this._wTypedArr(value, t);
          return;
        }
      } else if (g === 160) {
        if (_isErrorObject(value)) {
          this._wError(value, t, !exact);
          return;
        }
      } else if (t === T.DATE) {
        const time = _dateValue(value);
        if (time !== void 0) {
          this._grow(9);
          if (time !== time) {
            this.buf[this.pos++] = T.DATE_INVALID;
          } else {
            this.buf[this.pos++] = T.DATE;
            this.dv.setFloat64(this.pos, time, true);
            this.pos += 8;
          }
          return;
        }
      } else if (t === T.REGEXP) {
        let src, flags;
        try {
          src = value.source;
          flags = value.flags;
        } catch (e) {
          src = void 0;
        }
        if (typeof src === "string" && typeof flags === "string") {
          this._wTag(T.REGEXP);
          this._wStrDedup(src);
          this._wStrDedup(flags);
          return;
        }
      } else if (t === T.MAP) {
        if (_isMap(value)) {
          this._wTag(T.MAP);
          this._wV(value.size);
          for (const [k, v] of value) {
            this.writeValue(k);
            this.writeValue(v);
          }
          return;
        }
      } else if (t === T.SET) {
        if (_isSet(value)) {
          this._wTag(T.SET);
          this._wV(value.size);
          for (const item of value) this.writeValue(item);
          return;
        }
      } else if (t === T.ARRAYBUFFER || t === T.SHAREDARRAYBUFFER) {
        const n = _bufferLength(value, t);
        if (n !== void 0) {
          if (this._shareBufs) {
            const bid = this.buffers.get(value);
            if (bid !== void 0) {
              this._unregister(value);
              this._wTag(T.BUFFER_REF);
              this._wV(bid);
              return;
            }
          }
          this._wTag(t);
          this._wV(n);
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
  // strict mode: refuse whatever would be dropped, evaluated or come back as another class.
  _checkStrict(value, isArray) {
    const no = (what) => fail("E_UNSUPPORTED", `${what} (strict mode)`);
    const proto = Object.getPrototypeOf(value);
    if (!isArray && (proto === null || Object.getPrototypeOf(proto) === null)) {
      if (this._scanDescs || this.options.assumePlainObjects) return;
      if (Object.getOwnPropertySymbols(value).length !== 0) no("Symbol-keyed properties would be dropped");
      const names = Object.getOwnPropertyNames(value);
      for (let i = 0; i < names.length; i++) {
        const d = Object.getOwnPropertyDescriptor(value, names[i]);
        if (d.get || d.set) no(`Property "${names[i]}" is an accessor`);
        if (!d.enumerable) no(`Non-enumerable property "${names[i]}" would be dropped`);
      }
      return;
    }
    const ctor = value.constructor, t = isArray ? 0 : CTOR_MAP.get(ctor) || _classify(value);
    if (t === void 0) {
      if (ctor === Object) no("An object with a custom prototype would lose it");
      return;
    }
    const g = t & 240, isTA = g === 96 && t !== T.DATAVIEW;
    if (g === 160) return;
    if (_protoDepth(value) > (isTA ? 3 : 2)) no(`${ctor && ctor.name || "A subclass instance"} would lose its class`);
    if (Object.getOwnPropertySymbols(value).length !== 0) no("Symbol-keyed properties would be dropped");
    if (isTA) return;
    const keys = Object.keys(value), k = keys[keys.length - 1];
    if (k !== void 0 && !(isArray && String(k >>> 0) === k && k >>> 0 !== 4294967295)) no(`Extra property "${k}" would be dropped`);
  }
  // ── Write: arrays ─────────────────────────────────────────────────
  _wArr(arr) {
    const len = arr.length;
    if (len === 0) {
      this._wTag(T.ARRAY_EMPTY);
      return;
    }
    if (len <= 16 || arr.includes(void 0)) {
      for (let i = 0; i < len; i++) {
        if (arr[i] === void 0 && !(i in arr)) {
          this._wSparseArr(arr, len);
          return;
        }
      }
    }
    if (this._pack && len >= 8 && typeof arr[0] === "number" && this._wPackedArr(arr, len)) return;
    this._wTag(T.ARRAY_DENSE);
    this._wV(len);
    for (let i = 0; i < len; i++) this.writeValue(arr[i]);
  }
  _wSparseArr(arr, len) {
    const keys = Object.keys(arr), idx = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], n = +k;
      if (n >= 0 && n < len && Number.isInteger(n) && String(n) === k) idx.push(n);
    }
    idx.sort((a, b) => a - b);
    this._wTag(T.ARRAY_SPARSE);
    this._wV(len);
    this._wV(idx.length);
    for (let i = 0; i < idx.length; i++) {
      this._wV(idx[i]);
      this.writeValue(arr[idx[i]]);
    }
  }
  // Returns false (nothing written) if any element is not a number.
  _wPackedArr(arr, len) {
    let min = 0, max = 0, i = 0, type;
    for (; i < len; i++) {
      const v = arr[i];
      if (typeof v !== "number") return false;
      if (v !== (v | 0) || v === 0 && 1 / v < 0) break;
      if (v < min) min = v;
      else if (v > max) max = v;
    }
    if (i === len) type = min >= -128 && max <= 127 ? T.ARRAY_PACKED_I8 : min >= -32768 && max <= 32767 ? T.ARRAY_PACKED_I16 : T.ARRAY_PACKED_I32;
    else {
      type = T.ARRAY_PACKED_F32;
      for (i = 0; i < len; i++) {
        const v = arr[i];
        if (typeof v !== "number") return false;
        if (Math.fround(v) !== v) {
          type = T.ARRAY_PACKED_F64;
          break;
        }
      }
      for (; i < len; i++) if (typeof arr[i] !== "number") return false;
    }
    const es = BPE[type], tb = len * es;
    this._grow(6 + tb);
    this.buf[this.pos++] = type;
    this._wV(len);
    const b = this.buf, dv = this.dv, p = this.pos;
    switch (type) {
      case T.ARRAY_PACKED_I8:
        for (let i2 = 0; i2 < len; i2++) b[p + i2] = arr[i2];
        break;
      case T.ARRAY_PACKED_I16:
        for (let i2 = 0; i2 < len; i2++) dv.setInt16(p + 2 * i2, arr[i2], true);
        break;
      case T.ARRAY_PACKED_I32:
        for (let i2 = 0; i2 < len; i2++) dv.setInt32(p + 4 * i2, arr[i2], true);
        break;
      case T.ARRAY_PACKED_F32:
        for (let i2 = 0; i2 < len; i2++) dv.setFloat32(p + 4 * i2, arr[i2], true);
        break;
      case T.ARRAY_PACKED_F64:
        for (let i2 = 0; i2 < len; i2++) dv.setFloat64(p + 8 * i2, arr[i2], true);
        break;
    }
    this.pos = p + tb;
    return true;
  }
  // ── Write: typed arrays / DataView ────────────────────────────────
  // [tag][flag][varint byteOffset][varint length][bytes]     flag 0: whole buffer, registered
  // [tag][1][varint bufId][varint byteOffset][varint length]  flag 1: view over an already-emitted buffer
  //                                                          flag 2: a slice; not registered (independent copy on read)
  _wTypedArr(arr, type) {
    const tb = arr.byteLength, len = type === T.DATAVIEW ? tb : arr.length;
    const buffer = arr.buffer;
    this._grow(2);
    this.buf[this.pos++] = type;
    let flag = 2;
    if (this._shareBufs) {
      const bid = this.buffers.get(buffer);
      if (bid !== void 0) {
        this.buf[this.pos++] = 1;
        this._wV(bid);
        this._wV(arr.byteOffset);
        this._wV(len);
        return;
      }
      if (arr.byteOffset === 0 && tb === buffer.byteLength) {
        this.buffers.set(buffer, this.buffers.size);
        flag = 0;
      }
    }
    this.buf[this.pos++] = flag;
    this._wV(arr.byteOffset);
    this._wV(len);
    this._grow(tb);
    this.buf.set(new Uint8Array(buffer, arr.byteOffset, tb), this.pos);
    if (!LE && type !== T.DATAVIEW) _swapBytes(this.buf, this.pos, tb, BPE[type]);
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
    if (custom) {
      this.buf[this.pos++] = T.CUSTOM_ERROR;
      this.buf[this.pos++] = base;
      this._wStrDedup(String(value.name));
    } else {
      this.buf[this.pos++] = base;
    }
    const msg = value.message, stack = value.stack;
    this._wStrDedup(typeof msg === "string" ? msg : msg === void 0 ? "" : String(msg));
    this._wStrDedup(typeof stack === "string" ? stack : "");
    if (base === T.AGGREGATE_ERROR) {
      const errs = Array.isArray(value.errors) ? value.errors : [];
      this._wV(errs.length);
      for (let i = 0; i < errs.length; i++) this.writeValue(errs[i]);
    }
    const hasCause = "cause" in value;
    this._wTag(hasCause ? 1 : 0);
    if (hasCause) this.writeValue(value.cause);
    const keys = Object.keys(value).filter((k) => k !== "message" && k !== "stack" && k !== "cause");
    this._wProps(value, keys);
  }
  // ── Write: plain objects ──────────────────────────────────────────
  // [OBJECT_LITERAL][varint count][key value]*, or [OBJECT_EMPTY]. Function values are skipped
  // unless allowFunction. for-in hands V8 the property offsets along with the names, which makes
  // the values about three times cheaper to read than through Object.keys().
  // This function and _wObject are what a deeply nested value fills the stack with: keep them small.
  _wFastPlainObj(obj) {
    if (this._sortKeys) {
      this._wNamedProps(obj, Object.keys(obj).sort());
      return;
    }
    if (this.pos + 2 > this.buf.length) this._grow(2);
    const cp = this.pos + 1;
    this.buf[cp - 1] = T.OBJECT_LITERAL;
    this.pos = cp + 1;
    let n = 0, skipped = false;
    for (const k in obj) {
      if (!_hasOwn.call(obj, k)) continue;
      const v = obj[k];
      if (typeof v === "function" && !this._allowFn) {
        this._skipFunction(k);
        skipped = true;
        continue;
      }
      this._wKey(k);
      this.writeValue(v);
      n++;
    }
    if (n >= 128) this._widenCount(cp, n);
    else if (n > 0 || skipped) this.buf[cp] = n;
    else {
      this.buf[cp - 1] = T.OBJECT_EMPTY;
      this.pos = cp;
    }
  }
  _skipFunction(k) {
    if (this._strict) fail("E_UNSUPPORTED", `Property "${k}" is a function (strict mode)`);
  }
  // More than 127 properties: open a gap for the rest of the count.
  _widenCount(cp, n) {
    let w = 2;
    for (let x = n >>> 14; x !== 0; x >>>= 7) w++;
    this._grow(w - 1);
    this.buf.copyWithin(cp + w, cp + 1, this.pos);
    this.pos += w - 1;
    _patchV(this.buf, cp, n, w);
  }
  _wNamedProps(obj, keys) {
    if (keys.length === 0) {
      this._wTag(T.OBJECT_EMPTY);
      return;
    }
    this._wTag(T.OBJECT_LITERAL);
    this._wProps(obj, keys);
  }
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
        this._skipFunction(k);
        continue;
      }
      this._wKey(k);
      this.writeValue(v);
      written++;
    }
    if (written !== n) _patchV(this.buf, cp, written, cw);
  }
  _wPlainObj(obj) {
    const proto = Object.getPrototypeOf(obj), ctor = obj.constructor;
    const isPlain = ctor === Object || proto === Object.prototype || proto === null || Object.getPrototypeOf(proto) === null && typeof ctor === "function" && ctor.name === "Object";
    if (!isPlain) {
      if (this._strict) fail("E_UNSUPPORTED", `Cannot serialize an instance of ${typeof ctor === "function" && ctor.name || "an unknown class"} (strict mode)`);
      const prim = _unbox(obj);
      if (prim !== void 0) {
        this._unregister(obj);
        this.writeValue(prim);
        return;
      }
      this._wConstructorObj(obj);
      return;
    }
    if (this._scanDescs) {
      const names = Object.getOwnPropertyNames(obj), syms = Object.getOwnPropertySymbols(obj);
      let complex = syms.length > 0;
      if (!complex) {
        for (let i = 0; i < names.length; i++) {
          const d = Object.getOwnPropertyDescriptor(obj, names[i]);
          if (d.get || d.set || !d.enumerable || !d.writable || !d.configurable) {
            complex = true;
            break;
          }
        }
      }
      if (complex) {
        this._wDescriptorObj(obj, syms.length ? names.concat(syms) : names);
        return;
      }
    }
    this._wFastPlainObj(obj);
  }
  // [tag][varint count]([key][flags][value])*   flags: 1 enumerable, 2 writable, 4 configurable
  _wDescriptorObj(obj, allKeys) {
    this._wTag(T.OBJECT_WITH_DESCRIPTORS);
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
      this._wTag((d.enumerable ? 1 : 0) | (d.writable ? 2 : 0) | (d.configurable ? 4 : 0));
      this.writeValue(d.value);
      written++;
    }
    if (written !== allKeys.length) _patchV(this.buf, cp, written, cw);
  }
  // Class instances: [tag][ctor name][varint count][key value]*. Read back as a plain
  // object carrying the name under ctorSymbol; restoring the prototype is the caller's job.
  _wConstructorObj(obj) {
    this._wTag(T.OBJECT_CONSTRUCTOR);
    const ctor = obj.constructor;
    this._wStrDedup(typeof ctor === "function" && typeof ctor.name === "string" ? ctor.name : "");
    const keys = Object.keys(obj);
    if (this._sortKeys) keys.sort();
    this._wProps(obj, keys);
  }
  // ══════════════════════════════════════════════════════════════════
  // ── DESERIALIZATION ───────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════
  _need(n) {
    if (this.pos + n > this.end) fail("E_TRUNCATED", `Unexpected end of data at offset ${this.pos}`);
  }
  _corrupt(what) {
    fail("E_CORRUPT", `${what} at offset ${this.pos}`);
  }
  _enter() {
    if (++this._depth > this._maxDepth) fail("E_DEPTH", `Nesting deeper than maxDepth (${this._maxDepth})`);
  }
  readValue() {
    if (this.pos >= this.end) fail("E_TRUNCATED", `Unexpected end of data at offset ${this.pos}`);
    const type = this.buffer[this.pos++];
    switch (type >> 4) {
      // dense 0..15: compiled to a jump table
      case 0:
        if (type === T.NULL) return null;
        if (type === T.UNDEFINED) return void 0;
        if (type === T.FALSE) return false;
        if (type === T.TRUE) return true;
        return this._unknown(type);
      case 1:
        return this._rNum(type);
      case 2:
        return this._rBigInt(type);
      case 3:
        return type === T.STRING_REF ? this._rStrRef() : this._rStr(type);
      case 4:
        return this._rArr(type, this._ri++);
      case 5:
        return this._rObj(type, this._ri++);
      case 13:
        return this._rRef(type);
      case 14:
        return this._rSpecial(type);
    }
    return this._rBuiltIn(type);
  }
  _unknown(type) {
    this.pos--;
    this._corrupt(`Unknown type tag 0x${type.toString(16)}`);
  }
  _rRef(type) {
    if (type !== T.REFERENCE && type !== T.CIRCULAR_REF) this._unknown(type);
    const id = this._rV();
    if (id >= this._ri || !this._trackRefs) this._corrupt(`Bad object reference #${id}`);
    return this._refs[id];
  }
  // Everything that is neither a primitive nor a plain container. Each object tag takes one slot.
  _rBuiltIn(type) {
    switch (type >> 4) {
      case 6: {
        const slot = this._ri++;
        const v = this._rTypedArr(type);
        if (this._trackRefs) this._refs[slot] = v;
        return v;
      }
      case 7: {
        if (type === T.BUFFER_REF) {
          const id = this._rV();
          if (id >= this._bi) this._corrupt(`Bad buffer reference #${id}`);
          return this._bufs[id];
        }
        if (type !== T.ARRAYBUFFER && type !== T.SHAREDARRAYBUFFER) break;
        const slot = this._ri++;
        const v = this._rArrayBuf(type);
        if (this._trackRefs) this._refs[slot] = v;
        this._bufs[this._bi++] = v;
        return v;
      }
      case 8:
        if (type !== T.MAP && type !== T.SET) break;
        return this._rCollection(type === T.MAP, this._ri++);
      case 9: {
        if (type !== T.DATE && type !== T.DATE_INVALID) break;
        const slot = this._ri++;
        let d;
        if (type === T.DATE_INVALID) d = /* @__PURE__ */ new Date(NaN);
        else {
          this._need(8);
          d = new Date(this.view.getFloat64(this.pos, true));
          this.pos += 8;
        }
        if (this._trackRefs) this._refs[slot] = d;
        return d;
      }
      case 10: {
        const slot = this._ri++;
        this._enter();
        const err = this._ver >= 8 ? this._rError(type, slot) : this._rErrorLegacy(type, slot);
        this._depth--;
        return err;
      }
      case 11: {
        if (type !== T.REGEXP) break;
        const slot = this._ri++;
        const src = this.readValue(), flags = this.readValue();
        if (typeof src !== "string" || typeof flags !== "string") this._corrupt("Bad RegExp");
        let re;
        try {
          re = new RegExp(src, flags);
        } catch (e) {
          this._corrupt("Bad RegExp");
        }
        if (this._trackRefs) this._refs[slot] = re;
        return re;
      }
      case 12: {
        if (type !== T.BLOB && type !== T.FILE) break;
        const slot = this._ri++;
        this._rV();
        this._rV();
        const v = { _type: "Binary" };
        if (this._trackRefs) this._refs[slot] = v;
        return v;
      }
      case 15:
        if (type === T.FUNCTION_PLACEHOLDER) return this._allowFn ? _placeholderFn : void 0;
        break;
    }
    this._unknown(type);
  }
  // ── Read: varint ──────────────────────────────────────────────────
  _rV() {
    const b = this.buffer;
    let p = this.pos, byte = b[p++];
    if (!(byte & 128)) {
      if (p > this.end) fail("E_TRUNCATED", "Unexpected end of data");
      this.pos = p;
      return byte;
    }
    let val = byte & 127, shift = 7;
    do {
      if (shift > 28) this._corrupt("Varint too long");
      byte = b[p++];
      val |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    if (p > this.end) fail("E_TRUNCATED", "Unexpected end of data");
    this.pos = p;
    return val >>> 0;
  }
  // ── Read: property names ──────────────────────────────────────────
  _rStrRef() {
    const id = this._rV();
    if (id >= this._si || !this._trackStrs) this._corrupt(`Bad string reference #${id}`);
    return this._strs[id];
  }
  // Names are strings (or symbols in descriptor objects); a narrower dispatch than readValue.
  _rKey() {
    const b = this.buffer, p = this.pos;
    if (p >= this.end) fail("E_TRUNCATED", "Unexpected end of data");
    const type = b[p];
    if (type === T.STRING_REF) {
      this.pos = p + 1;
      return this._rStrRef();
    }
    if (type === T.STRING_ASCII_TINY || type === T.STRING_ASCII_SHORT) {
      const n = b[p + 1];
      if (n <= KEY_MAX && p + 2 + n <= this.end) {
        const kc = this._keys, e = kc.find(b, p + 2, n);
        if (e !== 0) {
          const k = kc.names[e];
          this.pos = p + 2 + n;
          if (n > 3) {
            if (this._trackStrs) this._strs[this._si] = k;
            this._si++;
          }
          return k;
        }
      }
    }
    this.pos = p + 1;
    const g = type & 240;
    if (g === 48) return this._rStr(type);
    if (g === 224) return this._rSpecial(type);
    this.pos--;
    this._corrupt(`Expected a property key, got tag 0x${type.toString(16)}`);
  }
  // ── Read: containers ──────────────────────────────────────────────
  // Containers are registered BEFORE they are filled: that is how cycles resolve.
  _rArr(type, slot) {
    if (type !== T.ARRAY_DENSE) return this._rOtherArr(type, slot);
    const n = this._rV();
    this._need(n);
    const arr = n <= MAX_PREALLOC ? new Array(n) : [];
    if (this._trackRefs) this._refs[slot] = arr;
    this._enter();
    for (let i = 0; i < n; i++) arr[i] = this.readValue();
    this._depth--;
    return arr;
  }
  _rOtherArr(type, slot) {
    const arr = type >= T.ARRAY_PACKED_I8 && type <= T.ARRAY_PACKED_F64 ? this._rPacked(type) : [];
    if (this._trackRefs) this._refs[slot] = arr;
    if (type !== T.ARRAY_SPARSE) {
      if (type !== T.ARRAY_EMPTY && !(type >= T.ARRAY_PACKED_I8 && type <= T.ARRAY_PACKED_F64)) this._unknown(type);
      return arr;
    }
    this._enter();
    const len = this._rV(), c = this._rV();
    if (c > len) this._corrupt("Sparse array has more entries than length");
    arr.length = len;
    for (let i = 0; i < c; i++) {
      const idx = this._rV();
      if (idx >= len) this._corrupt("Sparse array index out of range");
      arr[idx] = this.readValue();
    }
    this._depth--;
    return arr;
  }
  _rObj(type, slot) {
    const obj = {};
    if (this._trackRefs) this._refs[slot] = obj;
    if (type === T.OBJECT_EMPTY) return obj;
    this._enter();
    if (type === T.OBJECT_LITERAL) {
      const n = this._rV();
      for (let i = 0; i < n; i++) {
        const k = this._rKey();
        _setProp(obj, k, this.readValue());
      }
    } else this._rOtherObj(obj, type);
    this._depth--;
    return obj;
  }
  _rProps(obj) {
    const n = this._rV();
    for (let i = 0; i < n; i++) {
      const k = this._rKey();
      _setProp(obj, k, this.readValue());
    }
  }
  _rCollection(isMap, slot) {
    const col = isMap ? /* @__PURE__ */ new Map() : /* @__PURE__ */ new Set();
    if (this._trackRefs) this._refs[slot] = col;
    this._enter();
    const n = this._rV();
    if (isMap) for (let i = 0; i < n; i++) {
      const k = this.readValue();
      col.set(k, this.readValue());
    }
    else for (let i = 0; i < n; i++) col.add(this.readValue());
    this._depth--;
    return col;
  }
  _rPacked(type) {
    const n = this._rV(), es = BPE[type], tb = n * es;
    this._need(tb);
    const arr = new Array(n), b = this.buffer, dv = this.view, p = this.pos;
    switch (type) {
      case T.ARRAY_PACKED_I8:
        for (let i = 0; i < n; i++) arr[i] = b[p + i] << 24 >> 24;
        break;
      case T.ARRAY_PACKED_I16:
        for (let i = 0; i < n; i++) arr[i] = dv.getInt16(p + 2 * i, true);
        break;
      case T.ARRAY_PACKED_I32:
        for (let i = 0; i < n; i++) arr[i] = dv.getInt32(p + 4 * i, true);
        break;
      case T.ARRAY_PACKED_F32:
        for (let i = 0; i < n; i++) arr[i] = dv.getFloat32(p + 4 * i, true);
        break;
      case T.ARRAY_PACKED_F64:
        for (let i = 0; i < n; i++) arr[i] = dv.getFloat64(p + 8 * i, true);
        break;
    }
    this.pos = p + tb;
    return arr;
  }
  _rOtherObj(obj, type) {
    switch (type) {
      case T.OBJECT_PLAIN:
        this._rProps(obj);
        return;
      case T.OBJECT_WITH_DESCRIPTORS: {
        const n = this._rV();
        for (let i = 0; i < n; i++) {
          const key = this._rKey();
          this._need(1);
          const flags = this.buffer[this.pos++];
          if (flags & 24) {
            if (flags & 8) this.readValue();
            if (flags & 16) this.readValue();
            continue;
          }
          const value = this.readValue();
          if (_hasOwn.call(obj, key)) this._corrupt("Duplicate property");
          Object.defineProperty(obj, key, { value, enumerable: !!(flags & 1), writable: !!(flags & 2), configurable: !!(flags & 4) });
        }
        return;
      }
      case T.OBJECT_WITH_METHODS: {
        const n = this._rV();
        for (let i = 0; i < n; i++) {
          const key = this._rKey();
          this._need(1);
          const isFunc = this.buffer[this.pos++];
          if (!isFunc) {
            _setProp(obj, key, this.readValue());
            continue;
          }
          if (this.pos < this.end && this.buffer[this.pos] === T.FUNCTION_PLACEHOLDER) this.pos++;
          else {
            this.readValue();
            this.readValue();
          }
          _setProp(obj, key, this._allowFn ? _placeholderFn : void 0);
        }
        return;
      }
      case T.OBJECT_CONSTRUCTOR: {
        const name = this.readValue();
        if (typeof name !== "string") this._corrupt("Bad constructor name");
        this._rProps(obj);
        obj[ctorSymbol] = name;
        return;
      }
    }
    this._unknown(type);
  }
  // ── Read: numbers ─────────────────────────────────────────────────
  _rNum(type) {
    const p = this.pos, dv = this.view;
    switch (type) {
      case T.INT8:
        this._need(1);
        this.pos = p + 1;
        return this.buffer[p] << 24 >> 24;
      case T.INT16:
        this._need(2);
        this.pos = p + 2;
        return dv.getInt16(p, true);
      case T.INT32:
        this._need(4);
        this.pos = p + 4;
        return dv.getInt32(p, true);
      case T.UINT32:
        this._need(4);
        this.pos = p + 4;
        return dv.getUint32(p, true);
      case T.FLOAT32:
        this._need(4);
        this.pos = p + 4;
        return dv.getFloat32(p, true);
      case T.FLOAT64:
        this._need(8);
        this.pos = p + 8;
        return dv.getFloat64(p, true);
      case T.INT48:
        this._need(6);
        this.pos = p + 6;
        return dv.getInt16(p + 4, true) * 4294967296 + dv.getUint32(p, true);
      case T.NAN:
        return NaN;
      case T.INFINITY:
        return Infinity;
      case T.NEG_INFINITY:
        return -Infinity;
      case T.NEG_ZERO:
        return -0;
    }
    this.pos--;
    this._corrupt(`Unknown number tag 0x${type.toString(16)}`);
  }
  // ── Read: bigint ──────────────────────────────────────────────────
  _rBigInt(type) {
    if (type === T.BIGINT_POS_SMALL || type === T.BIGINT_NEG_SMALL) {
      this._need(8);
      const v2 = this.view.getBigInt64(this.pos, true);
      this.pos += 8;
      return v2;
    }
    if (type !== T.BIGINT_POS_LARGE && type !== T.BIGINT_NEG_LARGE) {
      this.pos--;
      this._corrupt("Unknown bigint tag");
    }
    const neg = type === T.BIGINT_NEG_LARGE;
    const n = this._rV();
    this._need(n);
    const b = this.buffer, p = this.pos;
    let v = 0n;
    if (n <= 1024) {
      const full = n >> 3, tail = n & 7;
      for (let i = tail - 1; i >= 0; i--) v = v << 8n | BigInt(b[p + full * 8 + i]);
      for (let c = full - 1; c >= 0; c--) v = v << 64n | this.view.getBigUint64(p + c * 8, true);
    } else {
      const hex = new Uint8Array(n * 2);
      for (let i = 0, o = 2 * n; i < n; i++) {
        const c = b[p + i], lo = c & 15, hi = c >> 4;
        hex[--o] = lo < 10 ? 48 + lo : 87 + lo;
        hex[--o] = hi < 10 ? 48 + hi : 87 + hi;
      }
      try {
        v = BigInt("0x" + _dec.decode(hex));
      } catch (e) {
        fail("E_UNSUPPORTED", `A BigInt of ${n} bytes is more than this engine can hold`);
      }
    }
    this.pos = p + n;
    return neg ? -v : v;
  }
  // ── Read: strings ─────────────────────────────────────────────────
  _rStr(type) {
    if (type === T.STRING_EMPTY) return "";
    const b = this.buffer;
    let str;
    if (type === T.STRING_DATA_URI_B64) {
      const hl = this._rV();
      this._need(hl);
      const header = _charsToString(b, this.pos, hl);
      this.pos += hl;
      const bl = this._rV();
      this._need(bl);
      str = header + _b64EncodeFrom(b, this.pos, bl);
      this.pos += bl;
    } else if (type === T.STRING_UTF16) {
      const n = this._rV();
      this._need(n * 2);
      str = _utf16Str(b, this.pos, n);
      this.pos += n * 2;
    } else {
      let len;
      switch (type) {
        case T.STRING_ASCII_TINY:
        case T.STRING_ASCII_SHORT:
        case T.STRING_UTF8_TINY:
        case T.STRING_UTF8_SHORT:
          this._need(1);
          len = b[this.pos++];
          break;
        case T.STRING_ASCII_LONG:
        case T.STRING_UTF8_LONG:
          len = this._rV();
          break;
        default:
          this.pos--;
          this._corrupt(`Unknown string tag 0x${type.toString(16)}`);
      }
      this._need(len);
      const p = this.pos;
      if (len >= DEC_NATIVE_MIN) str = _dec.decode(b.subarray(p, p + len));
      else if (type <= T.STRING_ASCII_LONG) str = _asciiStr(b, p, len);
      else str = _utf8Str(b, p, len) || _dec.decode(b.subarray(p, p + len));
      this.pos = p + len;
    }
    if (str.length > 3) {
      if (this._trackStrs) this._strs[this._si] = str;
      this._si++;
    }
    return str;
  }
  // ── Read: typed arrays / DataView ─────────────────────────────────
  _rTypedArr(type) {
    const Ctor = TCTOR[type];
    if (!Ctor) {
      if (BPE[type] === void 0) {
        this.pos--;
        this._corrupt(`Unknown type tag 0x${type.toString(16)}`);
      }
      fail("E_UNSUPPORTED", `${TA_NAMES[type - 96]} is not available in this environment`);
    }
    this._need(1);
    const flag = this.buffer[this.pos++];
    const es = BPE[type], isDV = type === T.DATAVIEW;
    if (flag === 1) {
      const bid = this._rV(), bo = this._rV(), len2 = this._rV();
      if (bid >= this._bi) this._corrupt(`Bad buffer reference #${bid}`);
      const ab2 = this._bufs[bid];
      if (bo + len2 * es > ab2.byteLength || bo % es !== 0) this._corrupt("Typed array view does not fit its buffer");
      return new Ctor(ab2, bo, len2);
    }
    if (flag !== 0 && flag !== 2) this._corrupt("Bad typed array flag");
    this._rV();
    const len = this._rV(), tb = len * es;
    this._need(tb);
    const bytes = _copy(this.buffer, this.pos, this.pos + tb), ab = bytes.buffer;
    if (!LE && !isDV) _swapBytes(bytes, 0, tb, es);
    this.pos += tb;
    if (flag === 0) this._bufs[this._bi++] = ab;
    return type === T.UINT8ARRAY ? bytes : isDV ? new DataView(ab) : new Ctor(ab, 0, len);
  }
  _rArrayBuf(type) {
    const len = this._rV();
    this._need(len);
    const start = this.pos;
    this.pos += len;
    if (type === T.ARRAYBUFFER || SAB_CTOR === null) return _copy(this.buffer, start, this.pos).buffer;
    const buf = new SAB_CTOR(len);
    new Uint8Array(buf).set(this.buffer.subarray(start, this.pos));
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
      this.pos--;
      this._corrupt(`Unknown error tag 0x${type.toString(16)}`);
    }
    const message = this.readValue(), stack = this.readValue();
    if (typeof message !== "string" || typeof stack !== "string") this._corrupt("Bad error fields");
    let err;
    if (base === T.AGGREGATE_ERROR) {
      err = HAS_AGG ? new AggregateError([], message) : Object.assign(new Error(message), { errors: [] });
      if (this._trackRefs) this._refs[slot] = err;
      const n2 = this._rV(), errs = err.errors;
      for (let i = 0; i < n2; i++) errs.push(this.readValue());
    } else {
      err = new ERR_CTORS[base](message);
      if (this._trackRefs) this._refs[slot] = err;
    }
    if (name !== null && name !== err.name) _setHidden(err, "name", name);
    if (stack) _setHidden(err, "stack", stack);
    this._need(1);
    const flags = this.buffer[this.pos++];
    if (flags & 1) _setHidden(err, "cause", this.readValue());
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
    if (typeof stack === "string" && stack) _setHidden(err, "stack", stack);
    return err;
  }
  // ── Read: symbols ─────────────────────────────────────────────────
  _rSpecial(type) {
    switch (type) {
      case T.SYMBOL_NO_DESC:
        return /* @__PURE__ */ Symbol();
      case T.SYMBOL:
      case T.SYMBOL_GLOBAL:
      case T.SYMBOL_WELLKNOWN: {
        const s = this.readValue();
        if (typeof s !== "string") this._corrupt("Bad symbol description");
        if (type === T.SYMBOL) return Symbol(s);
        if (type === T.SYMBOL_GLOBAL) return Symbol.for(s);
        const wk = WELLKNOWN_BY_NAME.get(s);
        return wk !== void 0 ? wk : Symbol(s);
      }
    }
    this.pos--;
    this._corrupt(`Unknown symbol tag 0x${type.toString(16)}`);
  }
};
var index_default = TurboSerial;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  TYPES,
  TurboSerial,
  TurboSerialError,
  ctorSymbol
});
