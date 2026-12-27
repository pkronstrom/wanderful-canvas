# Wanderful

A canvas on your own computer where conversations with AI agents branch, with your notes, links, pictures and files beside them.
You open it on a folder, ask, branch off from any answer or marked passage, and let several conversations work at once.

This is an early version that changes fast, made for one person on one computer.

## What it does

- **Conversations that branch**, from an answer or from words in it.
- **Boxes beside them**: notes, links, PDFs, pictures, sketches, tables and other files. Connect one to a conversation, and the agent gets it. A PDF opens with its pages, where you can search, highlight, comment, draw, and ask about a passage. Its box shows the first page with your notes on it, and a line from the words you asked about to the answer. Agents read your notes with the page they are on, and can mark passages for you. Your notes are saved in a file beside it, and the PDF itself is never changed. You can save a copy with the notes in it, for other programs.
- **Frames, columns and colours** put order in it. A frame holds the boxes that stand in it: move it by its title or an edge, and they come along, or drag the dot that shows on its edge to a conversation to attach them all. A column stacks its boxes in the order you give them: drag notes, links, files and pictures in, out, up and down. Conversations stay beside it. Notes, frames and columns can have one of six colours, and agents know which. In Settings → Look, choose from three box styles and six themes, each with a light and a dark version. Minimal is the default. Sprout, Quiet, Technical, Transit and Folio are also available. The grid that boxes line up with can be fine too.
- **Lines** say how things relate. Drag from the dot at the edge of a box to another box, or to the title of a frame, and click the line to give it a label, turn it around or remove it. Lines bend around boxes and spread out where they meet. Agents read them and can draw them. A line from a box to a conversation is something else: it gives the box to the agent.
- **Notes link to each other.** Type `[[` in a note and pick a box or a conversation by its name, as in Obsidian. Click the link to go there, also to another canvas, or to make a note that is not there yet. The box says where it is mentioned, and links follow when it gets another name. Drag a link out of a note, or hold it on a phone, to make a box of it.
- **Boxes can move and be copied.** Drag them onto a tab, or use *Move to…*, and they go to that canvas with their files and the lines between them. ⌘D or Ctrl+D makes a copy with a file of its own. Conversations stay where they are.
- **Canvases in canvases.** *New canvas here* makes an empty canvas with a box of it, and *Turn into a canvas* moves a frame or chosen boxes to a canvas of their own and leaves its box in their place. The box shows a small live picture of what is on that canvas. Double-click it to go in, and a button at the top left there leads back. Removing the box never removes the canvas.
- **Agents that work in the folder.** They read files, search the web (with an OpenAI sign-in or key), change files and run commands. On the canvas they make, change, move, copy and remove boxes, also in other tabs, and make new tabs when you ask, such as one for each section of a document. Each conversation has one of three modes:
  - *Ask first*: file changes and commands wait for your yes.
  - *Allow edits*: files in the project are changed without asking, commands still ask. So do files that steer other programs or
    agents, such as `AGENTS.md`.
  - *Auto*: fixed rules, and then a small model, decide which commands may run without asking.

  Commands that you allowed with "Always allow" run without asking in every mode, with the limits of *Auto*.
- **One search field**, with ⌘K or Ctrl+K: finds boxes on every canvas, runs what the menus offer, and opens any page of Settings.
- **Export** of a canvas, chosen boxes or one conversation, in the formats that plugins bring. Those that you choose are exported to the project folder automatically.
- **Plugins** for maps, diagrams, patches, GitHub, podcasts, link cards, video transcripts and export to Markdown, a web page, PDF, a picture, Obsidian or Excalidraw. They are in `plugins/`, and off until you switch them on.

## Start

