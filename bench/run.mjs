// npm run benchmark [library ...]: one process per library, results as Markdown tables.
// For a browser, serve the repository root and open bench/index.html.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { measure, names, table } from "./measure.mjs";

const at = (name, file) => new URL(`../node_modules/${name}/${file}`, import.meta.url).href;
if (process.env.TURBO_BENCH) console.log(JSON.stringify(await measure(process.env.TURBO_BENCH, at)));
else {
  const wanted = process.argv.slice(2), results = {};
  for (const name of wanted.length ? wanted : names) {
    process.stderr.write(`${name} …\n`);
    results[name] = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, TURBO_BENCH: name }, encoding: "utf8" }));
  }
  console.log(`Node ${process.version}, ${process.arch}\n${table(results)}`);
}
