// Makes dist/, which is in git: what is there is what gets installed. `bun test` says when it is older than src/.
import { join } from "node:path";

const here = import.meta.dir;
export async function files(): Promise<Record<string, string>> {
  const built = await Bun.build({ entrypoints: [join(here, "src/export.ts")], target: "bun", format: "esm" });
  if (!built.success) throw new AggregateError(built.logs);
  // The licence asks that its words go along, and only the script gets installed.
  const words = await Bun.file(join(here, "node_modules/marked/LICENSE")).text();
  return { "dist/export.js": `/*!\nmarked\n\n${words.replaceAll("*/", "* /")}*/\n${await built.outputs[0]!.text()}` };
}
if (import.meta.main) for (const [name, text] of Object.entries(await files())) await Bun.write(join(here, name), text);
