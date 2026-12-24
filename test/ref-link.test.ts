import { expect, test } from "bun:test";
import { addressOf, targetInAddress } from "../src/ref-link.ts";
import { named, pastedRef, placeOf } from "../src/page/refs.ts";
import type { MapState } from "../src/shared.ts";

test("the address of a box, an answer or a canvas is read back as the same", () => {
  for (const to of [{ box: "b-1" }, { box: "b-1", answer: "a-2" }, { canvas: "c-3" }]) expect(targetInAddress(addressOf("http://127.0.0.1:4747", "p", to))).toEqual({ project: "p", to });
  // The same app under another name.
  expect(targetInAddress(" https://mac.example:8447/#project=p&box=b \n")).toEqual({ project: "p", to: { box: "b" } });
});

test("what is no reference is left alone", () => {
  for (const text of ["", "words", "https://example.com/", "http://127.0.0.1:4747/#project=p", "http://x/#box=b", "http://x/#project=p&box=", "http://x/#project=p&box=a%2Fb", "http://x/#project=p&box=b&answer=..%2F", "http://x/page#project=p&box=b", "http://x/?q=1#project=p&box=b", "file:///#project=p&box=b", `http://x/#project=p&box=${"b".repeat(101)}`]) expect([text, targetInAddress(text)]).toEqual([text, undefined]);
});

test("a copied reference never has the key of the page in it, and its title cannot be HTML", async () => {
  const names = ["location", "localStorage", "history"] as const;
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true });
  put("location", { href: "http://127.0.0.1:4747/#key=SECRET&project=p", origin: "http://127.0.0.1:4747", hash: "#key=SECRET&project=p" });
  put("localStorage", { getItem: () => "SECRET", setItem: () => {} });
  put("history", { replaceState: () => {} });
  try {
    const { referenceTo } = await import("../src/page/copy.ts");
    const made = referenceTo("p", { box: "b", answer: "a" }, 'Ferns <b>"&');
    expect(made.from()).toBe("http://127.0.0.1:4747/#project=p&box=b&answer=a");
    expect(made.html).toBe('<a href="http://127.0.0.1:4747/#project=p&#38;box=b&#38;answer=a">Ferns &#60;b&#62;&#34;&#38;</a>');
  } finally {
    for (const [at, name] of names.entries()) if (before[at]) Object.defineProperty(globalThis, name, before[at]!); else delete (globalThis as Record<string, unknown>)[name];
  }
});

test("a target is found where it is now, and not when it or its canvas was removed", () => {
  const state = {
    tabs: [{ id: "one", removed: false }, { id: "two", removed: false }, { id: "gone", removed: true }],
    conversations: [{ id: "talk", tab: "one" }, { id: "earlier", tab: "two" }, { id: "binned", tab: "one", removed: true }, { id: "far", tab: "gone" }],
    items: [{ id: "note", tab: "two" }],
    exchanges: [{ id: "moved", conversationId: "earlier" }, { id: "lost", conversationId: "binned" }],
  } as unknown as MapState;
  expect(placeOf(state, { box: "talk" })).toMatchObject({ id: "talk", tab: "one" });
  expect(placeOf(state, { box: "note" })).toMatchObject({ id: "note", tab: "two" });
  expect(placeOf(state, { box: "talk", answer: "moved" })).toEqual({ id: "earlier", tab: "two", answer: "moved" });
  expect(placeOf(state, { canvas: "two" })).toMatchObject({ tab: "two" });
  for (const to of [{ box: "binned" }, { box: "far" }, { box: "talk", answer: "lost" }, { box: "nothing" }, { canvas: "gone" }]) expect(placeOf(state, to)).toBeUndefined();
});

test("a pasted address becomes a reference only when it is of this project and leads somewhere", () => {
  const state = {
    project: { id: "p" }, tabs: [{ id: "one", removed: false }], exchanges: [],
    conversations: [{ id: "talk", tab: "one", name: "Ferns" }],
    items: [{ id: "note", tab: "one", kind: "note", title: "Soil", text: "x" }, { id: "ref", tab: "one", kind: "ref", title: "Old name", text: "box/talk" }],
  } as unknown as MapState;
  const at = (ids: string) => pastedRef(state, `http://127.0.0.1:4747/#${ids}`);
  expect(at("project=p&box=talk")).toBe("box/talk");
  // One to a reference is one to what that points to.
  expect(at("project=p&box=ref")).toBe("box/talk");
  for (const ids of ["project=q&box=talk", "project=p&box=gone", "project=p"]) expect(at(ids)).toBeUndefined();
  expect(named(state).map((one) => one.title)).toEqual(["Soil", "Ferns"]);
  expect(named({ ...state, conversations: [] })[1]!.title).toBe("Old name");
});
