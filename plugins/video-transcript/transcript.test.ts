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
  expect(found).toEqual({ title: "Ponds", text: "# Ponds\n\nGarden · 1:01:40\nCaptions: fi\nhttps://www.youtube.com/watch?v=abcdefghijk\n\n## Start\n\n[0:01](https://youtu.be/abcdefghijk?t=1) Hello there still \\*here\\*\n\n## End\n\n[1:05](https://youtu.be/abcdefghijk?t=65) the end\n" });
  expect(asked).toEqual([["youtube", { language: "en" }], ["youtube", { language: "fi" }]]);
});

test("it says when a machine made the captions of YouTube", async () => {
  const found = await link("https://youtu.be/abcdefghijk", [{ printed: info({ subtitles: {} }), files: [{ name: "video.fi-orig.json3", text: captions }] }]);
  expect(found!.text).toContain("\nCaptions: fi, made by a machine from the sound. Names and numbers in them can be wrong\nhttps://www.youtube.com/");
  expect(found!.sound).toBeUndefined();
});

const NONE = "It has no captions. All that is said in it is in the part “What is said” at the end. Without that part it is not here: the user can make it with “Transcribe” in the box, and an agent can ask for it.";
test("without captions, the facts are there and the sound is offered", async () => {
  const tube = await link("https://youtu.be/abcdefghijk", [{ printed: info({ subtitles: {}, automatic_captions: {} }), files: [] }]);
  expect(tube).toEqual({ title: "Ponds", text: `# Ponds\n\nGarden · 1:01:40\n${NONE}\nhttps://www.youtube.com/watch?v=abcdefghijk\n`, sound: { want: "sound", length: 3700 } });
  const vimeo = await link("https://vimeo.com/123", [{ printed: about({ subtitles: {} }), files: [] }], all);
  expect(vimeo!.sound).toEqual({ want: "vimeosound", values: { video: "123" }, length: 700 });
  expect(vimeo!.text).toContain(`${NONE}\nhttps://vimeo.com/123\n\nAbout it:`);
  expect((await link("https://dai.ly/x7tgad0", [{ printed: about({ subtitles: { "../x": [], "-o": [] } }), files: [] }], all))!.sound).toEqual({ want: "sound", length: 700 });
  const yle = await link("https://areena.yle.fi/1-77139163", [{ printed: "", files: [] }, { printed: '[{"episode_title":"Historia","description":"On *it*"}]', files: [] }], ["yle", "yleabout"]);
  expect(yle).toEqual({ title: "Historia", text: `# Historia\n\nYle Areena\n${NONE.replace("captions", "subtitles")}\nhttps://areena.yle.fi/1-77139163\n\nAbout it: On \\*it\\*\n`, sound: { want: "ylesound" } });
  for (const printed of ["", "[]", "[3]", "{}"]) expect((await link("https://areena.yle.fi/1-77139163", [{ printed: "", files: [] }, { printed, files: [] }], ["yle", "yleabout"]))!.title).toBe("Yle Areena");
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
  expect(found).toEqual({ title: "Historia: Extra", text: "# Historia: Extra\n\nYle Areena\nhttps://areena.yle.fi/1-77139163\n\n8:47 Boris? - Hyvää päivää.\n\n1:09:00 \\# Me istumme\n", sound: { want: "ylesound" } });
  expect(titleIn("2026-10-26T00:01.srt")).toBe("Yle Areena");
});

test("anything can come back, and nothing of it breaks", () => {
  for (const text of ["", "null", "[]", '{"events":3}', '{"events":[null,{"segs":3},{"tStartMs":"x","segs":[null,{"utf8":4}]}]}']) expect(readCaptions(text)).toEqual([]);
  for (const text of ["", "null", "{}", '{"id":"../../x"}', '{"id":"abcdefghijk/<b>"}']) expect(readVideo(text)).toBeUndefined();
  expect(readVideo('{"id":"abcdefghijk","title":3,"chapters":[1,{"title":"a"}],"subtitles":[],"duration":-1}')).toMatchObject({ title: "", duration: 0, chapters: [{ title: "a", at: 0 }], written: [] });
});

