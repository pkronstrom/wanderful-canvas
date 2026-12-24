// A program that starts the real server, in a group of its own, and waits for it. As: bun test/fake-launcher.ts <what fake-served.ts takes>
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const words = process.argv.slice(2);
const child = spawn(process.execPath, [join(import.meta.dir, "fake-served.ts"), ...words], { detached: true, stdio: "ignore" });
writeFileSync(join(words[2]!, "pids.json"), JSON.stringify([process.pid, child.pid]));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("exit", () => process.exit(0));
