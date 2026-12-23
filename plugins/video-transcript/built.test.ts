import { expect, test } from "bun:test";
import { join } from "node:path";
import { files } from "./build.ts";

test("dist/ was built from src/. If not: bun build.ts", async () => {
  for (const [name, text] of Object.entries(await files())) expect([name, (await Bun.file(join(import.meta.dir, name)).text()) === text]).toEqual([name, true]);
});
