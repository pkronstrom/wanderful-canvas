import { expect, test } from "bun:test";
import manifest from "./plugin.json";
import { draw, dress, type Drawing, fateOf, isHarmless } from "./src/drawing.ts";
import { fit, readView, zoom } from "./src/view.ts";
import { linesOf, readProposal, spanOf, wordsFor } from "./src/words.ts";

const colours = { sea: "#dce5ed", ink: "#152433", mut: "#43586b", line: "#9db3c7", hair: "#d9e3ec", paper: "#ffffff", soft: "#e3ecf4", deep: "#1d4f80", fill: "#1d4f80", on: "#ffffff", mag: "#ae3600", grid: "#d3dfe9" };
dress({ dark: false, font: "Arial, sans-serif", colours });
const drawn = async (text: string) => {
  const made = await draw(text);
  if ("problem" in made) throw new Error(made.problem);
  return made;
};
const wrong = async (text: string) => {
  const made = await draw(text);
  if (!("problem" in made)) throw new Error("It was drawn.");
  return made;
};
/** Every element, with its attributes, as Mermaid gave it. */
async function inside({ svg }: Drawing) {
  const all: { tag: string; attributes: [string, string][] }[] = [];
  await new HTMLRewriter().on("*", { element: (one) => void all.push({ tag: one.tagName, attributes: [...one.attributes] as [string, string][] }) }).transform(new Response(svg)).text();
  return all;
}

test("a new file can be drawn, and says what can be chosen", async () => {
  const { svg, width, height } = await drawn(manifest.attaches[0]!.new.text);
  expect(width > 100 && height > 20).toBe(true);
  for (const id of ['data-ast="n:idea"', 'data-ast="e:try&gt;done"', 'class="edgeLabel"']) expect(svg).toContain(id);
});

test("the common kinds of diagrams are in the script", async () => {
  for (const text of [
    "sequenceDiagram\n A->>B: hi", "classDiagram\n Animal <|-- Duck", "stateDiagram-v2\n [*] --> Still", "erDiagram\n CUSTOMER ||--o{ ORDER : places", "gantt\n dateFormat YYYY-MM-DD\n Task :a1, 2024-01-01, 3d",
    'pie\n "Dogs" : 3', "mindmap\n root((Idea))\n  One", "gitGraph\n commit", "timeline\n 2002 : LinkedIn", "journey\n section Go\n Walk: 5: Me", "flowchart-elk LR\n A-->B",
  ]) expect([text, (await drawn(text)).svg.startsWith("<svg")]).toEqual([text, true]);
});

test("a mistake is told in plain words with its line, also after front matter", async () => {
  expect(await wrong("flowchart LR\n A --> B\n B --> --> C")).toMatchObject({ line: 3, problem: expect.stringContaining("Expected a node id, got -->") });
  expect((await wrong("---\ntitle: x\n---\nflowchart LR\n A[open --> B")).line).toBe(5);
  expect(await wrong("hello there")).toEqual({ problem: "Begin with a kind of diagram that Mermaid knows, such as flowchart LR or sequenceDiagram." });
  expect((await wrong(" \n")).problem).toStartWith("This file is empty.");
});

