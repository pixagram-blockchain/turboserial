// Builds dist/ from index.js:
//   index.cjs        CommonJS, for require()
//   index.min.js     minified ES module, for <script type="module"> and CDNs
//   browser.min.js   minified script that defines a global TurboSerial
// and copies the type declarations for CommonJS consumers.
import { build } from "esbuild";
import { copyFile, readFile, rm } from "node:fs/promises";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const source = await readFile("index.js", "utf8");
if (!source.startsWith(`/**\n * TurboSerial v${version}\n`)) throw new Error(`index.js does not announce version ${version}`);

const banner = { js: `/*! @pixagram/turboserial ${version} | MIT */` };
const common = { bundle: true, target: "es2020", legalComments: "none", banner, logLevel: "info" };
await rm("dist", { recursive: true, force: true });
await build({ ...common, entryPoints: ["index.js"], format: "cjs", platform: "node", outfile: "dist/index.cjs" });
await build({ ...common, entryPoints: ["index.js"], format: "esm", minify: true, outfile: "dist/index.min.js" });
await build({ ...common, entryPoints: ["browser.js"], format: "iife", minify: true, outfile: "dist/browser.min.js" });
await copyFile("index.d.ts", "dist/index.d.cts");
