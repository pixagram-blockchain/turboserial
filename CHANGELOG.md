# Changelog

## 0.6.0

The wire format is still v8. Payloads are byte for byte what 0.5.2 writes, except where 0.5.2 lost
data (marked † below), and 0.5.x and 0.6.0 read each other's payloads. Nothing needs migrating.

### Fixed

- † A `data:…;base64,…` string whose payload contained a character above U+00FF (an ellipsis from a
  shortened URI, for example) was silently changed. It is now stored as text.
- † `Float16Array` came back as a plain object. Releases before 0.6.0 reject the new tag with
  `E_UNSUPPORTED`.
- † `new Number(5)`, `new String("a")`, `Object(1n)` … came back as empty objects. They are now stored
  as the primitive they wrap, like `JSON.stringify` does.
- † Errors from another realm (an iframe, a `vm` context) keep their class: a `TypeError` stays one.
- `strict: true` let through symbol keys, accessors, hidden properties, extra properties on arrays and
  built-ins, objects with a custom prototype, and subclasses of `Array`, `Map`, typed arrays and so on.
  It now refuses them.
- `resetMemory()` zeroes the internal buffer again, as documented, and buffers that were outgrown are
  zeroed when they are dropped.
- Using an instance from a getter or proxy while the same instance was serializing corrupted the outer
  payload.
- `deserialize()` failed in browsers on shared memory as soon as the payload held a non-ASCII or longer
  string, and returned `ArrayBuffer`s from it as `SharedArrayBuffer`s.
- Reading or writing a long `BigInt` took time proportional to the square of its length: about a minute
  for 1 MiB, now about 30 ms.
- A damaged payload, or a `BigInt` longer than the engine allows, could throw the engine's own error. It is
  always a `TurboSerialError` now.
- In Firefox, errors came back with an enumerable `stack` property.
- Neither `import` nor `require()` worked on Node 18 and older, and `dist/index.min.js` exported
  nothing.

### Faster

With the options LacertaDB uses (`deduplication: false`):

| 0.5.2 → 0.6.0 in Chrome, µs | write | read |
|---|---:|---:|
| small document | 1.6 → 1.3 | 1.8 → 1.2 |
| post with 40 votes | 22 → 16 | 32 → 17 |
| feed of 20 posts | 205 → 161 | 261 → 147 |
| 1 000 records | 595 → 380 | 932 → 478 |
| index of 2 000 entries | 263 → 230 | 377 → 223 |

- Objects are walked with `for…in`, which V8 serves from its property cache, instead of
  `Object.keys()` plus a lookup per property.
- Property names are cached across records and calls, with a prediction of the name that comes next.
  This is most of why reading without deduplication is 1.7 (Chrome) to 1.9 (Node) times as fast.
- Short strings are deduplicated through a hash computed while they are copied, instead of a `Map`.
- `TextEncoder` and `TextDecoder` are used only above the length where they pay off, which differs
  between Node (25 / 33) and browsers (256 / 112).
- Short non-ASCII strings are decoded without `TextDecoder`: 2 to 9 times faster in Chrome up to 32 bytes.
- Base64 data URIs use the engine's `Uint8Array.fromBase64` family where it exists.
- Typed arrays and results are copied without V8 zeroing the memory first: 1.3 to 1.4 times faster for
  pixel buffers in Node.

### Added

- TypeScript declarations, a CommonJS build, and an `exports` map.
- `zeroMemory: true`: overwrite the internal buffer after every `serialize()`, for key material.
- Error code `E_BUSY`: `resetMemory()` or `resetState()` called from a getter during `serialize()`.
- The test suite and the benchmark that the readme had promised: `npm test`, `npm run benchmark`,
  `test/index.html` and `bench/index.html` for browsers.

### Changed

- `resetMemory()` keeps the buffer instead of allocating a new one of the same size.
- After a large payload the internal buffer goes back to `memoryPoolSize` once 16 payloads in a row have
  needed less than an eighth of it.
- The package is an ES module (`"type": "module"`). Importable paths are the package itself,
  `/index.js`, `/browser.js`, `/dist/*` and `/package.json`.
- The bundle is built with esbuild instead of webpack 4, and grows from 10.5 to 13.8 kB gzipped.
- The logo and the build configuration are no longer part of the npm package.

## 0.5.2

- `deduplication: "strings"`: repeated strings are written once, object identity is not tracked.

## 0.5.0

Wire format v8.

- Fixed corruption of references after dates, regular expressions, errors and buffers; bytes dropped at
  the end of the internal buffer; `__proto__` keys; typed arrays sharing a partial buffer; `-0` in packed
  arrays; lone surrogates; a leading U+FEFF; the contents of `DataView`s; reading v6 after v7.
- Subclasses and objects from other realms are written as their nearest built-in type. Errors keep name,
  message, stack, cause and their own enumerable properties.
- `Blob` and `File` throw instead of decoding to a stub. Function source is never evaluated.
- Damaged input throws `TurboSerialError`, and lengths are checked before memory is allocated.
- New options `strict` and `maxDepth`.
- `preservePropertyDescriptors` defaults to `false`; `simdOptimization` became `packArrays` (the old name
  still works); `detectCircular`, `serializeFunctions` and `compression` are gone and ignored.

## 0.3.3 – 0.4.1

Wire format v7: item counts in the header.

## 0.3.0 – 0.3.2

Wire format v6. This is the oldest format that current releases read.
