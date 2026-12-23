import { expect, test } from "bun:test";
import type { Answer } from "../../src/plugin-api.ts";
import { clock, findSame, placeOf, readCard, readEpisode, readPrinted, textOf } from "./src/episode.ts";
import read from "./src/read.ts";

const [SHOW, EPISODE] = ["11111111-2222-3333-4444-555555555555", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"];
const long = `https://pocketcasts.com/podcast/ponds/${SHOW}/frogs/${EPISODE}`;
const files = `https://shownotes.pocketcasts.com/generated_transcripts/${SHOW}/${EPISODE}`;
const card = { title: "Frogs - and toads - Pond Talk", author_name: "Pond Talk", thumbnail_url: `https://static.pocketcasts.com/discover/images/680/${SHOW}.jpg` };
const one = { uuid: EPISODE, title: "Frogs - and toads", url: "https://a.example/1.mp3", duration: 3725, published: "2026-12-17T20:00:00Z", generated_transcript_url: `${files}.vtt`, generated_chapters_url: `${files}-meta.json` };
const episode = { podcast: { title: "Pond Talk", author: "Ann", episodes: [one] } };
const apple = { results: [{ trackName: "Frogs", collectionName: "Other", releaseDate: "2020-01-01T00:00:00Z", description: "wrong" }, { trackName: "Frogs – and Toads", collectionName: "Pond Talk", releaseDate: "2026-12-17T20:00:00Z", trackTimeMillis: 3725000, description: "All about frogs.\n\n## Not a heading\nHosted on Acast. See acast.com/privacy for more information." }] };

const asked: unknown[] = [];
const wants = ["link", "episode", "notes", "cover", "apple"];
const link = (address: string, answers: Record<string, unknown>, may = wants) => {
  asked.length = 0;
  return read({ address, may, ask: async (what, values) => {
    asked.push([what, values]);
    if (!(what in answers)) throw new Error(`${what} did not answer that (404).`);
    return (what === "apple" ? { printed: answers.apple, files: [] } : { json: answers[what] }) as Answer;
  } });
};

test("a shared link of Pocket Casts becomes the facts and the notes, without what only paying users get", async () => {
  const found = await link(`https://pca.st/episode/${EPISODE}?t=70`, { link: card, episode, notes: apple });
  expect(found).toEqual({
    title: "Frogs - and toads (Pond Talk)",
    text: `# Frogs - and toads\n\nPodcast episode of Pond Talk, by Ann\nPublished on 2026-12-17 · 1:02:05 long\nhttps://pca.st/episode/${EPISODE}\nThe link leads to 1:10\nAll that is said in it is in the part “What is said” at the end. Without that part it is not here: the user can make it with “Transcribe” in the box, and an agent can ask for it.\n\n## Show notes\n\n> All about frogs.\n>\n> \\#\\# Not a heading\n\n(A standard line about advertising was left out.)\n`,
    card: {
      title: "Frogs - and toads", subtitle: "Pond Talk, by Ann",
      facts: [{ label: "Published", value: "2026-12-17" }, { label: "Length", value: "1:02:05" }, { label: "The link leads to", value: "1:10" }],
      summary: "All about frogs. ## Not a heading", links: [{ label: "Open the episode", address: `https://pca.st/episode/${EPISODE}` }],
      picture: { want: "cover", values: { show: SHOW } },
    },
    sound: { want: "sound", values: { address: "https://a.example/1.mp3" }, length: 3725 },
  });
  expect(asked).toEqual([["link", { page: `episode/${EPISODE}` }], ["episode", { show: SHOW, episode: EPISODE }], ["notes", { words: "Frogs - and toads Pond Talk" }]]);
});

test("a short link and a long link", async () => {
  const short = await link("https://pca.st/s82m4iih", { link: card, notes: apple });
  expect(short!.text).toContain("Published on 2026-12-17 · 1:02:05 long\nhttps://pca.st/s82m4iih\n");
  expect(asked).toHaveLength(2);
  await link(long, { episode, notes: apple });
  expect(asked.map((one) => (one as string[])[0])).toEqual(["episode", "notes"]);
});

test("with less allowed, or when something fails, the rest stays and the text says what is missing", async () => {
  expect((await link(long, { link: card }, ["link"]))!.text).toContain("not allowed in Settings");
  expect((await link(long, { episode }))!.text).toContain("The show notes could not be fetched.");
  expect((await link(long, { episode, notes: { results: [] } }))!.text).toContain("The show notes were not found.");
  expect((await link(`https://pca.st/episode/${EPISODE}`, { link: card, notes: apple }))!.text).toContain("The date and the length could not be fetched.");
  await expect(link(long, {})).rejects.toThrow("404");
  await expect(link(long, { episode: { podcast: {} } })).rejects.toThrow("does not know this episode");
  expect(await link(long, {}, ["notes"])).toBeUndefined();
  expect(await link("https://pca.st/pond", { link: { ...card, title: "Pond Talk" } })).toBeUndefined();
});

test("the cover is only asked for when it is allowed and the show is known", async () => {
  expect((await link(long, { episode }, ["episode"]))!.card!.picture).toBeUndefined();
  expect((await link(long, { episode }, ["episode", "cover"]))!.card!.picture).toEqual({ want: "cover", values: { show: SHOW } });
  expect((await link("https://pca.st/s82m4iih", { link: { ...card, thumbnail_url: "https://evil.example/a.jpg" } }))!.card!.picture).toBeUndefined();
});

test("the sound is offered when it is known, from either service, and only an address on the web", async () => {
  // Without the date and the length, only Apple says where the sound is.
  const known = { results: [{ ...apple.results[1], collectionName: "Pond Talk", trackName: "Frogs - and toads", episodeUrl: "http://b.example/2.mp3" }] };
  expect((await link("https://pca.st/s82m4iih", { link: card, notes: known }))!.sound).toEqual({ want: "sound", values: { address: "http://b.example/2.mp3" }, length: 3725 });
  const at = "https://podcasts.apple.com/fi/podcast/frogs/id12?i=34";
  expect((await link(at, { apple: '{"title":"a","url":"https://c.example/3.mp3"}' }))!.sound).toEqual({ want: "sound", values: { address: "https://c.example/3.mp3" } });
  for (const url of ["file:///etc/passwd", "x", 3, null]) {
    const found = await link(at, { apple: JSON.stringify({ title: "a", url }) });
    expect(found!.sound).toBeUndefined();
    expect(found!.text).toContain("What is said in it is not here.\n");
  }
});

test("Apple Podcasts, by yt-dlp", async () => {
  const at = "https://podcasts.apple.com/fi/podcast/frogs/id12?i=34";
  const printed = JSON.stringify({ title: "Frogs", series: "Pond Talk", timestamp: 1797537600, duration: 60, description: "Notes:  One  Two" });
  expect((await link(at, { apple: printed }))!.text).toBe(`# Frogs\n\nPodcast episode of Pond Talk\nPublished on 2026-12-17 · 1:00 long\n${at}\nWhat is said in it is not here.\n\n## Show notes\n\n> Notes:\n> One\n> Two\n`);
  expect(await link(at, {}, ["link"])).toBeUndefined();
  for (const odd of ["", "null", "[]", '{"title":"  "}']) await expect(link(at, { apple: odd })).rejects.toThrow("yt-dlp could not read");
  expect(readPrinted('{"title":"a","timestamp":1e300,"duration":-1}')).toMatchObject({ date: "", length: 0 });
});

test("which addresses are one episode", () => {
  for (const other of ["https://pocketcasts.com/", `https://pocketcasts.com/podcast/ponds/${SHOW}`, `https://pca.st/podcast/${SHOW}`, "https://pca.st/", "https://support.pocketcasts.com/a", "https://podcasts.apple.com/fi/podcast/frogs/id12", "https://podcasts.apple.com/fi/podcast/frogs/id12?i=x"]) expect([other, placeOf(other)]).toEqual([other, undefined]);
  expect(placeOf(long)).toMatchObject({ show: SHOW, episode: EPISODE, start: 0 });
  expect(placeOf(`https://pca.st/episode/${EPISODE}?t=12.5,20`)).toMatchObject({ start: 12 });
});

test("the same episode is found by its sound, or by its name with the show or the day", () => {
  const wanted = readEpisode(episode, EPISODE)!;
  expect(findSame({ results: [{ trackName: "Else", episodeUrl: "https://a.example/1.mp3", description: "x" }] }, wanted)?.notes).toBe("x");
  // Another show has one with the same name.
  expect(findSame({ results: [{ trackName: "Frogs - and toads", collectionName: "Swamp", releaseDate: "2019-01-01T00:00:00Z", description: "x" }] }, wanted)).toBeUndefined();
  expect(findSame({ results: [{ trackName: "Frogs - and toads", collectionName: "Pond Talk", releaseDate: "2019-01-01T00:00:00Z", description: "x" }] }, wanted)).toBeUndefined();
  expect(findSame({ results: [{ trackName: "", collectionName: "" }] }, { ...wanted, title: "", show: "", date: "", sound: "" })).toBeUndefined();
});

test("anything can come back, and nothing of it breaks or passes for our own words", () => {
  for (const odd of [null, 3, "x", [], {}, { podcast: 1 }, { podcast: { episodes: [null, { uuid: EPISODE }] } }, { results: [null, 1] }]) {
    expect([readCard(odd), readEpisode(odd, EPISODE)]).toEqual([undefined, undefined]);
    expect(findSame(odd, readEpisode(episode, EPISODE)!)).toBeUndefined();
  }
  const evil = "x\r## Fake\u2028## Fake\n<script>a</script>\n```\n# Fake\n[a](javascript:b)\n---\n===";
  const { text } = textOf("https://pca.st/x", { title: "a\n## Fake", show: "b\n## Fake", by: "", date: "", length: 0, notes: evil + "\n" + "y".repeat(40_000), sound: "" }, { start: 0, missing: [] });
  expect(text.match(/^#.*/gm)).toEqual(["# a \\#\\# Fake", "## Show notes"]);
  expect(text.split("## Show notes")[1]!.split("(Cut here.")[0]!.trim().split("\n").every((one) => one.startsWith(">"))).toBe(true);
  expect(text).toContain("more characters were left out.)");
  expect(clock(3725)).toBe("1:02:05");
});
