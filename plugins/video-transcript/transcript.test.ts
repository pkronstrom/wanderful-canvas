import { expect, test } from "bun:test";
import type { Answer } from "../../src/plugin-api.ts";
import read from "./src/read.ts";
import { bestOf, readCaptions, readSubtitles, readVideo, titleIn, videoAt } from "./src/transcript.ts";

const info = (more: object = {}) => JSON.stringify({ id: "abcdefghijk", title: "Ponds", channel: "Garden", duration: 3700, language: "fi", chapters: [{ title: "Start", start_time: 0 }, { title: "End", start_time: 60 }], subtitles: { en: [], fi: [], live_chat: [] }, automatic_captions: { "fi-orig": [], sv: [] }, ...more });
const captions = JSON.stringify({ events: [{ tStartMs: 0 }, { tStartMs: 1000, segs: [{ utf8: "Hello\n" }, { utf8: "there" }] }, { tStartMs: 20_000, segs: [{ utf8: "still *here*" }] }, { tStartMs: 65_000, segs: [{ utf8: "the end" }] }] });
const asked: unknown[] = [];
const link = (address: string, answers: Answer[], may = ["youtube", "yle"]) => { asked.length = 0; return read({ address, may, ask: async (what, values) => { asked.push([what, values]); return answers.shift()!; } }); };

test("a YouTube video becomes its transcript, from the captions in its own language", async () => {
  const found = await link("https://youtu.be/abcdefghijk", [{ printed: info(), files: [{ name: "video.fi-orig.json3", text: "{}" }, { name: "video.en.json3", text: captions }] }, { printed: info(), files: [{ name: "video.fi.json3", text: captions }] }]);
  expect(found).toEqual({ title: "Ponds", text: "# Ponds\n\nGarden · 1:01:40\nhttps://www.youtube.com/watch?v=abcdefghijk\n\n## Start\n\n[0:01](https://youtu.be/abcdefghijk?t=1) Hello there still \\*here\\*\n\n## End\n\n[1:05](https://youtu.be/abcdefghijk?t=65) the end\n" });
  expect(asked).toEqual([["youtube", { language: "en" }], ["youtube", { language: "fi" }]]);
});

test("which captions are best", () => {
  const best = (more: object) => bestOf(readVideo(info(more))!);
  expect(best({})).toBe("fi");
  expect(best({ subtitles: { en: [] } })).toBe("fi-orig");
  expect(best({ subtitles: { ar: [], en: [] }, automatic_captions: {}, language: "fi" })).toBe("en");
  expect(best({ subtitles: {}, language: null, automatic_captions: { "ar-orig": [], "en-orig": [] } })).toBe("en-orig");
  expect(best({ subtitles: { ar: [], "en-GB": [] }, language: "en-US", automatic_captions: { "en-orig": [] } })).toBe("en-GB");
  // Only translations by a machine.
  expect(best({ subtitles: {}, automatic_captions: { en: [], sv: [] } })).toBeUndefined();
});

test("it says why there is no transcript", async () => {
  const at = "https://www.youtube.com/watch?v=abcdefghijk";
  await expect(link(at, [{ printed: "", files: [] }])).rejects.toThrow("could not read this video");
  await expect(link(at, [{ printed: info({ subtitles: {}, automatic_captions: {} }), files: [] }])).rejects.toThrow("no captions");
  await expect(link(at, [{ printed: info({ subtitles: {} }), files: [{ name: "video.fi-orig.json3", text: "<html>" }] }])).rejects.toThrow("did not give the captions");
  await expect(link("https://areena.yle.fi/1-77139163", [{ printed: "", files: [{ name: "a.mkv", text: "x" }] }])).rejects.toThrow("no subtitles");
});

test("what is no video, or not allowed, is left to Wanderful", async () => {
  expect(await link("https://youtu.be/abcdefghijk", [], ["yle"])).toBeUndefined();
  for (const other of ["https://www.youtube.com/@garden", "https://www.youtube.com/playlist?list=PLabcdefghijk", "https://www.youtube.com/", "https://areena.yle.fi/tv", "https://areena.yle.fi/tv/ohjelmat/57-6Ave89X7L"]) expect(await link(other, [])).toBeUndefined();
  expect(asked).toEqual([]);
  expect(["https://m.youtube.com/shorts/abcdefghijk?x=1", "https://youtu.be/abcdefghijk?t=4", "https://areena.yle.fi/1-77139163?t=3", "https://arenan.yle.fi/1-77139163"].map(videoAt)).toEqual(["youtube", "youtube", "yle", "yle"]);
});

test("subtitles of Yle, with what stands there twice only once", async () => {
  const srt = "1\n00:08:47,834 --> 00:08:51,674\nBoris?\n- Hyvää <i>päivää</i>.\n\n2\n00:08:47,834 --> 00:08:51,674\nBoris?\n- Hyvää päivää.\n\n3\n01:09:00,000 --> 01:09:02,000\n# Me istumme\n\n4\nbroken\n";
  expect(readSubtitles(srt)).toEqual([{ at: 527, words: "Boris? - Hyvää päivää." }, { at: 4140, words: "# Me istumme" }]);
  expect(readSubtitles("WEBVTT\r\n\r\n00:01.500 --> 00:02.000 align:left\r\nHei\r\n")).toEqual([{ at: 1, words: "Hei" }]);
  const files = [{ name: "Historia: Extra: 2026-10-26T00:01.swe.srt", text: srt.replaceAll("Boris", "Bo") }, { name: "Historia: Extra: 2026-10-26T00:01.fin.srt", text: srt }];
  const found = await link("https://areena.yle.fi/1-77139163", [{ printed: "", files }]);
  expect(found).toEqual({ title: "Historia: Extra", text: "# Historia: Extra\n\nYle Areena\nhttps://areena.yle.fi/1-77139163\n\n8:47 Boris? - Hyvää päivää.\n\n1:09:00 \\# Me istumme\n" });
  expect(titleIn("2026-10-26T00:01.srt")).toBe("Yle Areena");
});

test("anything can come back, and nothing of it breaks", () => {
  for (const text of ["", "null", "[]", '{"events":3}', '{"events":[null,{"segs":3},{"tStartMs":"x","segs":[null,{"utf8":4}]}]}']) expect(readCaptions(text)).toEqual([]);
  for (const text of ["", "null", "{}", '{"id":"../../x"}', '{"id":"abcdefghijk/<b>"}']) expect(readVideo(text)).toBeUndefined();
  expect(readVideo('{"id":"abcdefghijk","title":3,"chapters":[1,{"title":"a"}],"subtitles":[],"duration":-1}')).toMatchObject({ title: "", duration: 0, chapters: [{ title: "a", at: 0 }], written: [] });
});