const about = (more: object = {}) => JSON.stringify({ title: "Ponds", uploader: "Garden", upload_date: "20260102", duration: 700, language: "en", description: "On *ponds*\n## and more", subtitles: { fi: [], en: [] }, ...more });
const vtt = "WEBVTT\n\n00:00:00.000 --> 00:00:00.001\n\u00a0\n00:00:01.000 --> 00:00:03.000\nHello\nthere\n00:00:01.000 --> 00:00:03.000\nHello\nthere\n\n00:05:10.000 --> 00:05:12.000\n## Middle <b>x</b>\n\n00:11:00.000 --> 00:11:02.000\nBye";
const all = ["captions", "vimeo"];

test("TED: the facts first, and a heading for every five minutes when there are no chapters", async () => {
  const at = "https://www.ted.com/talks/some_one_ponds";
  expect(await link(at, [{ printed: about(), files: [{ name: "video.en.vtt", text: vtt }] }], all)).toEqual({
    title: "Ponds", text: `# Ponds\n\nGarden · 2026-01-02 · 11:40\nCaptions: en\n${at}\n\nAbout it: On \\*ponds\\* \\#\\# and more\n\n## From 0:00\n\n0:01 Hello there\n\n## From 5:00\n\n5:10 \\#\\# Middle x\n\n## From 10:00\n\n11:00 Bye\n`,
  });
  expect(asked).toEqual([["captions", { language: "en" }]]);
  const chapters = await link(at, [{ printed: about({ chapters: [{ title: "One", start_time: 0 }] }), files: [{ name: "video.en.vtt", text: vtt }] }], all);
  expect(chapters!.text.match(/^## .*/gm)).toEqual(["## One"]);
});

test("Vimeo: by the number of the video, and it says when a machine made the captions", async () => {
  const found = await link("https://vimeo.com/channels/pond/123?x=1", [{ printed: about({ subtitles: { "en-x-autogen": [] } }), files: [] }, { printed: about(), files: [{ name: "video.en-x-autogen.vtt", text: vtt }] }], all);
  expect(found!.text).toContain("Captions: en-x-autogen, made by a machine from the sound. Names and numbers in them can be wrong\nhttps://vimeo.com/123\n");
  expect(asked).toEqual([["vimeo", { language: "en", video: "123" }], ["vimeo", { language: "en-x-autogen", video: "123" }]]);
});

test("which addresses of the other sites are one video for everyone", () => {
  expect(["https://player.vimeo.com/video/123", "https://dai.ly/x7tgad0", "https://www.dailymotion.com/video/x7tgad0_a-name", "https://ted.com/talks/a_b?language=fi"].map(videoAt)).toEqual(["vimeo", "captions", "captions", "captions"]);
  for (const other of ["https://vimeo.com/123/abcdef", "https://player.vimeo.com/video/123?h=abcdef", "https://vimeo.com/watch", "https://vimeo.com/blog/post/123", "https://www.ted.com/talks", "https://www.ted.com/playlists/1", "https://www.dailymotion.com/garden", "https://dai.ly/", "https://api.vimeo.com/123"]) expect([other, videoAt(other)]).toEqual([other, undefined]);
});

test("the other sites say why there is no transcript, and nothing odd breaks", async () => {
  const at = "https://dai.ly/x7tgad0";
  for (const printed of ["", "null", "[]", '{"title":3}']) await expect(link(at, [{ printed, files: [] }], all)).rejects.toThrow("could not read this video");
  await expect(link(at, [{ printed: about(), files: [] }, { printed: about(), files: [] }], all)).rejects.toThrow("could not be fetched");
  expect(await link(at, [], ["vimeo", "youtube"])).toBeUndefined();
  // Only one line far out in time must not make a heading for every five minutes before it.
  const far = await link(at, [{ printed: about(), files: [{ name: "video.en.srt", text: "00:00:01,000 --> x\na\n\n00:06:01,000 --> x\nb\n\n999999:00:01,000 --> x\nc" }] }], all);
  expect(far!.text.match(/^## /gm)).toHaveLength(3);
  const long = await link(at, [{ printed: about({ description: "a".repeat(5000) }), files: [{ name: "video.en.vtt", text: vtt }] }], all);
  expect(long!.text).toContain(`About it: ${"a".repeat(1000)}…\n`);
});
