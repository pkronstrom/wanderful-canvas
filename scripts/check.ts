// Types and every test file at the same time, each in its own process, and the plugins. Prints only what failed.
// CHECK_AT_ONCE=3 runs three at a time, for a computer that has to stay cool.
import { existsSync, readdirSync } from "node:fs";

const files = readdirSync("test").filter((name) => name.endsWith(".test.ts"));
const jobs: [string, string[]][] = [["types", ["bunx", "tsc", "-p", "."]], ...files.map((name): [string, string[]] => [name, ["bun", "test", `test/${name}`]])];
for (const name of readdirSync("plugins").filter((name) => existsSync(`plugins/${name}/plugin.json`))) {
  const { dependencies } = await Bun.file(`plugins/${name}/package.json`).json();
  if (dependencies && !existsSync(`plugins/${name}/node_modules`)) console.log(`left out: plugins/${name}. Run bun install in it first`);
  else jobs.push([`plugins/${name}`, ["bun", "test", "--cwd", `plugins/${name}`]], [`plugins/${name} types`, ["bunx", "tsc", "-p", `plugins/${name}`]]);
}
let failed = false;
async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const [name, command] = job;
    const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const text = out + err;
    console.log(code === 0 ? "ok  " : "FAIL", name, text.match(/\d+ pass/)?.[0] ?? "", code === 0 ? "" : `\n${text.slice(-6000)}`);
    failed ||= code !== 0;
  }
}
await Promise.all(Array.from({ length: Number(process.env.CHECK_AT_ONCE) || jobs.length }, work));
process.exit(failed ? 1 : 0);
