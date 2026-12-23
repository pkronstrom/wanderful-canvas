import { expect, test } from "bun:test";
import { linksIn, makeOf, register } from "../src/page/incoming.ts";
import { videoOf } from "../src/video.ts";

test("the first handler that wants a piece gets it", async () => {
  expect(await makeOf({ text: " https://example.com/a?b=1 " })).toEqual({ kind: "link", text: "https://example.com/a?b=1" });
  expect(await makeOf({ text: "https://example.com", plain: true })).toMatchObject({ kind: "note" });
  expect(await makeOf({ text: "see https://example.com" })).toMatchObject({ kind: "note" });
  expect(await makeOf({ text: "javascript:alert(1)" })).toMatchObject({ kind: "note" });
  expect(await makeOf({ text: "  " })).toBeUndefined();
  expect(await makeOf({ file: new File(["a,b"], "a.csv", { type: "text/csv" }) })).toMatchObject({ kind: "file", name: "a.csv" });
  register(({ text }) => (text?.startsWith("RECIPE") ? { kind: "note", text: "from a plugin" } : undefined));
  expect(await makeOf({ text: "RECIPE soup" })).toMatchObject({ text: "from a plugin" });
  expect(await makeOf({ text: "soup" })).toMatchObject({ text: "soup" });
});

test("YouTube addresses, and nothing that only looks like one", () => {
  expect(videoOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s")).toEqual({ id: "dQw4w9WgXcQ", start: 65 });
  expect(videoOf("https://youtu.be/dQw4w9WgXcQ?t=42")).toEqual({ id: "dQw4w9WgXcQ", start: 42 });
  expect(videoOf("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", start: 0 });
  for (const other of ["https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", "https://youtube.com/@name", "https://youtu.be/x\"><script>", "https://example.com"]) expect(videoOf(other)).toBeUndefined();
});

test("a pasted list of links gives each link once, and a text with links in it is left alone", () => {
  const [a, b] = ["https://youtu.be/dQw4w9WgXcQ", "https://pca.st/episode/1?t=2"];
  for (const list of [`${a}\n${b}`, `${a}\r\n\r\n${b}\r\n${a}`, `- ${a}\n- ${b}`, `${a} ${b}`, `${a},${b}`, `1. [One](${a})\n2. [Two](${b}).`, `First one\n${a}\nSecond one\n${b}`, `<${a}>; "${b}"`])
    expect([list, linksIn(list)]).toEqual([list, [a, b]]);
  for (const other of ["", a, `${a}\n${a}`, `See ${a}`, `${"Words about it. ".repeat(20)} ${a} and ${b}`, `One\nTwo\nThree\n${a} ${b}`, "javascript:alert(1)\nfile:///etc/passwd"]) expect([other, linksIn(other)]).toEqual([other, []]);
  expect(linksIn("https://en.example/wiki/Lake_(water)\n(https://example.com/a)\nhttps://web.example/save/https://example.com/x")).toEqual(["https://en.example/wiki/Lake_(water)", "https://example.com/a", "https://web.example/save/https://example.com/x"]);
});
