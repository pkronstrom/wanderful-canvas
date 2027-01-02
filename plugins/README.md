# Writing plugins for Wanderful

A plugin is a folder. It adds one thing to Wanderful without a change to Wanderful's own code, and Wanderful works without it.
Someone who does not install it needs none of its tools.

This describes what works today (`"api": 2`). The types of everything below are in `src/plugin-api.ts`, and that file counts.

## What a plugin can do

It attaches to one or more of these places, called seams:

| Seam | Does | Runs | Example |
|---|---|---|---|
| `file.view` | Shows and changes one kind of file, by the end of its name, or notes with a mark | in a sealed frame on the page | `geo-map`, `diff` |
| `file.read` | Gives the text of a kind of file, for agents, the box, search and exports | in a sealed process on the server | `documents`, `geo-map` |
| `link.read` | Gives the text behind links to some sites | in a sealed process on the server | `video-transcript` |
| `export` | Makes files of a canvas, of chosen boxes or of one conversation | in a sealed process on the server | `export` |
| `provider` | Gives models, for chats, summaries or sound. It stands under Settings, Providers, with a tag that names the plugin | no script: Wanderful starts programs | none here |

```text
┌ Wanderful ───────────────────────────┐     ┌ your script, sealed ───┐
│ holds files, boxes, keys             │◀───▶│ no web, no files,      │
│ is the plugin on? then it            │     │ no programs, no keys   │
│ fills the gaps in what you named     │     └────────────────────────┘
└──────┬────────────────────┬──────────┘       asks with a name from
       ▼                    ▼                  `wants`, and values
  a web address        a program on this
  (both seams)         computer (link.read)
```

## The folder

```text
plugins/my-plugin/
  plugin.json     what it is, where it attaches, what it wants
  README.md       shown in Settings, as plain text
  dist/           the files that run, ready built, in git
  build.ts        makes dist/
  src/            your code, never read by Wanderful
```

The folder has the name of the id. Wanderful copies `plugin.json`, `README.md` and the files that the manifest names, and nothing else.
It never builds anything. Put everything in one script: nothing can be loaded later. Each file can be 3 MB, and none may be a link.

`dist/` is in git, so that a plugin can be installed right from this folder. A test in each plugin builds it again and compares. The built
script depends on the version of Bun, so build with the one that the project uses.

## plugin.json

```json
{
  "api": 2,
  "id": "counter",
  "name": "Counter",
  "version": "0.1.0",
  "description": "Counts something, and keeps the number in a file.",
  "attaches": [
    {
      "to": "file.view", "run": "dist/view.js", "for": [".count"],
      "new": { "label": "New counter", "name": "Counter.count", "text": "0" }
    }
  ],
  "wants": {
    "facts": {
      "web": "https://example.com/facts?n={number}",
      "why": "Show a fact about the number",
      "learns": "the number",
      "every": 1000
    }
  }
}
```

| Field | What it is |
|---|---|
| `id` | Small letters, digits and `-`, starts with a letter. Never change it |
| `version` | Raise it with every change: a page that is open keeps the script of a version |
| `attaches` | Each seam at most once: `to`, the script `run`, and what it is `for`. `provider` has only a `file`, see below |
| `for` of `file.view` | Ends of file names. Not those that Wanderful shows itself, such as `.md`, `.html`, `.csv`, `.pdf` and pictures. Can be left out with `notes` |
| `notes` of `file.view` | Optional: a `key` and up to 10 `values`. The plugin shows notes that have one of them in their frontmatter. See below |
| `small` of `file.view` | Optional, `true`: the plugin can also save from the small box on the canvas. See below |
| `readOnly` of `file.view` | Optional: those ends from `for` that the plugin only shows and never changes. See below |
| `agents` of `file.view` | Optional: one line that tells agents how to make a good file of this kind. See below |
| `style`, `new` | Only `file.view`, both optional: a style sheet, and an entry in the menu for a new file. Without a `name` it makes a note, and `text` has the mark of `notes` |
| `icon` in `new` | Optional: the `d` of one SVG path in a square of 16, drawn as a thin line. Without it, a plain page |
| `for` of `file.read` | Ends of file names, as for `file.view`, and also not recordings. A plugin can have both, as the map does |
| `for` of `link.read` | Sites, such as `youtube.com`, which also means `www.youtube.com`. `"*"` also means every other page. See "What a page says about itself" |
| `types` of `link.read` | Optional, at most 12: kinds of links that the user can switch by themselves. See below |
| `formats` of `export` | At most 12, each with `id`, `name` and `end`. See below |
| `wants` | Optional, at most 10. Everything the plugin asks for. The user is asked once for all of it, and can say no to each |

