import { type OfficeParserAST, OfficeGenerator, OfficeParser } from "officeparser";
import type { FileReader } from "../../../src/plugin-api.ts";
import { headOf, tidy } from "./words.ts";

const markdownOf = async (from: OfficeParserAST, content: OfficeParserAST["content"]) => String((await OfficeGenerator.generate({ ...from, metadata: {}, content } as OfficeParserAST, "md")).value);

export default (async ({ name, bytes }) => {
  let read: OfficeParserAST;
  try {
    read = await OfficeParser.parseOffice(Buffer.from(bytes), { fileType: /[^.]+$/.exec(name)![0].toLowerCase() as never });
  } catch (error) {
    throw new Error(/password|encrypt/i.test(String(error)) ? "It needs a password." : "It may be broken, or of another kind than its name says.");
  }
  const head = headOf(read.metadata as Record<string, unknown>, name);
  // A slide and a sheet have no heading of their own, and agents find their way by headings.
  const parts = read.content.filter(({ type }) => type === "slide" || type === "sheet");
  if (!parts.length) {
    const words = tidy(await markdownOf(read, read.content));
    if (!words) throw new Error("There is no text in it.");
    return { text: [/^# /m.test(words.slice(0, 2000)) ? "" : head.title, head.about, words].filter(Boolean).join("\n\n") };
  }
  const all: string[] = [];
  for (const [at, part] of parts.entries()) {
    let words = tidy(await markdownOf(read, [part]));
    const about = part.metadata as { slideNumber?: number; sheetName?: string } | undefined;
    let name = about?.sheetName ?? `Sheet ${at + 1}`;
    if (part.type === "slide") {
      // Its first line is its title, when nothing else stands there.
      const title = /^(?:#{1,6} +(.+)|\*\*(.+)\*\*)(?:\n|$)/.exec(words);
      name = `Slide ${about?.slideNumber ?? at + 1}${title ? `: ${title[1] ?? title[2]}` : ""}`;
      if (title) words = words.slice(title[0].length).trim();
    }
    all.push(`## ${name}\n\n${words || "(Nothing else in words.)"}`);
  }
  return { text: [head.title, head.about, ...all].filter(Boolean).join("\n\n") };
}) satisfies FileReader;
