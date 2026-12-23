import mermaid, { MermaidError } from "mermaid";
import type { Look } from "../../../src/plugin-api.ts";

export type Drawing = { svg: string; width: number; height: number };
/** `line` counts from 1, and is only there when the mistake has a place. */
export type Problem = { problem: string; line?: number };

/** More than this could keep the page busy. Mermaid has limits of its own for how much work a drawing is. */
const MOST_TEXT = 50_000;
const MOST_LINES = 2_000;

/** The colours are those of the app, also when the file names others: a file cannot know if it is shown in light or dark. */
export function dress({ colours, dark, font }: Pick<Look, "colours" | "dark" | "font">) {
  const { ink, mut, line, paper, soft, deep } = colours;
  mermaid.initialize({
    startOnLoad: false,
    // Stricter than "strict", which lets links and pictures of the web through.
    securityLevel: "stricter",
    maxTextSize: MOST_TEXT,
    maxEdges: MOST_LINES,
    // What a file may not set. Mermaid adds everything about safety and limits by itself.
    secure: ["theme", "themeVariables", "darkMode", "fontFamily"],
    theme: dark ? "dark" : "default",
    fontFamily: font,
    themeVariables: {
      background: paper, primaryColor: soft, primaryTextColor: ink, primaryBorderColor: deep, lineColor: mut, textColor: ink, titleColor: ink,
      mainBkg: soft, nodeBorder: deep, nodeTextColor: ink, clusterBkg: paper, clusterBorder: line, edgeLabelBackground: paper, signalColor: mut, signalTextColor: ink, dropShadow: "none",
    },
  });
}

export async function draw(text: string): Promise<Drawing | Problem> {
  try {
    const { svg, width, height } = await mermaid.render("drawing", text);
    return { svg, width, height };
  } catch (error) {
    return problemOf(error, text);
  }
}

function problemOf(error: unknown, text: string): Problem {
  if (!text.trim()) return { problem: "This file is empty. Begin with a kind of diagram, such as: flowchart LR" };
  if (!(error instanceof MermaidError)) return { problem: "This could not be drawn." };
  const line = error.diagnostics.length ? error.line : undefined;
  if (error.code === "SYNTAX" || error.code === "SEMANTIC") return { problem: error.shortMessage.replaceAll("`", "").slice(0, 300), line };
  if (error.code === "UNSUPPORTED_DIAGRAM") return { problem: "Begin with a kind of diagram that Mermaid knows, such as flowchart LR or sequenceDiagram." };
  if (error.code === "LIMIT") return { problem: text.length > MOST_TEXT ? `This is too long to draw: more than ${MOST_TEXT.toLocaleString("en")} characters.` : "This is too large to draw. Make it smaller, or divide it into more files.", line };
  return { problem: "This could not be drawn." };
}

const SHAPES = new Set("svg g path rect circle ellipse polygon polyline line text tspan title desc defs linearGradient stop".split(" "));
/** What becomes of an element of a drawing. Of a link only the words are kept, and pictures and all that moves are left out. */
export const fateOf = (tag: string): "keep" | "open" | "drop" => (SHAPES.has(tag) ? "keep" : tag === "a" ? "open" : "drop");
/** Nothing that leads out, loads or runs. A gradient of the drawing itself is `url(#…)`. */
export const isHarmless = (name: string, value: string) => !/^on|href$|^(target|rel|cursor)$/i.test(name) && !/url\(\s*(?!["']?#)/i.test(value);