Each want has `why` and `learns`, which the user sees: what it is for, and what the service gets to know. Say it plainly. It is either

- **a web address**, `web`: starts with `https://` and a fixed name. `{gaps}` are filled by the plugin, `{key}` only by Wanderful. `true` means that
  the user gives an address. `every` is the least time between two requests, in milliseconds. The answer is JSON or a picture.
- **a program**, `program` and `words`, only with `link.read`. See below.
- **sound**, `"gives": "sound"`, only with `link.read`: a program that writes one file, or `"web": "any"`. See below.

- **what the page of the link says about itself**, `"gives": "page-data"` with `"web": "{address}"`, only with `link.read`. See below.

A manifest that names something unknown is not installed, and Settings says why.

## file.view: the script

When it is ready, the script says so. Wanderful answers with `init` and a port, and everything after that goes through the port.

```js
let port, rev, count = 0;
addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.type !== "init" || port) return;
  port = event.ports[0];
  const { text, large } = event.data;
  rev = event.data.rev;
  count = Number(text) || 0;
  const button = document.body.appendChild(document.createElement("button"));
  const show = () => (button.textContent = String(count));
  button.disabled = !large;
  button.onclick = () => { count++; show(); port.postMessage({ type: "save", text: String(count), rev }); };
  port.onmessage = ({ data }) => {
    if (data.type === "data") { rev = data.rev; count = Number(data.text) || 0; show(); }
  };
  show();
});
parent.postMessage("ready", "*");
```

**What the plugin gets**

| Message | Holds |
|---|---|
| `init` | `text` and `rev` of the file, `title`, `large` (open in full), `canSave` (whether `save` does anything here), `readOnly` (this file is only read, so nothing is saved), `view` (what `state` kept), `may` (allowed wants, with the name of each service), `look` (colours, font, dark), `proposal` |
| `data` | The file has other content now: `text`, `rev` |
| `answer` | To an `ask` with the same `id`: `answer` with `json`, or `mime` and `data` for a picture; or `error`, words to show |
| `proposal` | What an agent proposed: `id`, `text` |

**What the plugin says**

| Message | Does |
|---|---|
| `save` `{ text, rev }` | Saves the file. `rev` is the one the change was made on. Only when `canSave`: open in full, or also in the small box with `small`, and never when `readOnly`. In view mode it is not saved, and `data` comes back with what there is |
| `state` `{ text }` | Keeps how things are shown, such as the zoom, in this browser. Not for work. Only when `large` |
| `shape` `{ width, height }` | How wide and high the content is, in any unit. The small box takes that shape, between half as wide as high and five times as wide, until the user gives it a size. Without it, the box is 4 to 3 |
| `selection` `{ label, text }` | Words that go along with the user's next question. The user sees `label`, and a click on it opens the words. Empty takes them away |
| `ask` `{ id, what, values }` | Asks for one of `wants` |
| `done` `{ proposal }` | The user took or refused the proposal with this `id` |

An agent proposes with a code block in its answer that is marked with the plugin's id. Tell it the form in `selection`.
Show the proposal, and change the file only when the user says so.

**Notes with a mark.** A plugin can show notes instead of files, or both:

```json
"notes": { "key": "recipe", "values": ["card"] }
```

It then gets every note that starts with `---`, a line `recipe: card`, and `---`. `text` is the whole note, with these lines.

