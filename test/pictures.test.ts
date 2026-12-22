import { expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { webPicture } from "../src/pictures.ts";
import { isPublic } from "../src/web.ts";
import { folders, openProject } from "./helpers.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test("an answer can show pictures of the project, and nothing else from this computer", async () => {
  const { base, root } = folders();
  mkdirSync(join(root, "my charts"));
  writeFileSync(join(root, "my charts/a.png"), PNG);
  writeFileSync(join(root, "words.png"), "only words");
  writeFileSync(join(base, "outside.png"), PNG);
  writeFileSync(join(root, ".env"), PNG);
  symlinkSync(join(base, "outside.png"), join(root, "link.png"));
  const { project } = await openProject(base);
  for (const good of ["my%20charts/a.png", "./my charts/a.png", join(root, "my charts/a.png")]) expect(await project.picture(good)).toEqual(PNG);
  for (const bad of ["words.png", "../outside.png", join(base, "outside.png"), "link.png", ".env", "gone.png", "", "my charts"]) await expect(project.picture(bad)).rejects.toThrow();
  await project.close();
  rmSync(base, { recursive: true, force: true });
});

test("addresses of this computer and its network are not public", () => {
  for (const one of ["127.0.0.1", "10.1.2.3", "100.100.1.1", "169.254.169.254", "172.20.0.1", "192.168.1.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "nonsense"]) expect([one, isPublic(one)]).toEqual([one, false]);
  for (const one of ["93.184.216.34", "2606:4700::1111"]) expect([one, isPublic(one)]).toEqual([one, true]);
});

test("a web picture is taken only over https from the public web, at every step", async () => {
  const asked: string[] = [];
  const names = async (host: string) => (host === "inside.example" ? ["93.184.216.34", "192.168.1.1"] : ["93.184.216.34"]);
  const answers: Record<string, () => Response> = {
    "https://a.example/p.png": () => new Response(PNG),
    "https://a.example/moved": () => new Response(null, { status: 302, headers: { location: "/p.png" } }),
    "https://a.example/inside": () => new Response(null, { status: 302, headers: { location: "https://127.0.0.1/p.png" } }),
    "https://a.example/plain": () => new Response(null, { status: 302, headers: { location: "http://a.example/p.png" } }),
    "https://a.example/round": () => new Response(null, { status: 302, headers: { location: "/round" } }),
    "https://a.example/page": () => new Response("<p>hello"),
    "https://a.example/huge": () => new Response(new Uint8Array(20_000_001)),
    "https://a.example/none": () => new Response("no", { status: 404 }),
  };
  const get = async (url: URL) => (asked.push(url.href), answers[url.href]!());
  const load = (address: string) => webPicture(address, get, names);
  expect(await load("https://a.example/p.png")).toEqual(PNG);
  expect(await load("https://a.example/moved")).toEqual(PNG);
  for (const bad of ["inside", "plain", "round", "page", "huge", "none"]) await expect(load(`https://a.example/${bad}`)).rejects.toThrow();
  const before = asked.length;
  for (const bad of ["http://a.example/p.png", "https://me:pw@a.example/p.png", "https://inside.example/p.png", "https://[::1]/p.png", "https://192.168.1.1/p.png", "https://2130706433/p.png"]) await expect(load(bad)).rejects.toThrow();
  expect(asked.length).toBe(before);
});
