// Measures one library on every workload. Rounds are interleaved, so that each library runs with the
// type feedback of all workloads together, as it would in an application.
import { data } from "./data.mjs";

const LIBRARIES = {
  "json": async () => { const e = new TextEncoder(), d = new TextDecoder(); return { write: (v) => e.encode(JSON.stringify(v)), read: (b) => JSON.parse(d.decode(b)) }; },
  "msgpackr": async (at) => { const { Packr } = await import(at("msgpackr", "pack.js")); const p = new Packr({ useRecords: false, moreTypes: true }); return { write: (v) => p.pack(v), read: (b) => p.unpack(b) }; },
  "cbor-x": async (at) => { const { Encoder } = await import(at("cbor-x", "encode.js")); const p = new Encoder({ useRecords: false }); return { write: (v) => p.encode(v), read: (b) => p.decode(b) }; },
  "@msgpack/msgpack": async (at) => { const { Encoder, Decoder } = await import(at("@msgpack/msgpack", "dist.esm/index.mjs")); const e = new Encoder(), d = new Decoder(); return { write: (v) => e.encode(v), read: (b) => d.decode(b) }; },
  "turboserial": () => turbo({}), "turboserial strings": () => turbo({ deduplication: "strings" }), "turboserial tree": () => turbo({ deduplication: false, shareArrayBuffers: false }),
};
async function turbo(options) { const { TurboSerial } = await import("../index.js"); const t = new TurboSerial(options); return { write: (v) => t.serialize(v), read: (b) => t.deserialize(b) }; }

export const names = Object.keys(LIBRARIES);
export const workloads = Object.keys(data);

export async function measure(name, at, budget = 25, rounds = 11) {
  const lib = await LIBRARIES[name](at), out = {}, cells = [];
  let sink;
  for (const [w, value] of Object.entries(data)) {
    const bytes = Uint8Array.from(lib.write(value));
    out[w] = { size: bytes.length };
    cells.push({ w, kind: "write", run: () => lib.write(value), times: [] }, { w, kind: "read", run: () => lib.read(bytes), times: [] });
  }
  for (let round = 0; round < rounds; round++) for (const c of cells) {
    let n = 0, t; const t0 = performance.now();
    do { sink = c.run(); sink = c.run(); n += 2; t = performance.now() - t0; } while (t < budget);
    c.times.push(t * 1000 / n);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  for (const c of cells) { c.times.splice(0, 3); c.times.sort((a, b) => a - b); out[c.w][c.kind] = c.times[c.times.length >> 1]; }   // median, after warm-up
  return out;
}

export function table(results) {
  const libs = Object.keys(results), fmt = (x) => (x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : Math.round(x).toLocaleString("en").replace(/,/g, " "));
  let text = "";
  for (const [title, kind] of [["Write, µs", "write"], ["Read, µs", "read"], ["Size, bytes", "size"]]) {
    text += `\n| ${title} | ${libs.join(" | ")} |\n|---|${libs.map(() => "---:").join("|")}|\n`;
    for (const w of workloads) { const best = Math.min(...libs.map((l) => results[l][w][kind])); text += `| ${w} | ${libs.map((l) => { const x = results[l][w][kind]; return x <= best * 1.05 ? `**${fmt(x)}**` : fmt(x); }).join(" | ")} |\n`; }
  }
  return text;
}
