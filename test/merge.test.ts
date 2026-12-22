import { expect, test } from "bun:test";
import { changedLines, follow, merge } from "../src/merge.ts";

const base = "one\ntwo\nthree\nfour\nfive";
test("changes in different places are both kept", () => {
  expect(merge(base, "ONE\ntwo\nthree\nfour\nfive", "one\ntwo\nthree\nfour\nfive\nsix")).toBe("ONE\ntwo\nthree\nfour\nfive\nsix");
  expect(merge(base, "one\nthree\nfour\nfive", "one\ntwo\nthree\nnew\nfour\nfive")).toBe("one\nthree\nnew\nfour\nfive");
  expect(merge(base, "one\nTWO\nthree\nfour\nfive", "one\ntwo\nTHREE\nfour\nfive")).toBe("one\nTWO\nTHREE\nfour\nfive");
  expect(merge(base, "ONE\ntwo\nthree\nfour\nfive", "ONE\ntwo\nthree\nfour\nFIVE")).toBe("ONE\ntwo\nthree\nfour\nFIVE");
  expect([merge(base, base, "x"), merge(base, "x", base), merge(base, "x", "x"), merge("", "a", "")]).toEqual(["x", "x", "x", "a"]);
});

test("changes of the same lines are not guessed at", () => {
  for (const [one, other] of [["one\nA\nthree\nfour\nfive", "one\nB\nthree\nfour\nfive"], [`${base}\nA`, `${base}\nB`], ["one\nfour\nfive", "one\ntwo\nNEW\nthree\nfour\nfive"]]) {
    expect(merge(base, one!, other!)).toBeUndefined();
    expect(merge(base, other!, one!)).toBeUndefined();
  }
});

test("putting together gives the same whoever comes first, and nothing is lost", () => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let done = 0;
  for (let round = 0; round < 3000; round++) {
    const lines = Array.from({ length: next(9) }, () => "abc"[next(3)]!);
    const change = (mark: string) => {
      const some = [...lines];
      for (let times = 1 + next(2); times--; ) some.splice(next(some.length + 1), next(3), ...Array.from({ length: next(3) }, () => `${mark}${next(100)}`));
      return some.join("\n");
    };
    const text = lines.join("\n"), one = change("x"), other = change("y");
    const both = merge(text, one, other);
    expect(merge(text, other, one)).toBe(both!);
    if (both === undefined) continue;
    done++;
    for (const word of [...one.split("\n"), ...other.split("\n")].filter((line) => /^[xy]/.test(line))) expect(both.split("\n")).toContain(word);
    for (const at of [0, next(one.length + 1), one.length]) expect(follow(one, both, at)).toBeWithin(0, both.length + 1);
  }
  expect(done).toBeGreaterThan(500);
});

test("the cursor stays at its words", () => {
  const at = (text: string) => text.indexOf("|");
  for (const [before, after] of [["a\nb\nhe|re\nc", "new\na\nb\nhe|re\nc"], ["he|re\nb", "he|re\nb\nmore"], ["a\nb\nhe|re", "b\nhe|re"], ["a\nhere|", "A longer\nhere|"]])
    expect([before, follow(before!.replace("|", ""), after!.replace("|", ""), at(before!))]).toEqual([before!, at(after!)]);
});

test("changed lines are short, and very long texts are quick", () => {
  expect(changedLines(base, "one\nTWO\nthree\nfour\nfive\nsix")).toBe("Line 2:\n- two\n+ TWO\nLine 6:\n+ six");
  const long = Array.from({ length: 40_000 }, (_, at) => `line ${at}`);
  const start = performance.now();
  expect(merge(long.join("\n"), ["x", ...long].join("\n"), [...long, "y"].join("\n"))).toBe(["x", ...long, "y"].join("\n"));
  merge(long.join("\n"), long.map((line) => `${line}!`).join("\n"), [...long, "y"].join("\n"));
  expect(performance.now() - start).toBeLessThan(1500);
});

test("one side can win where they meet, and the rest of both is kept", () => {
  const mine = "one\nMINE\nthree\nfour\nfive\nsix", theirs = "one\nTHEIRS\nthree\nFOUR\nfive";
  expect(merge(base, mine, theirs)).toBeUndefined();
  expect(merge(base, mine, theirs, "one")).toBe("one\nMINE\nthree\nFOUR\nfive\nsix");
  expect(merge(base, mine, theirs, "other")).toBe("one\nTHEIRS\nthree\nFOUR\nfive\nsix");
});

test("a line that both added is not there twice", () => {
  expect(merge("intro\nend", "Intro\nfoo\nend", "intro\nfoo\nend")).toBeUndefined();
  expect(merge("intro\nend", "Intro\nfoo\nend", "intro\nfoo\nend", "one")).toBe("Intro\nfoo\nend");
});