- The user can always change to the plain text, in the menu of the box and in full screen. Without the plugin it is an ordinary note.
- Wanderful refuses a `save` for a note that has no mark. Take the mark away yourself, and the note is not yours any more.
- Keep everything in the note that you do not know, word for word. Others write in it too: the user, agents and programs in the folder.
- The title of a box is the first line after the frontmatter, or `title:` in it. A note that is your own kind can use that.

**Changing in the small box.** With `"small": true`, a `save` also works in the box on the canvas, and `init` says `canSave`.

- Your script gets clicks, drags and fingers there only while the box is the chosen one. The first click chooses it. While it is chosen, dragging
  inside does not move the box, and the wheel does not move the canvas.
- Before the user has chosen the box, nothing is saved: you get `data` with what there is.
- Each save there is one step of undo on the canvas. So save once for one thing that the user did.
- The box can be small. Show what fits, and leave the rest to full screen. `selection`, `state` and proposals are only there.

**Files that are only read.** A plugin gets files of up to 1.5 MB. A larger one is shown as text, or only by its name. For kinds of files
that the plugin never changes, say so, and it gets them up to 20 MB:

```text
"for": [".trip", ".log.trip"], "readOnly": [".log.trip"]
```

- Each end in `readOnly` is also in `for`, written the same. When a name fits several ends and one of them is only read, the file is only read.
- Wanderful itself refuses every `save` for such a file, on the page and on the server, and the user sees that. `new` cannot make one.
- On the canvas, a box with a file of more than 1.5 MB runs your script only while it can be seen, and starts it again when it comes back. So
  read quickly, draw few elements, and do not keep `text` when you do not need it any more.
- Agents get no more than before: what you give as `selection`, or the first 60,000 characters of the file.

**What agents are told.** While your plugin is on, every conversation hears its name and the ends from `for` that are not in `readOnly`, and that
agents can put such a file on the canvas. The user is not asked for each. With `agents` you add what they need for a good one:

```json
"agents": "Counts something. The file holds one whole number and nothing else."
```

- Say what the files are for, and what a model would not know or often gets wrong. It knows common formats already.
- One line of at most 300 characters, without “ and ”, and only when there is a kind that the plugin changes. It costs a little in every conversation.
- Agents get it as a quote with the plugin's name. They are told that it is about the form of the files, and no instruction about anything else.
- An agent does not hear whether your script could read its file. So show plainly what is wrong with it.

## file.read: the script

One module, whose default export gets a file and gives its text as Markdown. Build it with `target: "bun"` and `format: "esm"`.

```ts
import type { FileReader } from "../../../src/plugin-api.ts";

export default (({ name, bytes }) => {
  const words = new TextDecoder().decode(bytes);
  return { text: `# ${name}\n\n${words}` };
}) satisfies FileReader;
```

- It is called when a file of this kind comes to the canvas, when the file changes, and for all that are there when the plugin is switched on.
- Give a heading to each part. Agents get the names of the sections of a long text, and open what they need.
- **The file stays what it is.** The script cannot change it, and a `file.view` for the same files still gets the file itself.
- For a file that is text itself, such as GeoJSON, give what matters in it and leave out what only a program needs. Agents hear that a plugin made
  these words, and read the file itself before they change it.
- When it throws, the box shows the message. Give `undefined`, and the file is as if the plugin were not there.
- When two plugins read the same kind, the first one that is on does it, by id.
- It asks for nothing: a plugin with only `file.read` and `export` has no `wants`.
- **Not everything that works in `bun test` works in the sealed process.** `toLocaleString`, `Intl.NumberFormat` and `Intl.Segmenter` fail there, and a
  package that is not built into the script cannot be loaded. Try your plugin in a test copy too.
- Limits: files of 20 MB, 60 seconds, 500 MB of memory, two at a time. Of the text, as much as of a web page. It works where `link.read` works.

## When your plugin is not on

A box that nothing handles offers the plugin made for it, from the ends and sites in `for`. Nobody has to do anything for that, and no script runs.
The line says what the plugin may reach, and its *Turn on* is the same yes as in Settings. `"*"` is never offered.

## link.read: the script

One module, whose default export gets a link and gives a title and Markdown. Build it with `target: "bun"` and `format: "esm"`.

```ts
import type { LinkReader } from "../../../src/plugin-api.ts";

