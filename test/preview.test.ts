import { expect, test } from "bun:test";
import { beginning, factsInLines, underCard, withoutHead } from "../src/page/preview.ts";

const episode = `# Frogs\n\nEpisode of Ponds\nPublished today\nhttps://a.example/1\nNo words here.\n\n## Show notes\n\n> ${"frog ".repeat(100)}`;

test("facts keep their lines, and the title and the address are not repeated", () => {
  expect(withoutHead(episode)).toStartWith("Episode of Ponds  \nPublished today  \nNo words here.\n\n## Show notes");
  expect(factsInLines(episode)).toContain("Published today  \nhttps://a.example/1  \nNo words");
  expect(withoutHead("# A\n\n- One\n- https://a.example/1\n\nText")).toBe("- One\n\nText");
  expect(withoutHead("# A\n\nhttps://a.example/1\n\nText")).toBe("Text");
  // Any other text may be broken into lines anywhere.
  expect(factsInLines("# A\n\nWords that go\non here.")).toBe("# A\n\nWords that go\non here.");
  expect(withoutHead("# A\n\nWords that go\non here.")).toBe("Words that go\non here.");
  expect(withoutHead("Words")).toBe("Words");
});

test("the beginning never ends with a heading, and is not cut when it is short", () => {
  const facts = "f".repeat(150);
  expect(beginning(`${facts}\n\n## Show notes\n\n${"x".repeat(400)}`)).toEqual({ text: `${facts} …`, more: true });
  expect(beginning(withoutHead(episode)).text).toMatch(/## Show notes\n\n> frog .*frog …$/s);
  expect(beginning("Text\n\n## Empty")).toEqual({ text: "Text", more: false });
  expect(beginning("Short")).toEqual({ text: "Short", more: false });
  expect(beginning("## Only")).toEqual({ text: "", more: false });
  expect(beginning("y".repeat(400)).text).not.toBe(" …");
});

test("under a card, its title and words are not said again, and the facts can be opened", () => {
  expect(underCard("# A\n\n- One\n- https://a.example/1\n\nShort.\n\nLong.", "Short.")).toEqual({ facts: "- One\n- https://a.example/1", rest: "Long." });
  expect(underCard("# A\n\nText", "Other")).toEqual({ facts: "", rest: "Text" });
  // Other line ends, and words right under the title.
  expect(underCard("# A\r\n\r\nText", "Other").rest).toBe("Text");
  expect(underCard("# A\nText\n\nMore", "Other").rest).toBe("Text\n\nMore");
  expect(underCard("No title", "")).toEqual({ facts: "", rest: "No title" });
});
