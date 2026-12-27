/** What the box of a link, a PDF or a text file shows of a longer text. */

const PREVIEW = 300;
/** A line that is only an address, also as one of a list. */
const ADDRESS = /^(- )?https?:\/\/\S+$/;
/** A heading at the end has nothing under it. */
const lastHeading = /(^|\n\n)#{1,6} [^\n]*\s*$/;

/** The paragraph right under the title is a list of facts when one of its lines is the address. Each fact is a line of its own there. */
const isFacts = (parts: string[]) => !!parts[0]?.startsWith("# ") && !!parts[1]?.split("\n").some((one) => ADDRESS.test(one));

/** Markdown would run lines together into one paragraph. Those of a list are apart already. */
const apart = (facts: string) => facts.replace(/ *\n(?!- )/g, "  \n");

/** Each fact stays on its own line. Everything else is left as it is, because many texts are broken into lines anywhere. */
export function factsInLines(text: string): string {
  const parts = text.split("\n\n");
  return isFacts(parts) ? [parts[0], apart(parts[1]!), ...parts.slice(2)].join("\n\n") : text;
}

/** The text without what the box shows already: the title, and the address of the link. */
export function withoutHead(text: string): string {
  const parts = text.split("\n\n");
  if (!parts[0]!.startsWith("# ")) return text;
  if (!isFacts(parts)) return parts.slice(1).join("\n\n");
  const facts = parts[1]!.split("\n").filter((one) => !ADDRESS.test(one)).join("\n");
  return [...(facts ? [apart(facts)] : []), ...parts.slice(2)].join("\n\n");
}

/** What stands under a card in full: the text, apart from the title, the facts about it and words the card has too. Facts that say more than the card, such as a licence, are kept to open. */
export function underCard(text: string, summary: string): { facts: string; rest: string } {
  const parts = text.replace(/\r\n/g, "\n").split("\n\n");
  if (!parts[0]!.startsWith("# ")) return { facts: "", rest: text };
  const facts = isFacts(parts);
  const under = parts[0]!.split("\n").slice(1).join("\n");
  const rest = [...(under ? [under] : []), ...parts.slice(facts ? 2 : 1)];
  // The card has said its first words already, when they are the same.
  if (rest[0]?.trim() === summary.trim()) rest.shift();
  return { facts: facts ? apart(parts[1]!) : "", rest: rest.join("\n\n") };
}

/** The beginning: whole paragraphs when they fit, and no heading without anything under it. */
export function beginning(body: string): { text: string; more: boolean } {
  if (body.length <= PREVIEW) return { text: body.replace(lastHeading, ""), more: false };
  const whole = body.slice(0, Math.max(0, body.lastIndexOf("\n\n", PREVIEW))).replace(lastHeading, "");
  const space = body.lastIndexOf(" ", PREVIEW);
  const text = whole.length > PREVIEW / 3 ? whole : body.slice(0, space > PREVIEW / 3 ? space : PREVIEW).replace(lastHeading, "");
  return { text: `${text} …`, more: true };
}
