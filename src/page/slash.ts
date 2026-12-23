import type { SkillInfo } from "../shared.ts";

/** The name that is being typed: the word after a "/" at the very start, while the cursor is in it. */
export function typedName(text: string, caret: number): string | undefined {
  const name = /^\/([A-Za-z0-9_-]*)(?=\s|$)/.exec(text)?.[1];
  return name !== undefined && caret > 0 && caret <= name.length + 1 ? name : undefined;
}

/** Skills with these letters in their name. Those that begin with them come first. */
export function matching(skills: readonly SkillInfo[], typed: string): SkillInfo[] {
  const word = typed.toLowerCase();
  const rank = ({ name }: SkillInfo) => name.toLowerCase().indexOf(word);
  return skills.filter((one) => !one.problem && rank(one) >= 0).sort((a, b) => Number(rank(a) > 0) - Number(rank(b) > 0));
}

/** The question with a picked name in it, and where the cursor goes. What was written after the name stays. */
export function withName(text: string, name: string): { text: string; caret: number } {
  const rest = text.replace(/^\/[A-Za-z0-9_-]*/, "");
  return { text: `/${name}${/^\s/.test(rest) ? rest : ` ${rest}`}`, caret: name.length + 2 };
}
