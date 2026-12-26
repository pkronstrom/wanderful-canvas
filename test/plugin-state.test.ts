import { expect, test } from "bun:test";
import { missingOf, previewsBy, reachesOf, stateOf, usedOf } from "../src/plugin-state.ts";
import type { PluginType, PluginWant } from "../src/shared.ts";

const web = (name: string, address: string | undefined, more: Partial<PluginWant> = {}): PluginWant => ({ name, why: `Why ${name}`, address, needsKey: false, hasKey: false, on: !!address, ...more });
const program = (name: string, tool: string, found?: string): PluginWant => ({ ...web(name, undefined), on: !!found, program: { name: tool, found } });
const type = (id: string, uses: string[], on: boolean): PluginType => ({ id, name: id, shows: id, uses, on });

test("how a plugin stands says what is missing, and leaves out what only a type uses that is off", () => {
  const says = (...wants: PluginWant[]) => stateOf({ enabled: true, types: [], wants });
  expect(stateOf({ enabled: false, types: [], wants: [program("a", "one")] })).toBe("Off");
  expect([says(), says(web("a", "https://a.example/")), says(program("a", "one", "/bin/one")), says(web("a", undefined))]).toEqual(["On", "On", "On", "On"]);
  expect([says(program("a", "one"), program("b", "one")), says(program("a", "one"), program("b", "two"))]).toEqual(["one is missing", "one and two are missing"]);
  expect([says(web("a", "https://a.example/{key}", { needsKey: true })), says(web("a", "https://a.example/{key}", { needsKey: true, hasKey: true }))]).toEqual(["A key is missing", "On"]);
  const typed = { enabled: true, wants: [program("a", "one"), web("b", "https://a.example/"), web("c", "https://a.example/")], types: [type("off", ["a", "b"], false), type("on", ["b"], true)] };
  expect([usedOf(typed).map(({ name }) => name), missingOf(typed), stateOf(typed)]).toEqual([["b", "c"], [], "On"]);
});

test("one line names each site and each program once", () => {
  expect(reachesOf({ wants: [web("a", "https://one.example/a?q={q}"), web("b", "https://one.example/b"), web("c", "https://two.example:8000/{id}"), web("d", undefined), program("e", "tool", "/bin/tool"), program("f", "tool")] })).toBe("Connects to one.example and two.example:8000. Runs tool.");
  expect(reachesOf({ wants: [] })).toBeUndefined();
});

test("previews of any page come only from a plugin that is on and reads any site", () => {
  const page = (sites?: string[]) => web("page", undefined, { on: true, page: { sites, agents: false } });
  const by = (enabled: boolean, one: PluginWant, types: PluginType[] = []) => previewsBy({ enabled, types, wants: [one] })?.name;
  expect([by(true, page()), by(false, page()), by(true, page(["a.example"])), by(true, page(), [type("x", ["page"], false)])]).toEqual(["page", undefined, undefined, undefined]);
});
