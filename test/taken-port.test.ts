import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { start } from "../src/app.ts";
import { ownPorts } from "../src/tools/sandbox.ts";
import { folders } from "./helpers.ts";

const page = { html: "<p>page", js: "", pdf: "", css: "" };
const read = (address: string) => ({ port: Number(new URL(address).port), key: new URLSearchParams(new URL(address).hash.slice(1)).get("key") });

test("the key stays over a restart, and changes when another program was at the usual port", async () => {
  const { base } = folders();
  const free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const usual = free.port!;
  await free.stop(true);
  process.env.WANDERFUL_PORT = String(usual);
  const once = async () => {
    const app = await start(page);
    const seen = read(app.address());
    await app.close();
    return seen;
  };
  try {
    const first = await once();
    expect(first.port).toBe(usual);
    expect(await once()).toEqual(first);
    let last = first.key;
    // One on all addresses would let us take the port beside it.
    for (const hostname of ["127.0.0.1", "0.0.0.0", "::"]) {
      const other = Bun.serve({ port: usual, hostname, fetch: () => new Response() });
      const moved = await once();
      await other.stop(true);
      expect([hostname, moved.port === usual, moved.key === last]).toEqual([hostname, false, false]);
      last = moved.key;
    }
    expect(ownPorts.has(usual)).toBe(true);
    expect(await once()).toEqual({ port: usual, key: last });
  } finally {
    ownPorts.clear();
    delete process.env.WANDERFUL_PORT;
    delete process.env.WANDERFUL_HOME;
    rmSync(base, { recursive: true, force: true });
  }
});
