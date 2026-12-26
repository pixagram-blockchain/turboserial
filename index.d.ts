export interface TurboSerialOptions {
  /**
   * `true` (default): shared references and cycles round-trip, repeated strings are written once.
   * `"strings"`: only repeated strings are written once. Best for tree-shaped data such as documents
   * and record arrays: no per-object bookkeeping. `false`: nothing is tracked.
   * With `"strings"` and `false` a cycle is reported as `E_DEPTH`.
   */
  deduplication?: boolean | "strings";
  /**
   * Keep typed arrays that view one ArrayBuffer on one buffer (default `true`). Applies when the buffer itself, or
   * a view covering all of it, is written before the partial views; otherwise each view is read back as its own copy.
   */
  shareArrayBuffers?: boolean;
  /** Store numeric arrays of 8 or more elements as packed binary (default `true`). */
  packArrays?: boolean;
  /** Read functions back as placeholders that throw, instead of dropping them (default `false`). Source code is never stored or run. */
  allowFunction?: boolean;
  /** Keep symbol keys and non-enumerable, read-only or non-configurable properties of plain objects (default `false`). */
  preservePropertyDescriptors?: boolean;
  /** Promise that plain objects hold ordinary properties only, and skip the checks that `preservePropertyDescriptors` and `strict` make. */
  assumePlainObjects?: boolean;
  /** Write the properties of objects in sorted order, for output that does not depend on insertion order (default `false`). */
  sortKeys?: boolean;
  /**
   * Throw `E_UNSUPPORTED` instead of dropping, evaluating or changing the class of anything: functions, accessors, symbol
   * keys, hidden or extra properties, class instances, subclasses of built-ins (default `false`).
   */
  strict?: boolean;
  /** Overwrite the internal buffer with zeros after every `serialize()`, for key material (default `false`). */
  zeroMemory?: boolean;
  /** Nesting limit for writing and reading (default `1024`). */
  maxDepth?: number;
  /** Initial size of the internal buffer in bytes (default `65536`). */
  memoryPoolSize?: number;
}

export type TurboSerialErrorCode =
  | "E_BUSY"         // resetMemory() or resetState() called from a getter during serialize()
  | "E_CORRUPT"      // the payload is damaged
  | "E_DEPTH"        // nested deeper than maxDepth, or a cycle without object deduplication
  | "E_FUNCTION"     // a function placeholder was called
  | "E_INPUT"        // deserialize() was not given bytes
  | "E_MAGIC"        // not a TurboSerial payload
  | "E_TOO_LARGE"    // the payload would exceed 4 GiB
  | "E_TRAILING"     // bytes left over after the value
  | "E_TRUNCATED"    // the payload ends early
  | "E_UNSUPPORTED"  // Blob/File, a type this environment lacks, or refused by strict mode
  | "E_VERSION";     // written by a newer or much older TurboSerial

export declare class TurboSerialError extends Error {
  constructor(code: TurboSerialErrorCode, message: string);
  readonly name: "TurboSerialError";
  readonly code: TurboSerialErrorCode;
}

/** `Uint8Array<ArrayBuffer>` from TypeScript 5.7 on, plain `Uint8Array` before. */
export type OwnedBytes = ReturnType<Uint8Array["slice"]>;

export declare class TurboSerial {
  constructor(options?: TurboSerialOptions | null);

  /** The options in effect, with defaults filled in. */
  readonly options: Readonly<Required<TurboSerialOptions>>;

  /** Serialize a value. The result owns its memory. */
  serialize(value: unknown): OwnedBytes;

  /** Like `serialize()` without the final copy: a view of the internal buffer, valid until the next call on this instance. */
  serializeView(value: unknown): OwnedBytes;

  /** Read a payload back. Throws `TurboSerialError` for anything that is not a well-formed payload. */
  deserialize<T = any>(input: ArrayBufferView | ArrayBufferLike): T;

  /** Zero the internal buffer (unless `zero: false`) and forget cached property names; `shrink` also releases memory beyond `memoryPoolSize`. */
  resetMemory(options?: { zero?: boolean; shrink?: boolean }): this;

  /** Forget the state of an interrupted call. Happens by itself after every call. */
  resetState(): void;
}

/** Under this key a deserialized class instance carries the name of its class: `value[ctorSymbol] === "Point"`. */
export declare const ctorSymbol: unique symbol;

/** The type tags of the wire format. */
export declare const TYPES: Readonly<Record<string, number>>;

export default TurboSerial;
