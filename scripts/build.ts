// Builds the page into dist/page. With --app also the single executable.
import { cpSync, mkdirSync } from "node:fs";

const built = await Bun.build({ entrypoints: ["src/page/app.tsx"], target: "browser", minify: true, define: { "process.env.NODE_ENV": '"production"' } });
if (!built.success) throw new AggregateError(built.logs);
const pdf = await Bun.build({ entrypoints: ["src/page/pdf-lib.ts"], target: "browser", minify: true });
if (!pdf.success) throw new AggregateError(pdf.logs);
mkdirSync("dist/page", { recursive: true });
await Bun.write("dist/page/app.js.txt", built.outputs[0]!);
await Bun.write("dist/page/pdf.js.txt", pdf.outputs[0]!);
cpSync("src/page/app.css", "dist/page/app.css.txt");
if (process.argv.includes("--app")) {
  const app = Bun.spawnSync(["bun", "build", "--compile", "--minify", "src/main.ts", "--outfile", "dist/wanderful"], { stdout: "inherit", stderr: "inherit" });
  process.exit(app.exitCode);
}
