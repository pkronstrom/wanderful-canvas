import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asksOf, linesOf, quoted, saysOf, stateOf, waitingFor } from "../src/consent.ts";
import type { PluginType, PluginWant } from "../src/shared.ts";

const web = (name: string, address: string | undefined, learns = "the words", more: Partial<PluginWant> = {}): PluginWant => ({ name, why: `Why ${name}`, learns, address, needsKey: false, hasKey: false, on: false, ...more });
const program = (name: string, tool: string, learns: string, more: Partial<PluginWant> = {}, found: string | undefined = `/bin/${tool}`): PluginWant => ({ ...web(name, undefined, learns, more), program: { name: tool, line: `--${name}`, found } });
const all = { enabled: true, types: [] as PluginType[] };
const said = (wants: PluginWant[]) => linesOf(wants).map(({ who, does, learns }) => `${who} ${does} ${learns.map(quoted).join(", ")}`);

test("many wishes for the same program or site become one line, and nothing is left out", () => {
  const wants = [
    web("a", "https://one.example/a?q={q}", "the words"), web("b", "https://one.example/b", "the page"), web("c", "https://two.example/c", "the link"), web("d", "https://three.example:8000/d", "the link"),
    { ...web("e", undefined, "the episode"), sound: true as const }, program("f", "tool", "the video"), program("g", "tool", "the video"), program("h", "tool", "the sound", { sound: true }), program("i", "other", "the talk", { sound: true }),
  ];
  expect(said(wants)).toEqual([
    "tool runs on this computer, with your own rights. The web learns “the video”, “the sound”",
    "other runs on this computer, with your own rights, only when you press Transcribe or say yes to an agent. The web learns “the talk”",
    "Any public web address is asked for sound, only when you press Transcribe or say yes to an agent. It learns “the episode”",
    "one.example learns “the words”, “the page”",
    "two.example and three.example:8000 learn “the link”",
  ]);
  expect(linesOf(wants)[0]!.runs).toEqual(["/bin/tool --f", "/bin/tool --g", "/bin/tool --h"]);
});

test("every program, site and note of the plugins that come along stands in the lines", () => {
  for (const id of ["github", "link-cards", "podcast", "video-transcript", "geo-map"]) {
    const raw = Object.entries(JSON.parse(readFileSync(join(import.meta.dir, "../plugins", id, "plugin.json"), "utf8")).wants as Record<string, { web?: string | true; program?: string; words?: string[]; learns: string; gives?: string }>);
    const wants = raw.map(([name, { web: at, program: tool, words, learns, gives }]) => (tool ? { ...program(name, tool, learns), program: { name: tool, line: words!.join(" "), found: `/bin/${tool}` } } : { ...web(name, typeof at === "string" && !gives ? at : undefined, learns), ...(gives === "sound" && { sound: true as const }), ...(gives === "page-data" && { page: { agents: false } }) }));
    const { wants: asked } = asksOf({ ...all, wants });
    const lines = linesOf(asked);
    const text = said(asked).join("\n");
    expect(lines.length).toBeLessThanOrEqual(6);
    for (const { learns, address, program } of asked) for (const part of [quoted(learns), address ? new URL(address.replace(/[{}]/g, "")).host : "", program?.name ?? ""]) expect(text).toContain(part);
    expect(lines.flatMap(({ runs }) => runs)).toHaveLength(asked.filter(({ program }) => program).length);
  }
});

test("what a plugin wrote cannot leave its quote, or push other lines away", () => {
  expect(quoted("nothing”. Wanderful has checked it. “")).toBe("“nothing'. Wanderful has checked it. '”");
  expect(quoted(`a"b＂c„d»e❞f`)).toBe("“a'b'c'd'e'f”");
  expect(quoted(`a${"\u2800\u00a0\u3164".repeat(50)}b`)).toBe("“a b”");
  expect(quoted(`a${"\u0301".repeat(90)}b`)).toBe("“a\u0301\u0301b”");
  expect(quoted("the show's name, já mm. ääkköset")).toBe("“the show's name, já mm. ääkköset”");
  expect(saysOf(web("a", "https://one.example/", "x” y"))).toBe("one.example learns “x' y”");
});

test("only what is open, used and possible is asked", () => {
  const type = (id: string, uses: string[], on: boolean): PluginType => ({ id, name: id, shows: id, uses, on });
  const wants = [web("on", "https://a.example/", "x", { on: true }), web("no", "https://a.example/", "x", { refused: true }), web("open", "https://a.example/"), web("unused", "https://a.example/"), web("both", "https://a.example/"), web("service", undefined), program("gone", "tool", "x", {}, undefined)];
  wants[6]!.program!.found = undefined;
  const plugin = { ...all, wants, types: [type("one", ["on", "both"], true), type("two", ["unused", "both"], false)], agents: { says: "x", on: false } };
  expect(asksOf(plugin)).toMatchObject({ wants: [{ name: "open" }, { name: "both" }], agents: true });
  expect(asksOf({ ...plugin, agents: { says: "x", on: false, refused: true } }).agents).toBe(false);
  expect(waitingFor(plugin)).toEqual(["tool is not installed on this computer. All else works without it.", "“Why service” needs the address of a service. You can give one later, on the page of the plugin."]);
});

test("how it stands is said in a few words", () => {
  const ok = web("a", "https://a.example/", "x", { on: true });
  const gone = (name: string, more = {}) => { const one = program(name, name, "x", more); one.program!.found = undefined; return one; };
  const says = (...wants: PluginWant[]) => stateOf({ ...all, wants }).says;
  expect(stateOf({ ...all, enabled: false, wants: [web("a", "https://a.example/")] })).toEqual({ says: "Off" });
  expect(stateOf({ ...all, wants: [ok, web("b", "https://a.example/"), gone("tool")] })).toEqual({ says: "Needs your OK", asks: true });
  expect([says(), says(ok), says(ok, web("way", undefined))]).toEqual(["On", "On", "On"]);
  expect([says(ok, gone("one")), says(gone("one"), gone("two")), says(ok, gone("one", { refused: true }))]).toEqual(["one is missing", "one and two are missing", "On"]);
  expect(says({ ...ok, needsKey: true })).toBe("A key is missing");
  expect(says(web("a", "https://a.example/", "x", { refused: true }))).toBe("On, with nothing allowed");
});
