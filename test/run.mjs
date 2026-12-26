// npm test: the shared suite, then the ways the package can be loaded in Node.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { cases, runAll } from "./suite.mjs";

if (typeof atob === "undefined") globalThis.atob = (s) => Buffer.from(s, "base64").toString("latin1");
if (typeof performance === "undefined") globalThis.performance = createRequire(import.meta.url)("perf_hooks").performance;

const require = createRequire(import.meta.url);
const check = (condition, message) => { if (!condition) throw new Error(message); };
const works = (T) => { const t = new T(), v = t.deserialize(t.serialize({ a: [1, "été", 2n] })); check(v.a[1] === "été" && v.a[2] === 2n, "round trip"); };

cases.push({ name: "import and require by package name", run: async () => {
  const esm = await import("@pixagram/turboserial"), cjs = require("@pixagram/turboserial");
  check(Object.keys(esm).sort().join() === "TYPES,TurboSerial,TurboSerialError,ctorSymbol,default", "ESM exports: " + Object.keys(esm));
  check(cjs.TurboSerial === cjs.default && typeof cjs.TurboSerialError === "function" && cjs.ctorSymbol === esm.ctorSymbol, "CommonJS exports: " + Object.keys(cjs));
  works(esm.default); works(cjs.TurboSerial); works((await import("../dist/index.min.js")).default);
} });
cases.push({ name: "dist/browser.min.js defines a global", run: () => {
  const context = vm.createContext({ TextEncoder, TextDecoder }); vm.runInContext(readFileSync(new URL("../dist/browser.min.js", import.meta.url), "utf8"), context);
  check(vm.runInContext("(() => { const t = new TurboSerial(); return t.deserialize(t.serialize({ a: ['x', 'été'] })).a[1]; })()", context) === "été", "global build");
} });
cases.push({ name: "versions agree", run: () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const f of ["index.js", "CHANGELOG.md", "dist/index.cjs", "dist/index.min.js", "dist/browser.min.js"]) check(readFileSync(new URL("../" + f, import.meta.url), "utf8").includes(version), `${f} does not mention ${version}`);
} });

if (!existsSync(new URL("../dist/index.cjs", import.meta.url))) { console.error("dist/ is missing: run `npm run build` first"); process.exit(1); }
const failed = await runAll((name, error, ms) => console.log(`${error ? "FAIL" : " ok "}  ${name} (${ms.toFixed(0)} ms)${error ? "\n      " + (error.stack || error) : ""}`));
console.log(`\n${cases.length - failed} of ${cases.length} passed on Node ${process.version}`);
process.exitCode = failed ? 1 : 0;