test("nothing in a hostile file runs, loads or leads out", async () => {
  const evil = [
    'flowchart LR\n A["<img src=x onerror=alert(1)><script>alert(1)</script>"] -->|"<iframe src=javascript:alert(1)>"| B["<a href=\'https://evil.example\'>x</a>"]',
    'flowchart LR\n A-->B\n click A "javascript:alert(1)"\n click B "https://evil.example" _blank',
    'flowchart LR\n A-->B\n click A href "/api/quit" _self\n click B call alert(1)',
    'flowchart LR\n A@{img: "https://evil.example/x.png"} --> B@{img: "/api/x.png"}',
    "sequenceDiagram\n participant A\n link A: Go @ javascript:alert(1)\n links A: {\"x\": \"https://evil.example\"}\n A->>A: <iframe src=x>",
    'gantt\n dateFormat YYYY-MM-DD\n a :a1, 2024-01-01, 3d\n click a1 href "javascript:alert(1)"\n click a1 call foo()',
    '%%{init: {"securityLevel":"loose","flowchart":{"htmlLabels":true},"themeCSS":"*{background:url(https://evil.example)}","themeVariables":{"mainBkg":"url(https://evil.example)"},"fontFamily":"x;background:url(https://evil.example)"}}%%\nflowchart LR\n A["<b onclick=alert(1)>x</b>"]-->B\n click A "https://evil.example"',
    '---\nconfig:\n  securityLevel: loose\n  secure: []\n---\nflowchart LR\n A["<script>alert(1)</script>"]\n click A "javascript:alert(1)"',
    '%%{init: {"__proto__": {"securityLevel": "loose"}, "constructor": {"prototype": {"x": 1}}}}%%\nflowchart LR\n A-->B\n click A "javascript:alert(1)"',
    "classDiagram\n class A\n link A \"https://evil.example\"\n callback A \"alert\"",
  ];
  for (const text of evil) {
    const all = await inside(await drawn(text));
    const kept = all.filter(({ tag }) => fateOf(tag) === "keep");
    // What Mermaid itself leaves is only what the second look takes away.
    expect(new Set(all.filter((one) => !kept.includes(one)).map(({ tag }) => tag)).difference(new Set(["a", "image"]))).toEqual(new Set());
    const left = kept.flatMap(({ attributes }) => attributes.filter(([name, value]) => isHarmless(name, value) && name !== "xmlns"));
    expect(left.filter(([name, value]) => /^on|href/i.test(name) || /javascript:|https?:|\/api\//i.test(value))).toEqual([]);
  }
  expect(({} as { x?: number }).x).toBeUndefined();
  // Also the next file is still drawn with our own settings.
  expect((await drawn('flowchart LR\n A-->B\n click A "https://evil.example"')).svg).not.toContain("evil");
});

test("the second look keeps only shapes and words", () => {
  expect(["script", "style", "foreignObject", "image", "use", "animate", "iframe", "SCRIPT"].map(fateOf)).toEqual(Array(8).fill("drop"));
  expect([fateOf("a"), fateOf("path"), fateOf("tspan")]).toEqual(["open", "keep", "keep"]);
  for (const [name, value] of [["onclick", "x"], ["ONLOAD", "x"], ["href", "#a"], ["xlink:href", "x"], ["target", "_top"], ["style", "fill:url(https://x)"], ["fill", "URL( 'data:x')"], ["fill", "url(//x)"]]) expect([name, isHarmless(name!, value!)]).toEqual([name, false]);
  for (const [name, value] of [["fill", "url(#drawing-gradient)"], ["style", "--_mb:#fff"], ["d", "M0,0"]]) expect(isHarmless(name!, value!)).toBe(true);
});

test("a file cannot take the colours or raise the limits", async () => {
  const { svg } = await drawn('%%{init: {"theme":"forest","themeVariables":{"mainBkg":"#ff0000"},"fontFamily":"Comic Sans"}}%%\nflowchart LR\n A-->B');
  expect(svg).toContain(colours.soft);
  expect(/#ff0000|Comic/.test(svg)).toBe(false);
  const many = `%%{init: {"maxTextSize": 9999999, "maxEdges": 9999999}}%%\nflowchart LR\n${"A-->B\n".repeat(20_000)}`;
  expect((await wrong(many)).problem).toBe("This is too long to draw: more than 50,000 characters.");
  expect((await wrong(many.slice(0, 40_000))).problem).toStartWith("This is too large to draw.");
});

test("a file made to keep it busy ends soon", async () => {
  const row = (letter: string) => Array.from({ length: 44 }, (_, at) => `${letter}${at}`).join(" & ");
  const texts = [
    `flowchart LR\n ${row("a")} --> ${row("a")}`, `flowchart LR\n A${"[".repeat(45_000)}`, `flowchart LR\n A["\`${"**a*".repeat(12_000)}\`"]`, `flowchart LR\n A["${"word ".repeat(9_900)}"]`, `${"%%{init: ".repeat(5_000)}\nflowchart LR\n A-->B`,
    `---\n${"a: &a [*a,*a]\n".repeat(3_000)}---\nflowchart LR\n A-->B`, `flowchart LR\n${"subgraph a\n".repeat(4_000)}`, 'packet-beta\n 0-99999999: "x"', "gantt\n dateFormat YYYY-MM-DD\n tickInterval 1second\n a :a1, 0001-01-01, 9999-01-01",
  ];
  const start = performance.now();
  for (const text of texts) await draw(text);
  expect(performance.now() - start).toBeLessThan(5_000);
});

const source = "flowchart LR\n  A[Start] -->|go| B{Really?}\n  %% A is first\n  B --> AB[Other]\n  B --> C\n";
test("a question about a part takes the lines that name it", () => {
  expect(linesOf(source, { id: "n:A", words: "Start" })).toEqual([2]);
  expect(linesOf(source, { id: "e:A>B", words: "go" })).toEqual([2]);
  expect(linesOf(source, { id: "n:B", words: "Really?" })).toEqual([2, 4, 5]);
  expect(linesOf("sequenceDiagram\n A->>B: 1\n Note over A,B: x+(y", { id: "note:1", words: "x+(y" })).toEqual([3]);
  expect(linesOf(source, { id: "n:[*]start", words: "" })).toEqual([]);
  const { label, text } = wordsFor(source, [{ id: "e:A>B", words: "go" }]);
  expect(label).toBe('"go" in the diagram');
  expect(text).toContain("- go (A to B)");
  expect(text).toContain("2:   A[Start] -->|go| B{Really?}");
  expect(text).not.toContain("AB[Other]");
  expect(text).toContain("marked diagram");
});
test("without a choice the whole diagram goes along, and one that is too long is left to Wanderful", () => {
  expect(wordsFor(source, [])).toMatchObject({ label: "the whole diagram", text: expect.stringContaining("B --> AB[Other]") });
  expect(wordsFor("x".repeat(20_000), [])).toEqual({ label: "", text: "" });
  expect(wordsFor("", [])).toEqual({ label: "", text: "" });
  const long = wordsFor("A ".repeat(15_000), [{ id: "n:A", words: "A" }]);
  expect(long.text.length).toBeLessThan(20_000);
});
test("a proposal that is empty or was cut is not shown", () => {
  expect([readProposal(source), readProposal(" \n"), readProposal("x".repeat(20_000))]).toEqual([source, undefined, undefined]);
});
test("the place of a line in the text", () => {
  expect(source.slice(...spanOf(source, 2))).toBe("  A[Start] -->|go| B{Really?}");
  expect(spanOf("a", 9)).toEqual([1, 1]);
});

test("zooming keeps what is under the point, and a view from last time can be anything", () => {
  const view = fit({ width: 200, height: 100 }, { width: 420, height: 400 }, 10, 10);
  expect(view).toEqual({ x: 10, y: 100, k: 2 });
  const next = zoom(view, 1.5, { x: 100, y: 200 });
  expect([(100 - next.x) / next.k, (200 - next.y) / next.k]).toEqual([(100 - view.x) / view.k, (200 - view.y) / view.k]);
  expect(zoom({ x: 0, y: 0, k: 0.01 }, 0.5, { x: 0, y: 0 }).k).toBe(0.01);
  expect([readView('{"x":1,"y":2,"k":3}'), readView("{"), readView('{"x":1,"y":2,"k":0}'), readView("null"), readView('{"x":"1","y":2,"k":1}')]).toEqual([{ x: 1, y: 2, k: 3 }, undefined, undefined, undefined, undefined]);
});

test("what agents are told about the form can be drawn", async () => {
  const label = /quotes: (a\[".*?"\])/.exec(manifest.attaches[0]!.agents)![1]!;
  await drawn(`flowchart TD\n  ${label} --> b`);
});