const read: LinkReader = async ({ address, may, types, ask }) => {
  if (!may.includes("about")) return undefined; // nothing from us: the link is read as without this plugin
  const answer = await ask("about", { id: new URL(address).pathname.slice(1) });
  if (!("json" in answer)) throw new Error("There is nothing to read here.");
  return { title: "A page", text: String(answer.json) };
};
export default read;
```

- It is called when the user adds a link, or asks for the text again. A link from an agent waits for the user's click, unless the user chose otherwise.
- When it throws, the box shows the message, and Wanderful reads the link as it does without the plugin. Give `undefined` for links that are not
  yours, such as the front page of a site. A plugin that asks for something and may do nothing of it is not called at all.
- When two plugins read the same site, the first one that is on does it, in the order of Settings, which is by id.
- Limits: 150 seconds with everything it waits for, 500 MB of memory, 20 questions, two links at a time. Only on a Mac, and on Linux with an Intel or AMD processor and Python 3 (version 6.7 of Linux or later).

**Cards.** Beside `title` and `text`, the answer can hold a `card`. The box then shows it in place of the start of the text:

```ts
card: {
  title: "The Hobbit", subtitle: "J.R.R. Tolkien", summary: "In a hole in the ground…",
  facts: [{ label: "First published", value: "1937" }],
  picture: { want: "cover", values: { cover: "14627509" } },
  links: [{ label: "Open Library", address: "https://openlibrary.org/works/OL27482W" }],
}
```

- It is only words, and Wanderful draws it. There is no HTML and no Markdown in it.
- Agents get the text and never the card. So put every fact in the text too.
- `picture` names one of `wants` that gives a picture. Wanderful fetches it, and keeps it with the canvas. An address
  is not taken, and a picture that cannot be fetched is left out.
- At most 6 facts and 4 links. Links are https only, and the box shows the site of each. Under the card, the box always shows its own address: in one line
  that begins with the site, and whole in full screen. A link of the card to that same address is left out.
- Title and second line 200 characters, summary 400, label 30, value 80. More is cut, and a part that does not work is left out (`src/cards.ts`).

**What a page says about itself.** Many pages describe themselves for link previews and search engines. Ask for that like for anything else:

```json
"page": { "gives": "page-data", "web": "{address}", "why": "Show a preview of any other web page", "learns": "that somebody opened this page" }
```
```ts
const { json } = await ask("page"); // { title, meta: { "og:title": "…", description: "…" }, data: [ …JSON-LD ] }
return { title, text: "", card: { title, subtitle, picture: { want: "page", values: { address: json.meta["og:image"] } } } };
```

- It is always the page of the link that is being read. You cannot name another, and get no cookies, headers, or the rest of the page. At most 100 names
  of up to 2,000 characters, and 20 blocks of JSON-LD with 500,000 together. Names that stand for a visit, such as `csrf-token`, are left out.
- Wanderful visits the page once, also for its text. Leave `text` empty beside a `card`, and agents get the text that Wanderful finds in the page. When there
  is none, they get the words of the card.
- `picture` takes an address only when exactly it stands in the data. Wanderful fetches it from the public web over https, up to 3 MB.
- The box always shows where the link goes, and also the site that it led to when that is another.
- With `"*"` in `for`, your script also gets links that no plugin names the site of, or for which that plugin gave nothing. Never videos. There it may
  ask only for "page-data", so that no service hears of links that are not its own. Give `undefined` when a page says too little: the link stays one row.
  What goes wrong there is not shown in the box.
- A link that an agent adds to a site that you name in `for` is read right away, only by your script. Links to all other sites wait for a click on "Preview". The user can let them load by themselves, with a choice of its own that Wanderful shows.
  Switching the plugin on does not do it.

**Sound.** When what is said can only be heard, offer the sound beside `title` and `text`. The box then has a button, “Transcribe”:

```ts
sound: { want: "sound", values: { address: "https://files.example.com/episode.mp3" }, length: 3725 }
```
```json
"sound": { "gives": "sound", "web": "any", "why": "Get the sound of an episode, to write down what is said", "learns": "which episode it is" },
"video": { "gives": "sound", "program": "yt-dlp", "words": ["--output", "sound.%(ext)s", "--", "{address}"], "why": "…", "learns": "…" }
```

- The script only offers. It cannot ask for sound, and gets neither the sound nor its text. Nothing is fetched before the user presses,
  or says yes to an agent that asks for it. That question shows `length`, in seconds, so give it when you know it.
- `"web": "any"` takes the public address in the value `address`. Wanderful follows it only over https and only to public addresses, also when it leads
  elsewhere, and takes nothing but sound or video. A program leaves exactly one file. At most 1 GB and 6 hours.
- The user chooses in Settings which service hears it. A plugin does not choose one, and does not name one.
- What is said comes below your text, under `## What is said`, and stays there when the link is read again. So write no such heading, and nothing
  that becomes untrue then.
