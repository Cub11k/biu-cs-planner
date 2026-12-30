import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildDataIndex } from "./data-index.ts";

/** `npm run data-index -- <folder>`: writes the folder's `index.json`, or says why it cannot and writes nothing (#537). */
const [folder, ...rest] = process.argv.slice(2);
if (folder === undefined || rest.length > 0) {
  console.error("usage: npm run data-index -- <folder>");
  process.exit(2);
}

const { index, problems, warnings } = await buildDataIndex(folder);
for (const warning of warnings) console.log(`warning: ${warning}`);
for (const problem of problems) console.error(problem);
if (index === undefined) {
  console.error("No index was written.");
  process.exit(1);
}
const target = join(folder, "index.json");
await writeFile(target, index);
console.log(`Wrote ${target}.`);
