// Types and every test file at the same time, each in its own process. Prints only what failed.
import { readdirSync } from "node:fs";

const files = readdirSync("test").filter((name) => name.endsWith(".test.ts"));
const jobs: [string, string[]][] = [["types", ["bunx", "tsc", "-p", "."]], ...files.map((name): [string, string[]] => [name, ["bun", "test", `test/${name}`]])];
const results = await Promise.all(
  jobs.map(async ([name, command]) => {
    const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const text = out + err;
    console.log(code === 0 ? "ok  " : "FAIL", name, text.match(/\d+ pass/)?.[0] ?? "", code === 0 ? "" : `\n${text.slice(-6000)}`);
    return code;
  }),
);
process.exit(results.some(Boolean) ? 1 : 0);
