# Writing plugins for Wanderful

A plugin is a folder. It adds one thing to Wanderful without a change to Wanderful's own code, and Wanderful works without it.
Someone who does not install it needs none of its tools.

This describes what works today (`"api": 1`). What is planned is at the end, and marked as planned.

## What works today

A plugin can show and change **one kind of file**, by the end of its name. `geo-map` does so for `.geojson`.

```text
┌ Wanderful's page ───────────────┐       ┌ sealed frame ─────────────┐
│ holds the file, saves it,       │ port  │ your main.js and main.css │
│ sends questions to agents       │◀─────▶│ no web, no files, no keys │
└───────────────┬─────────────────┘       └───────────────────────────┘
                │ "ask": a name from `wants`, and values for its gaps
┌ Wanderful's server ─────────────┐       ┌ web service ──────────────┐
│ allowed by the user? then it    │──────▶│ only the address in the   │
│ fills in the address and key    │       │ manifest                  │
└─────────────────────────────────┘       └───────────────────────────┘
```

## The folder

```text
plugins/my-plugin/
  plugin.json     what it is, what it opens, what it wants
  README.md       what it does and how to build it
  build.ts        makes dist/
  src/            your code
  dist/           what is installed: plugin.json, main.js, main.css
```

Wanderful copies `plugin.json`, `main.js` and `main.css` from the folder you install, and nothing else. It never builds anything.
Put everything in one script: nothing can be loaded later. Each file can be 3 MB. `geo-map/build.ts` is a good start.

## plugin.json

```json
{
  "api": 1,
  "id": "counter",
  "name": "Counter",
  "version": "0.1.0",
  "description": "Counts something, and keeps the number in a file.",
  "opens": [".count"],
  "create": { "label": "New counter", "name": "Counter.count", "text": "0" },
  "wants": {
    "facts": {
      "why": "Show a fact about the number",
      "learns": "the number",
      "address": "https://example.com/facts?n={number}",
      "every": 1000
    }
  }
}
```

| Field | What it is |
|---|---|
| `id` | Small letters, digits and `-`, starts with a letter. Never change it |
| `opens` | Ends of file names. Not those that Wanderful shows itself, such as `.md`, `.html`, `.csv`, `.pdf` and pictures |
| `create` | Optional. An entry in the menu for a new file, whose name has to end as `opens` says |
| `wants` | Optional, at most 10. Everything the plugin asks for from the web. The user allows each by itself |
| `wants.….why`, `learns` | Shown to the user: what it is for, and what the service gets to know. Say it plainly |
| `wants.….address` | Starts with `https://` and a fixed name. `{gaps}` are filled by the plugin, `{key}` only by Wanderful. Without an address the user gives one |
| `wants.….every` | Least time between two requests, in milliseconds. Follow the service's rules |

## The script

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
| `init` | `text` and `rev` of the file, `title`, `large` (open in full, and can be changed), `view` (what `state` kept), `may` (allowed wants, with the name of each service), `look` (colours, font, dark), `proposal` |
| `data` | The file has other content now: `text`, `rev` |
| `answer` | To an `ask` with the same `id`: `answer` with `json`, or `mime` and `data` for a picture; or `error`, words to show |
| `proposal` | What an agent proposed: `id`, `text` |

**What the plugin says**

| Message | Does |
|---|---|
| `save` `{ text, rev }` | Saves the file. `rev` is the one the change was made on. Only when `large`. In view mode it is not saved, and `data` comes back with what there is |
| `state` `{ text }` | Keeps how things are shown, such as the zoom, in this browser. Not for work. Only when `large` |
| `selection` `{ label, text }` | Words that go along with the user's next question. Empty takes them away |
| `ask` `{ id, what, values }` | Asks for one of `wants` |
| `done` `{ proposal }` | The user took or refused the proposal with this `id` |

An agent proposes with a code block in its answer that is marked with the plugin's id. Tell it the form in `selection`.
Show the proposal, and change the file only when the user says so.

## Rules

- **The file is the truth.** Keep all work in it, in an ordinary format that can be read without the plugin.
- **It works with nothing allowed.** Each want makes it better, and none is needed to open a file.
- **Everything from outside is data.** Files, answers and proposals can hold anything: show them as text, never as HTML.
- **No local tools.** A plugin cannot run programs today.
- Works by keyboard and finger, in both light and dark, and uses the colours in `look`.
- Words in the app are plain and short.

## Building and trying it

```bash
cd plugins/geo-map && bun install && bun build.ts && bun test
```

Install the `dist` folder in Settings, Plugins. A plugin starts switched off, and so does each thing it wants.

## Planned, not built

`docs/plans/2026-12-23-plugin-packages-design.md` replaces `opens` with a list, `attaches`, that names the seams a plugin uses:

| Seam | For |
|---|---|
| `file.view` | Showing a kind of file: what `opens` does today |
| `link.read` | The text behind a link, such as the transcript of a video |
| `look`, `sound.read`, `picture.make`, `web.search` | Only ideas so far |

With it come programs in `wants`, and a manager that installs from this folder. Do not write plugins for these before they exist.