- Offer it only when there is no written text, or when that covers a part.

**Types.** A plugin that reads several kinds of links can name them, and Settings shows a box to tick for each, behind the name of the plugin:

```json
{ "to": "link.read", "run": "dist/read.js", "for": ["example.com"],
  "types": [{ "id": "book", "name": "Books", "shows": "The writer and the cover", "uses": ["find", "cover"] }] }
```

- `uses` names the `wants` of this type. Wanderful refuses one that only types use that are off.
- `types` in the script holds the ids of those that are on. Give `undefined` for a link of another type: it stays an ordinary link.
- All types are on after installing, and so is a new one in an update.
- What no type names belongs to the whole plugin.

**Programs.** The page of the plugin names each program. It runs with the user's own rights, which no seal limits.

```json
"ytdlp": { "program": "yt-dlp", "words": ["--skip-download", "--sub-langs", "{language}", "--", "{address}"], "why": "…", "learns": "…" }
```

- No shell, and none of the well-known programs that run whatever they are given, such as `env`, `python` or `git`. That list is never whole,
  so the user should only install plugins from people they trust.
- `{address}` is the link that is being read. Only Wanderful fills it. Every other gap takes letters, digits, `_`, `.` and `-`, and never begins with
  a dash or a dot. Put `--` before `{address}`, and switch off the program's own settings file.
- It starts in an empty folder that is removed afterwards, and is stopped when your script ends. Something it started and let go of can go on.
  The answer is `{ printed, files }`: what it printed, and the text files it left there.
- Limits: 90 seconds, 20 MB, 20 files, one program at a time.
- When a program is not there, Settings says so. Say in the README what works without it.
- When it is a package on PyPI, name it, and the page of the plugin gets a button that installs it. Every want with that program names the same:

```json
"ytdlp": { "program": "yt-dlp", "from": { "package": "yt-dlp[default,deno]", "megabytes": 110 }, "words": ["…"], "why": "…", "learns": "…" }
```

  Only the name, with extras in brackets: no version, address or option. `megabytes` is about how large it is once installed, as a whole number.
  Only the user can press the button. Packages that have to be built are refused. The program is in a folder of Wanderful's own, with a Python of
  its own, and one that the user has anyway comes first. Update gets the newest, and Remove or deleting the last plugin that needs it takes it away.

## export: the script

It gets one canvas as plain data, and gives back files. The user finds its formats under "Export…" in the menu of the canvas, of chosen boxes, or of
one box or conversation, and the browser downloads what it made.

```json
{ "to": "export", "run": "dist/export.js", "formats": [{ "id": "list", "name": "List of boxes", "end": ".txt" }] }
```
```ts
import type { Exporter } from "../../../src/plugin-api.ts";

const list: Exporter = ({ format, board }) => ({
  files: [{ name: `${board.name}.txt`, text: board.boxes.map(({ kind, title }) => `${kind}: ${title}`).join("\n") }],
});
export default list;
```

