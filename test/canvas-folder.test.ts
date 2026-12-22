import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CanvasFolder } from "../src/canvas/folder.ts";
import { fileName, freeName, keptName } from "../src/canvas/names.ts";
import { UserError } from "../src/errors.ts";
import { folders } from "./helpers.ts";

let base: string, root: string;
beforeEach(() => void ({ base, root } = folders()));
afterEach(() => rmSync(base, { recursive: true, force: true }));
const open = (place: "expanded" | "contained" = "expanded") => CanvasFolder.open(root, place, join(base, "home/bin"));
const bytes = (text: string) => new TextEncoder().encode(text);
const words = (path: string) => readFileSync(join(root, path), "utf8");

test("titles become safe, readable file names", () => {
  expect(fileName("Plan: A/B?", ".md")).toBe("Plan A B.md");
  expect([fileName("..", ".md"), fileName("", ".md"), fileName(".hidden", ".md")]).toEqual(["Note.md", "Note.md", "hidden.md"]);
  expect([fileName("agents", ".md"), fileName("CLAUDE", ".md"), fileName("Canvas", ".md")]).toEqual(["agents note.md", "CLAUDE note.md", "Canvas note.md"]);
  expect(fileName("x".repeat(300), ".md")).toHaveLength(83);
  expect(Buffer.byteLength(fileName("👩‍👩‍👧".repeat(100), ".md"))).toBeLessThan(210);
  expect(freeName("plan.md", (name) => ["plan.md", "plan 2.md"].includes(name))).toBe("plan 3.md");
  expect([keptName("a:b.pdf"), keptName("../../x"), keptName(".env"), keptName(".."), keptName("AGENTS.md")]).toEqual(["a:b.pdf", ".. .. x", ".env", "File", "AGENTS file.md"]);
  expect(Buffer.byteLength(keptName(`${"ä".repeat(300)}.pdf`))).toBeLessThan(255);
});

test("a contained folder hides itself from git and changes nothing else", () => {
  Bun.spawnSync(["git", "init", "-q", root]);
  const folder = open("contained");
  expect(existsSync(join(root, ".wanderful"))).toBe(false);
  folder.write("Plan.md", bytes("hello"));
  expect(words(".wanderful/Plan.md")).toBe("hello");
  expect(Bun.spawnSync(["git", "status", "--porcelain"], { cwd: root }).stdout.toString()).toBe("");
});

test("a .wanderful that leads outside, or is a file, is refused", () => {
  mkdirSync(join(base, "elsewhere"));
  symlinkSync(join(base, "elsewhere"), join(root, ".wanderful"));
  expect(() => open("contained")).toThrow(UserError);
  expect(readdirSync(join(base, "elsewhere"))).toEqual([]);
  rmSync(join(root, ".wanderful"));
  writeFileSync(join(root, ".wanderful"), "");
  expect(() => open("contained")).toThrow(UserError);
});

test("a write is whole or not there, and keeps the file's permissions", () => {
  const folder = open();
  folder.write("a.md", bytes("one"));
  chmodSync(join(root, "a.md"), 0o640);
  const stamp = folder.write("a.md", bytes("two"));
  expect(statSync(join(root, "a.md")).mode & 0o777).toBe(0o640);
  expect(folder.read("a.md")!.stamp).toEqual(stamp);
  expect(() => folder.write("a.md", bytes("three"), true)).toThrow(UserError);
  chmodSync(root, 0o500);
  try {
    expect(() => folder.write("a.md", bytes("four"))).toThrow("may not write");
  } finally {
    chmodSync(root, 0o700);
  }
  expect(words("a.md")).toBe("two");
  writeFileSync(join(root, `.${crypto.randomUUID()}.part`), "half");
  open();
  expect(readdirSync(root)).toEqual(["a.md"]);
});

test("paths with .. and links inside the folder are refused", () => {
  const folder = open();
  writeFileSync(join(base, "outside.txt"), "secret");
  mkdirSync(join(base, "out"));
  symlinkSync(join(base, "outside.txt"), join(root, "link.md"));
  symlinkSync(join(base, "out"), join(root, "files"));
  folder.write("ok.md", bytes("ok"));
  for (const path of ["../outside.txt", "/etc/hosts", "", "a//b", "link.md", "files/x"]) {
    expect(() => folder.read(path)).toThrow(UserError);
    expect(() => folder.write(path, bytes("x"))).toThrow(UserError);
    expect(() => folder.rename("ok.md", path)).toThrow(UserError);
  }
  expect(readFileSync(join(base, "outside.txt"), "utf8")).toBe("secret");
  expect(folder.others([])).toEqual(["ok.md"]);
});

test("the bin gives a file back under a free name", () => {
  const folder = open();
  folder.write("files/Plan.md", bytes("first"));
  folder.toBin("x", "files/Plan.md");
  expect(existsSync(join(root, "files/Plan.md"))).toBe(false);
  folder.write("files/Plan.md", bytes("second"));
  expect(folder.fromBin("x", "files/Plan.md")).toBe("files/Plan 2.md");
  expect([words("files/Plan.md"), words("files/Plan 2.md")]).toEqual(["second", "first"]);
  expect(folder.fromBin("x", "files/Plan.md")).toBeUndefined();
});

test("a renamed file is found by its content, and only the letter case can change too", async () => {
  const folder = open();
  const stamp = folder.write("plan.md", bytes("hello"));
  folder.write("copy.md", bytes("hello"));
  expect(folder.free("Plan.md", undefined, "plan.md")).toBe("Plan.md");
  expect(folder.free("copy.md", undefined, "plan.md")).toBe("copy 2.md");
  folder.rename("plan.md", "Plan.md");
  mkdirSync(join(root, "sub"));
  folder.rename("Plan.md", "sub/Other.md");
  expect(await folder.find(stamp, ["copy.md"])).toBe("sub/Other.md");
  folder.write("sub/Other.md", bytes("hellO"));
  expect(await folder.find(stamp, ["copy.md"])).toBeUndefined();
});

test("others are the files that no box shows", () => {
  const folder = open();
  for (const path of ["a.md", "B.md", "deep/c.txt", "node_modules/x.js", ".git/config", ".env"]) folder.write(path, bytes("x"));
  expect(folder.others(["A.md"])).toEqual(["B.md", "deep/c.txt"]);
});
