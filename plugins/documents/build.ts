// Makes dist/, which is in git: what is there is what gets installed. `bun test` says when it is older than src/.
import { join } from "node:path";

const here = import.meta.dir;
/** What the package needs for PDF, which Wanderful reads itself, and for scanned pages. Together larger than all the rest. */
const without: Bun.BunPlugin = {
  name: "without",
  setup(build) {
    build.onResolve({ filter: /^(pdfjs-dist|tesseract\.js|puppeteer|pdf-lib|@pdf-lib\/fontkit)(\/|$)/ }, ({ path }) => ({ path, namespace: "without" }));
    build.onLoad({ filter: /.*/, namespace: "without" }, () => ({ contents: "export default {}", loader: "js" }));
  },
};
export async function files(): Promise<Record<string, string>> {
  const built = await Bun.build({ entrypoints: [join(here, "src/read.ts")], target: "bun", format: "esm", minify: true, plugins: [without] });
  if (!built.success) throw new AggregateError(built.logs);
  return { "dist/read.js": await built.outputs[0]!.text() };
}
if (import.meta.main) for (const [name, text] of Object.entries(await files())) await Bun.write(join(here, name), text);
