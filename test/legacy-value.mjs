// The value that test/legacy-payloads.mjs was generated from, by the releases named there.
export function legacyValue() {
  return {
    document: { _id: "01JG3Z8Q4M7N2P5R9S1T3V6W8X", username: "pixel.knight42", age: 34, premium: true, balance: 1284.75, tags: ["pixel", "nft", "artist"], prefs: { theme: "dark", lang: "fr", notifications: { push: true, email: false } }, lastLogin: 1766781283123, deleted: null },
    records: Array.from({ length: 12 }, (_, i) => ({ id: i, author: "user_" + (i % 4), votes: i * 131 - 40, ratio: i / 7, active: i % 2 === 0, note: i % 3 ? "été" : undefined })),
    numbers: [0, 1, -1, 127, 128, -128, -129, 255, 32767, 32768, -32769, 65535, 2147483647, 2147483648, -2147483648, -2147483649, 4294967295, 4294967296, 281474976710655, 9007199254740991, 0.5, 0.1, 1e21, 1e-310, NaN, Infinity, -Infinity],
    packed: { i8: [1, 2, 3, 4, 5, 6, 7, -8], i16: [1000, 2, 3, 4, 5, 6, 7, -8000], i32: [100000, 2, 3, 4, 5, 6, 7, -8], f32: [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5], f64: [0.1, 1.1, 2.1, 3.1, 4.1, 5.1, 6.1, 7.1] },
    bigints: [0n, -1n, 9223372036854775807n, -9223372036854775807n, 123456789012345678901234567890n, -(2n ** 200n)],
    strings: ["", "a", "abc", "hello world", "x".repeat(40), "y".repeat(300), "z".repeat(1500), "é", "déjà vu à Zürich", "ピクセルアート", "😀🎨", "é".repeat(130), "\ufeffbom", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ"],
    binary: { u8: new Uint8Array([1, 2, 3]), i16: new Int16Array([-1, 300]), f64: new Float64Array([0.1, -0.2]), b64: new BigInt64Array([-5n, 7n]), raw: new Uint8Array([9, 8, 7]).buffer },
    map: new Map([["key1", 1], ["key2", { deep: true }]]),
    set: new Set([1, "two", 3]),
    dates: [new Date(1700000000000), new Date(NaN)],
    regexp: /ab+c/gi,
    after: { when: new Date(5), text: "hello world", again: "hello world" },
    sparse: Object.assign(new Array(6), { 0: 1, 4: "four" }),
    empty: [{}, []],
  };
}
// Only object deduplication can represent this one.
export function cyclicValue() { const c = { name: "cycle", list: [] }; c.self = c; c.list.push(c, c.list); return c; }