You need [Bun](https://bun.sh). It is built and tested with 1.3.8, on macOS.

```bash
git clone https://github.com/pkronstrom/wanderful-canvas.git
cd wanderful-canvas
bun install
bun run start
```

This builds the page, starts Wanderful on `127.0.0.1:4747`, or on another port if that one is taken, and opens it in your browser. Then add a way to reach a model under
Settings, Providers:

- sign in with ChatGPT or OpenRouter, or as an experiment with a Grok or X subscription,
- paste an API key for OpenAI, Claude, OpenRouter, Groq, Google Gemini or xAI,
- paste the key of a monthly plan that is open to other apps: OpenCode Go, Kimi Code or MiniMax, or
- give the address of a model server on your computer or your own network.

`bun run build` makes one program, `dist/wanderful`. `dist/wanderful ~/some/folder` opens that folder, and `--help` shows the rest.

## Where things are kept

| Place | Holds |
|---|---|
| `~/.wanderful` | Settings, sign-ins and keys, and the conversations of each project |
| `~/Wanderful` | Canvases that belong to no project |
| `.wanderful/` in a project, or the project's folder itself | The boxes, as ordinary files. Each canvas after the first has a folder of its own, and `Canvas.md` lists what is on all of them. Conversations are there as text too, in `conversations`, when the files are in the open and not in a git repository. Settings can change that |

What you ask, and what you connect to a question, goes to the provider of the model you chose.

## What protects you, and what does not

- A command that you allow runs with your own rights. It can read everything you can, also the keys in `~/.wanderful`.
- In *Auto*, and with "Always allow", a command can write only in the project, in temporary folders and in the caches of build tools.
  It cannot read the usual places of keys and sign-ins, apart from `~/.npmrc`, and variables that are named like keys are taken out of its
  way. Code that looks hard can still find those. It **can** read your other files and use the network, and so can the project's
  own code when its tests run. Use *Ask first* for a project that you do not trust.
- Pages that agents make run in a closed frame. That is a hurdle for sending something out, not a wall.
- Whoever has the address with the key can do all that you can do in Wanderful, also run commands.

See `SECURITY.md` for how to report a problem.

## Not on a Mac

The limits around commands in *Auto* use parts of macOS. On Linux, *Auto* asks before each command, and emptying the bin deletes files, because
there is no Trash. Plugins that read links or export work there too, with an Intel or AMD processor, Python 3 and version 6.7 of Linux or later. Only the container
below has been tried. Windows is not supported.

## On a server

`docker/compose.yaml` is an example of a container, to be used behind a server that does HTTPS. Set the address in it, then:

```bash
docker compose -f docker/compose.yaml up -d --build
docker compose -f docker/compose.yaml exec -T -u bun wanderful bun src/main.ts password < file-with-the-password
docker compose -f docker/compose.yaml restart
```

- Pages sign in with that password. Setting another one and restarting signs every page out.
- It has a network of its own, which the server in front has to join. Nothing in the container can open a connection to private
  addresses, so not to your other services, and not to a model server at home.
- Commands that you allow can read all that is in the container, also the sign-ins and keys, and can use the internet. Give it only projects
  for which that is fine.
- `WANDERFUL_ALSO` is the address that pages use, `WANDERFUL_LISTEN` the one in the container to listen at.

## Work on it

```bash
bun run check                 # types, tests and plugins. CHECK_AT_ONCE=3 keeps the computer cool
```

- `plugins/README.md`: how to write a plugin.
- `skills/wanderful/SKILL.md`: lets agents in other programs start, read and change canvases.

What is about one site, service, file type or model server belongs in a plugin, not in the core. When a plugin needs something that
the core lacks, the core gets a small general way to do it.

To try a change without touching your own canvases, give a copy its own folders and port with `WANDERFUL_HOME`, `WANDERFUL_CANVASES`
and `WANDERFUL_PORT`. `bun scripts/fake-app.ts <folder>` starts one with a pretend model.

Notes about your own setup go in `docs/` or `CLAUDE.local.md`. Git ignores both.

## Licence

MIT, see `LICENSE`. Code from others that is built into a plugin keeps its own licence, named in that plugin.
