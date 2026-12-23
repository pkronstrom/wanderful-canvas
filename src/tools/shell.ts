import { parse } from "unbash";

type Node = ReturnType<typeof parse>["commands"][number]["command"];
type Simple = Extract<Node, { type: "Command" }>;
type Word = NonNullable<Simple["name"]>;

/** Anything the reader is not certain about. It never leaves `programs`. */
class Unsure extends Error {}

/** Letters that the shell takes as they are without quotes. ~ at the start of something is a folder, and # there a comment. */
const plain = (text: string) => /^[\w@%+=:,./^~#-]*$/.test(text) && !/^#|(?:^|[=:])~/.test(text);

/** What a word says, when all of it is written out: letters without quotes, 'these' and "these". */
function wordOf(word: Word): string {
  // As a whole, because a ~ or # can also be in the middle of what stands in quotes.
  const parts = word.parts ?? [{ type: "Literal" as const, text: word.text, value: word.value }];
  return parts.map((part, at) => {
    if (part.type === "Literal" && part.text === part.value && plain(at && !/[=:]$/.test(parts[at - 1]!.text) ? `x${part.text}` : part.text)) return part.value;
    if (part.type === "SingleQuoted") return part.value;
    // Without \ too: which letters it takes away depends on the one after it.
    if (part.type === "DoubleQuoted" && !/[\\$`]/.test(part.text)) return part.text.slice(1, -1);
    throw new Unsure();
  }).join("");
}

/** The only places that output may be sent to: nowhere, and together with the other output. */
function harmless(redirect: Exclude<Simple["suffix"][number], Word>): boolean {
  if (redirect.type !== "Redirect" || !redirect.target) return false;
  const { descriptor, operator } = redirect;
  if (descriptor && !(descriptor.type === "FileDescriptor" && (descriptor.value === 1 || descriptor.value === 2))) return false;
  const target = wordOf(redirect.target);
  return (operator === ">&" && /^[12]$/.test(target)) || (operator === ">" && target === "/dev/null");
}

/**
 * Every program that a line runs, each as its plain words, or nothing when anything in it is not certain. Variables,
 * patterns, substitutions, files that are written, loops, functions and the like are never certain.
 */
export function programs(line: string): string[][] | undefined {
  const found: string[][] = [];
  const read = (node: Node): void => {
    if (node.type === "AndOr") return node.commands.forEach(read);
    if (node.type === "Pipeline" && !node.prefixes.length && node.operators.every((one) => one === "|")) return node.commands.forEach(read);
    if (node.type !== "Command" || !node.name || node.prefix.length) throw new Unsure();
    const words = [wordOf(node.name)];
    // The disk can take other letters for the plain ones, and then it is another program.
    if (/[^\x21-\x7e]/.test(words[0]!)) throw new Unsure();
    for (const part of node.suffix) {
      if (part.type === "Word") words.push(wordOf(part));
      else if (!harmless(part as Exclude<typeof part, Word>)) throw new Unsure();
    }
    found.push(words);
  };
  try {
    // The computer's bash is older than what the parser knows, so letters that only one of them may treat apart are left out.
    if (/[^\t\n\x20-\x7e]/.test(line.replace(/'[^']*'|"[^"]*"/g, ""))) return undefined;
    const script = parse(line);
    if (script.errors?.length) return undefined;
    for (const one of script.commands) {
      if (one.background) return undefined;
      read(one.command);
    }
    return found.length ? found : undefined;
  } catch {
    // Also when the parser itself gives up.
    return undefined;
  }
}