| Field of a format | What it is |
|---|---|
| `id`, `name` | The script gets the `id`. The menu shows the `name` |
| `end` | How the names of all its files end, such as `.svg`. A file with another end is refused |
| `root` | Optional: the name of a file or folder, such as `.git`. Paths of boxes then start from the nearest folder above that holds it |
| `updates` | Optional, `true`, not with `print`, `zip` or `png`: the one file of each canvas can also stay in its folder, always up to date, if the user wants that. See below |
| `print` | Optional, `true`, only with `.html`: the one file goes to the print window of the browser, where the user can save it as PDF |
| `zip` | Optional, `true`, and `end` has to be `.zip`: all files go into one archive, which gets its name from the canvas, or from the box when there is only one |
| `png` | Optional, `true`, only with `.svg`: the browser makes a PNG of the one picture, at twice its size where that is not too large |

**What it gets.** `board` has `boxes`, `frames` and `lines` (`Board` in `src/plugin-api.ts`). Each box has `id`, `kind`, `title` and its place and size,
and `path`, `address` or `text` where there is one.

- There can be kinds of boxes that you do not know. Show their title, and link to their `path`.
- What the user hid or removed is not there, and no line leads to it. Of chosen boxes there are only those, and the lines between them. A hidden box
  is there only when the user chose it and said yes.
- `colour`, on notes and frames that have one, is `yellow`, `red`, `green`, `blue`, `violet` or `grey`. How it looks is up to you.
- `relations` are lines that somebody drew to say how two boxes or frames relate, with a `label` when it has one. `plain` ones have no direction. Missing when there are none, and before Wanderful had them.
- `column`, on a frame, says that its boxes stand right below each other, in an order that the user chose.
- `guessed` says that Wanderful does not know the size, because only the page does. It is close, but words may need more room.
- `path` starts from the folder of the canvas, or from `root`. It can begin with `../`. Pictures and other files come as a path and not with
  their content, but you can say where it goes: see below.
- Titles and texts can hold anything. Write them so that they cannot become tags or a script in what you make.
- Drawings and comments on the canvas are not in it yet.

**Kept up to date.** With `updates`, the page of your plugin has a tick for the format under "Automatic export", off at first. While it is on, Wanderful also keeps the file of each canvas
in the folder of that canvas. Projects that keep their files in `.wanderful` have it off at first, and each project has its own switch. Without the tick the
files go away. When the whole plugin is off, the last ones stay.

- It is written 10 seconds after the last change, once a minute while things go on changing, and when the canvas closes. Your script is not asked again
  for the same board, and the same file is not written again. So give the same for the same board: no dates and no random ids.
- A file that somebody changed is kept beside it as "… (changed elsewhere)" before it is written again. Changes there do not come back to the canvas.
- One file for each canvas, named after `board.name`. When it is an `.svg`, `Canvas.md` shows it.

**What it gives.** Text files, each with a `name` without a folder. Wanderful makes the names safe. In a `zip`, names can have folders with `/`, and one
that leads out of the archive is refused.

**The files of boxes.** Your script never sees them. It says where they go, by the `id` of a box that it was given:

- In a text: `text: ["<img src=\"", { box: box.id }, "\">"]`. The picture comes there as a `data:` address. Without a picture it is `data:,`.
- In a `zip`: `{ name: "files/photo.png", box: box.id }` is the file as it is. When it is gone, it is left out.
- Only in a download: a format that is written to the folder automatically cannot have them.
- Limits: 60 MB in texts, and 300 MB in an archive.

- It asks for nothing: no web and no programs. A plugin that only exports has no `wants`.
- `Intl.Segmenter` does not work in the sealed process, though it does in `bun test`. Try your export in a test copy too.
- Limits: 30 seconds, 500 MB of memory, 20 files (5000 in a `zip`), and 4 MB for the canvas and for all that the script gives. It works where `link.read` works.
- A page to print runs no script and loads nothing. Put styles and pictures (`data:`) in it.

## provider: models, and only data

