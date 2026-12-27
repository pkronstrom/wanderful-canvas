import { expect, test } from "bun:test";
import { firstLines, type Hunk, linesIn, readDiff, sumOf, wordsFor } from "./src/diff.ts";

const PATCH = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@ function a() {
 one
--- two
+++ three

@@ -10 +10,2 @@
-x
\\ No newline at end of file
+x
+<img src=x onerror=alert(1)>
diff --git a/old.txt b/new.txt
similarity index 100%
rename from old.txt
rename to new.txt
diff --git a/p.png b/p.png
new file mode 100644
Binary files /dev/null and b/p.png differ
diff --git a/gone.md b/gone.md
deleted file mode 100644
--- a/gone.md
+++ /dev/null
@@ -1 +0,0 @@
-bye
`;

test("a patch of git is read file by file", () => {
  const all = readDiff(PATCH);
  expect(all.map(({ name, from, kind, added, removed }) => [name, from, kind, added, removed])).toEqual([["src/a.ts", undefined, "changed", 3, 2], ["new.txt", "old.txt", "renamed", 0, 0], ["p.png", undefined, "binary", 0, 0], ["gone.md", undefined, "deleted", 0, 1]]);
  // Lines that look like the names of files are lines.
  expect(all[0]!.hunks[0]).toEqual({ about: "function a() {", lines: [{ sign: " ", text: "one", before: 1, after: 1 }, { sign: "-", text: "-- two", before: 2 }, { sign: "+", text: "++ three", after: 2 }, { sign: " ", text: "", before: 3, after: 3 }] });
  expect(all[0]!.hunks[1]!.lines.at(-1)).toEqual({ sign: "+", text: "<img src=x onerror=alert(1)>", after: 11 });
  expect(all.map((one) => one.raw).join("\n")).toBe(PATCH.trimEnd());
  expect(sumOf(all)).toBe("4 files, 3 added, 3 removed");
});

test("one without git, with times behind the names", () => {
  const all = readDiff("Only in x: y\r\n--- a.txt\t2026-01-01\r\n+++ b.txt\t2026-01-02\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n--- c.txt\r\n+++ c.txt\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n");
  expect(all.map(({ name, added, removed }) => [name, added, removed])).toEqual([["b.txt", 1, 1], ["c.txt", 1, 1]]);
});

test("what is broken or no patch gives what can be read, and ends", () => {
  for (const text of ["", "hello", "@@ -1 +1 @@\n-a", "diff --git x", "--- a\n"]) expect(readDiff(text)).toEqual([]);
  expect(readDiff("--- a\n+++ a\n@@ -1,999999999 +1,999999999 @@\n a\n")[0]!.hunks[0]!.lines.length).toBe(2);
  expect(readDiff("--- a\n+++ a\n@@ nonsense @@\n+a\n")[0]!.hunks).toEqual([]);
});

test("only what is chosen goes along, and a cut is said", () => {
  const all = readDiff(PATCH);
  expect(wordsFor([])).toEqual({ label: "", text: "" });
  expect(wordsFor([all[3]!])).toEqual({ label: "changes in gone.md", text: all[3]!.raw });
  const cut = wordsFor(all, 100);
  expect([cut.label, cut.text.endsWith("\n(cut here)"), cut.text.length < 120]).toEqual(["the first part of the changes in 4 files", true, true]);
});

test("long changes are shown in steps, with no line lost or shown twice", () => {
  const line = (text: string) => ({ sign: "+" as const, text });
  const hunks: Hunk[] = [{ about: "a", lines: ["1", "2", "3"].map(line) }, { about: "b", lines: ["4", "5"].map(line) }];
  for (const most of [1, 2, 3, 4, 5, 9]) {
    const seen: string[] = [];
    for (let rest = hunks; rest.length; ) {
      const step = firstLines(rest, most);
      expect(linesIn(step.first)).toBeGreaterThan(0);
      expect(linesIn(step.first)).toBeLessThanOrEqual(most);
      seen.push(...step.first.flatMap((one) => one.lines.map(({ text }) => text)));
      rest = step.rest;
    }
    expect(seen).toEqual(["1", "2", "3", "4", "5"]);
  }
});
