# @pixagram/turboserial

![Logo](https://github.com/pixagram-blockchain/turboserial/blob/main/logo.jpg?raw=true)

![npm version](https://img.shields.io/npm/v/@pixagram/turboserial)
![license](https://img.shields.io/npm/l/@pixagram/turboserial)

A fast, compact binary serializer for JavaScript values, including the ones JSON cannot hold: cycles and
shared references, `Map`, `Set`, `Date`, `RegExp`, `BigInt`, typed arrays, errors, symbols, `undefined`,
`NaN`, `-0` and sparse arrays.

- **No dependencies, no code generation.** It never uses `eval` or `new Function`, so it runs under a strict
  Content Security Policy.
- **Safe on untrusted input.** Damaged payloads throw a `TurboSerialError`; lengths are checked before
  memory is allocated; nesting is limited; function source is never stored or run.
- **Stable on disk.** Every payload written since 0.3.0 can be read.
- **Runs in** browsers, workers, Node 14 and later, and Bun; tested in Chrome, Firefox and WebKit. 13.8 kB gzipped,
  TypeScript declarations included.

## Install

```
npm install @pixagram/turboserial
```

```js
import TurboSerial from "@pixagram/turboserial";                  // ES modules
const { TurboSerial } = require("@pixagram/turboserial");         // CommonJS
```

```html
<script src="https://unpkg.com/@pixagram/turboserial"></script>   <!-- defines window.TurboSerial -->
```

## Usage

```js
const serializer = new TurboSerial();      // keep it and reuse it

const user = { name: "Aïcha", balance: 12345678901234567890n, seen: new Date(), tags: new Set(["pixel"]) };
user.self = user;

const bytes = serializer.serialize(user);  // Uint8Array
const copy = serializer.deserialize(bytes);

copy.self === copy;                        // true
copy.tags.has("pixel");                    // true
```

`deserialize()` accepts a `Uint8Array`, any other view, an `ArrayBuffer` or a `SharedArrayBuffer`.

## Choosing a mode

`deduplication` decides what the serializer keeps track of. It is the one option worth thinking about.

| `deduplication` | repeated strings and property names | shared objects and cycles | use it for |
|---|---|---|---|
| `true` (default) | written once | preserved | anything; graphs |
| `"strings"` | written once | an object met twice is written twice; a cycle throws `E_DEPTH` | documents, records, API responses |
| `false` | written every time | as for `"strings"` | payloads that are compressed afterwards |

The mode only affects writing. Any instance reads the payloads of every mode, so it can be changed for an
existing database without migrating it.

## Options

```js
new TurboSerial({ deduplication: "strings", strict: true });
```

| option | default | effect |
|---|---|---|
| `deduplication` | `true` | see above |
| `shareArrayBuffers` | `true` | typed arrays over one `ArrayBuffer` stay on one buffer, if the buffer or a view of all of it is written before the partial views |
| `packArrays` | `true` | arrays of 8 or more numbers are stored as packed binary |
| `strict` | `false` | throw instead of dropping or changing anything, see [below](#what-comes-back) |
| `sortKeys` | `false` | write properties in sorted order: equal objects give equal bytes |
| `preservePropertyDescriptors` | `false` | keep symbol keys and hidden, read-only and non-configurable properties of plain objects |
| `assumePlainObjects` | `false` | skip the property checks of the two options above when you know that objects are ordinary |
| `allowFunction` | `false` | functions come back as placeholders that throw when called, instead of being dropped |
| `zeroMemory` | `false` | overwrite the internal buffer after every `serialize()`, see [Key material](#key-material) |
| `maxDepth` | `1024` | nesting limit, for writing and reading |
| `memoryPoolSize` | `65536` | initial size of the internal buffer |

## API

- **`serialize(value) → Uint8Array`** — the result owns its memory.
- **`serializeView(value) → Uint8Array`** — the same bytes without the final copy: a view of the internal buffer,
  valid until the next call on this instance. For consumers that are done with their input when they return: hashing,
  `fs.writeSync()`, or `crypto.subtle.encrypt()`, which copies it before it returns its promise.
- **`deserialize(bytes) → value`**
- **`resetMemory({ zero = true, shrink = false }) → this`** — zeroes the internal buffer and forgets cached property
  names; `shrink` also releases memory beyond `memoryPoolSize`. Rarely needed: after a large payload the buffer
  shrinks by itself once a run of small ones follows.
- **`resetState()`** — kept for compatibility; every call cleans up after itself.
- **`TurboSerialError`** — has a `code`:

| code | meaning |
|---|---|
| `E_MAGIC`, `E_VERSION`, `E_INPUT` | not a TurboSerial payload, one from a newer release, or not bytes at all |
| `E_TRUNCATED`, `E_CORRUPT`, `E_TRAILING` | the payload is cut short, damaged, or followed by more bytes |
| `E_DEPTH` | nested deeper than `maxDepth`, or a cycle without object deduplication |
| `E_UNSUPPORTED` | `Blob`/`File`, a type this environment lacks, or refused by `strict` |
| `E_FUNCTION`, `E_BUSY`, `E_TOO_LARGE` | a placeholder was called; memory was reset in the middle of a call; more than 4 GiB |

## What comes back

**The same:** all primitives, plain objects, arrays with holes, `Map`, `Set`, `Date` (also invalid ones),
`RegExp`, `ArrayBuffer`, `SharedArrayBuffer` (as a copy), `DataView`, every typed array including `Float16Array`,
registered and well-known symbols, and errors with their name, message, stack, `cause`, `errors` and extra properties.
Strings survive exactly, including lone surrogates.

**Something else**, unless `strict` is on, which throws `E_UNSUPPORTED` for each of these:

| in | out |
|---|---|
| functions | dropped from objects, `undefined` in arrays |
| class instances | plain objects that carry the class name under `ctorSymbol` |
| subclasses of `Map`, `Array`, typed arrays … (also Node's `Buffer`) | the built-in class |
| `new Number(5)`, `new String("a")` … | the primitive |
| getters | their current value |
| symbol keys, hidden properties, extra properties on arrays and built-ins | dropped |

A few things change even in strict mode: objects without a prototype get the ordinary one, frozen objects come back
unfrozen, `lastIndex` of a regular expression restarts at 0, buffers lose their resizability, a view on shared memory
becomes a view on an ordinary copy, and extra properties on typed arrays are dropped. `Blob` and `File` always throw,
because reading them is asynchronous; serialize `await blob.arrayBuffer()`.

To restore class instances:

```js
import TurboSerial, { ctorSymbol } from "@pixagram/turboserial";

const classes = { Point };
function revive(value) {
  const Class = classes[value[ctorSymbol]];
  if (Class) { delete value[ctorSymbol]; Object.setPrototypeOf(value, Class.prototype); }
  return value;
}
```

## Key material

An instance keeps its internal buffer between calls, so the last payload stays in memory until it is overwritten.
For secrets, do one of these:

```js
const sealed = new TurboSerial({ zeroMemory: true });    // zeroes its buffer after every serialize()

const view = serializer.serializeView(secret);           // or: use the bytes in place, then zero them.
const pending = crypto.subtle.encrypt(algorithm, key, view);
view.fill(0);                                            // This view IS the internal buffer.
const box = await pending;
```

Zeroing the result of `serialize()` is not enough: that is a copy. Strings inside your own objects cannot be zeroed in
JavaScript at all; keep keys in `Uint8Array`s.

## Performance

Measured in Chrome 159 with `bench/`. Every library handles all workloads in turn, so none benefits from an engine that
has specialised on a single one. Medians, best of 7 runs, on a shared x64 cloud machine: read the pattern, not a cell. Bold is
within 5% of the best.

| write / read, µs | JSON | msgpackr | cbor-x | @msgpack/ msgpack | TurboSerial | TurboSerial `"strings"` |
|---|---:|---:|---:|---:|---:|---:|
| small document | 2.3 / **1.0** | **1.1** / 2.0 | 1.7 / 2.0 | 2.0 / 2.0 | 2.0 / 1.4 | 1.8 / 1.3 |
| post with 40 votes | 28 / **12** | 23 / 35 | 31 / 39 | 33 / 31 | 21 / 16 | **18** / 15 |
| feed of 20 posts | 243 / **112** | 206 / 296 | 292 / 302 | 326 / 260 | 199 / 123 | **164** / 123 |
| 1 000 records | 570 / **288** | 636 / 1 129 | 910 / 1 179 | 805 / 967 | 467 / 413 | **416** / 402 |
| index of 2 000 entries | 357 / **229** | **236** / 438 | 412 / 462 | 384 / 523 | 477 / 248 | 278 / **231** |
| 10 000 integers | 268 / 110 | 192 / 142 | 260 / 166 | 217 / 157 | **70** / **24** | **70** / **23** |
| 10 000 doubles | 831 / 257 | 146 / 103 | 230 / 112 | 176 / 122 | **72** / **25** | **70** / **24** |
| 60 kB of mixed text | **138** / 94 | **134** / 66 | **136** / 67 | 253 / **38** | **140** / 68 | **140** / 67 |
| 256 × 256 RGBA pixels | 33 560 / 16 177 | **121** / **0.5** | **123** / **0.5** | **119** / 0.6 | 128 / 114 | **125** / 119 |

| size, bytes | JSON | msgpackr | cbor-x | @msgpack/ msgpack | TurboSerial, both modes |
|---|---:|---:|---:|---:|---:|
| small document | 283 | 223 | 226 | **217** | 250 |
| post with 40 votes | 6 729 | 5 762 | 5 766 | 5 676 | **4 493** |
| feed of 20 posts | 63 624 | 55 874 | 55 885 | 55 274 | **42 619** |
| 1 000 records | 186 345 | 139 815 | 140 699 | 137 815 | **94 816** |
| index of 2 000 entries | 94 036 | 76 029 | 78 030 | **76 027** | 78 049 |
| 10 000 integers | 61 588 | 29 918 | 29 920 | 29 918 | **20 020** |
| 10 000 doubles | 181 621 | 90 003 | 90 003 | 90 003 | **80 020** |

- **Objects:** TurboSerial is the fastest writer of posts, feeds and records here, and its result is a third to a half
  smaller than JSON. msgpackr is ahead on very small documents, because it returns slices of a shared buffer;
  `serializeView()` does the same here. In the default mode, keeping track of thousands of small arrays costs time (the
  index): use `"strings"` when there are no cycles.
- **Reading plain records:** `JSON.parse` is still the fastest in Chrome. If your data is plain JSON and only reading
  speed counts, use JSON.
- **Numbers:** packed arrays are read 5 to 10 times faster than JSON and 4 to 7 times faster than the other binary formats.
- **Bytes:** the others return a view into the payload when reading; TurboSerial copies, so that a small array does not keep a
  large payload alive and later changes to one do not show up in the other.
- **Objects used as dictionaries** with thousands of ids as keys gain nothing from the name cache and run at about the
  speed of 0.5.

Keep one instance and reuse it. For very small payloads, allocating the result is a third to a half of the cost; use
`serializeView()` where the bytes are consumed at once.

## Payload format

A payload starts with the bytes `36 52 42 54`, a version byte (8), and three 32-bit counts; the value follows as a tag
byte and its data, everything little-endian. The layouts are documented next to the code that writes them in
[`index.js`](index.js).

| written by | version | read by 0.6 |
|---|---|---|
| 0.5.0 and later | 8 | yes |
| 0.3.3 – 0.4.1 | 7 | yes |
| 0.3.0 – 0.3.2 | 6 | yes |
| 0.2.2 and earlier | 5 | no |

0.6.0 writes byte for byte what 0.5.2 writes, except for a few values that 0.5.2 damaged; the
[changelog](CHANGELOG.md) lists them. Old and new releases can share a database.

## Development

```
npm install
npm run build        # dist/
npm test             # Node; serve the folder and open /test/ to run the same suite in a browser
npm run benchmark    # Node; or open /bench/
```

The suite includes payloads written by past releases, thousands of random object graphs in every mode, and damaged
payloads.

## License

MIT