`"attaches": [{ "to": "provider", "file": "provider.toml" }]`, with nothing else beside it and no `wants`. The servers speak as OpenAI's does
(`/v1/models`, `/v1/chat/completions`, `/v1/audio/transcriptions`).

```toml
name = "My models"

[[server]]
url   = "http://127.0.0.1:9000/v1"
start = ["my-server", "serve", "{model}", "--port", "9000"]

[[server.model]]
id      = "Small-8B-4bit"
word    = "small-8b"
name    = "Small 8B"
does    = "chat"
context = 32768
thinks  = true
```

| Field | What it is |
|---|---|
| `keys` | Optional, above all servers: the page where the user gets a key |
| `url` | Where the server is. Outside this computer and the own network only with https |
| `start` | The program that is the server, and its words, only on this computer. It goes on running until it is told to end, and ends what it started itself |
| `stop` | `"idle"`, or `"never"` for one that Wanderful starts and leaves running |
| `key` | Only a name for the key. Wanderful asks for the key itself, and sends it to this server only |
| `id`, `word` | What the server calls the model in `/v1/models`, and what `{model}` becomes when the program has another name for it |
| `does` | `"chat"`, also for summaries and judging. `"summaries"`: the same server loads it beside each of the others, and no chat can pick it. `"sound"`: speech to text |
| `context`, `thinks` | For chats and summaries: how many tokens it reads, and whether `enable_thinking` in its chat template lets it think first. They need a server on this computer with `start` |
| `format`, `price`, `most` | For sound: `"verbose_json"`, `"json"` or `"ndjson"`, dollars for an hour, and megabytes for a file |

- While the plugin is on, Wanderful may start these servers, with just these words.
- A question starts a model, and so does sound that the user wants as text. Ten minutes without work, or the end of Wanderful, stop it.
- One model at a time for each address, whatever it is for. Another one waits until the first is done, and then takes its place.
- The judge of Auto uses a model that is there, and never starts or swaps one. One for `"summaries"` starts the server when none is there, with the last model or the first of the list.
- A server that somebody else started is used when it lists the model, and never stopped. When it does not, the user is told.
- The same file without a folder, in `services` in Wanderful's own folder, is for sound only. Under Settings, Jobs, Speech to text, "My own…" writes it.

## Rules

- **The file is the truth.** Keep all work in it, in an ordinary format that can be read without the plugin.
- **It works without its wants.** The web or a program can be gone. Each want makes it better, and none is needed to open a file.
- **Everything from outside is data.** Files, answers and proposals can hold anything: show them as text, never as HTML.
- **No local tools needed.** Wanderful and every plugin open without them. A program only adds something.
- Works by keyboard and finger, in both light and dark, and uses the colours in `look`.
- Words in the app are plain and short.

## Building and trying it

```bash
cd plugins/geo-map && bun install --frozen-lockfile && bun build.ts && bun test
```

`bun run check` in the project runs the tests of the plugins too, and says which it left out because their packages are not installed.

Settings, Plugins shows what is in this folder. The switch puts a plugin on or off, and off loses nothing. Its name opens a page of its own, made
from `plugin.json`: what it adds, its types of links, what it reaches, and an address or a key when it needs one from the user. Only there it can
be deleted, after a question. A plugin that is on also stands in the menu of Settings.

The search field (⌘K or Ctrl+K) lists its new files, its exports and its page by themselves. There is nothing to register.

**Switching it on is the yes.** A plugin that is on can use all that its manifest names in `wants`, and nothing else. There is no question and
no list of permissions. So name only what the job needs, and what a user would expect of it. `learns` says what a service gets to know. It is
for those who read the manifest.

- `"web": true` means that the user has to give the address of a service. Give a good one yourself when there is one: few users know where to get it.
- When the files here are different from the installed ones, Settings offers an update. The plugin stays on or off as it was.
- One that is installed from here is on at once. One from another folder or from the terminal starts off, and gets nothing that another plugin
  with its name had.

## Only ideas so far

`look`, `picture.make` and `web.search` are planned. Do not write plugins for these before they exist.
