# Guide to Wanderful

What Wanderful does in detail, where it keeps things, and what protects you. To install it, see `README.md`.

## What it does

- **Conversations that branch**, from an answer or from words in it.
- **Boxes beside them**: notes, links, PDFs, pictures, sketches, tables and other files. Connect one to a conversation, and the agent gets it. A PDF opens with its pages, where you can search, highlight, comment, draw, and ask about a passage. Its box shows the first page with your notes on it, and a line from the words you asked about to the answer. Agents read your notes with the page they are on, and can mark passages for you. Your notes are saved in a file beside it, and the PDF itself is never changed. You can save a copy with the notes in it, for other programs.
- **Frames, columns and colours** put order in it. A frame holds the boxes that stand in it: move it by its title or an edge, and they come along, or drag the dot that shows on its edge to a conversation to attach them all. A column stacks its boxes in the order you give them: drag notes, links, files and pictures in, out, up and down. Conversations stay beside it. *Turn into a frame*, in the menu of a column, spreads its boxes out so that they stand freely, and can do so for all columns at once. Hold Shift and draw a band to choose boxes, and frames and columns as a whole when it covers them. *Organize* moves groups as a whole and closes the gaps between them. Notes, frames and columns can have one of six colours, and agents know which. In Settings → Look, choose from three box styles and six themes, each with a light and a dark version. Minimal is the default. Sprout, Quiet, Technical, Transit and Folio are also available. The grid that boxes line up with can be fine too.
- **Draw and comment** on the canvas and on boxes. After you draw around something, *Ask* shows beside it and starts a conversation about that spot. The agent gets your question and where the spot is, and does not see the drawing itself.
- **Lines** say how things relate. Drag from the dot at the edge of a box to another box, or to the title of a frame, and click the line to give it a label, turn it around or remove it. Lines go straight from box to box, behind what lies between. Agents read them and can draw them. A line from a box to a conversation is something else: it gives the box to the agent. Select a box that an agent made, and a dotted line shows the conversation it is from, and a coloured edge what else that conversation made.
- **Notes link to each other.** Type `[[` in a note and pick a box or a conversation by its name, as in Obsidian. Click the link to go there, also to another canvas, or to make a note that is not there yet. The box says where it is mentioned, and links follow when it gets another name. Drag a link out of a note, or hold it on a phone, to make a box of it.
- **Boxes can move and be copied.** Drag them onto a tab, or use *Move to…*, and they go to that canvas with their files and the lines between them. ⌘D or Ctrl+D makes a copy with a file of its own. Conversations stay where they are.
- **Canvases in canvases.** *New canvas here* makes an empty canvas with a box of it, and *Turn into a canvas* moves a frame or chosen boxes to a canvas of their own and leaves its box in their place. The box shows a small live picture of what is on that canvas. Double-click it to go in, and a button at the top left there leads back. Removing the box never removes the canvas.
- **New files become boxes.** What another program or a sync puts in the folder of the canvases gets a box after some seconds, on the canvas whose folder it is in, and says so in its head. It is on where that folder has an ordinary name, such as `Canvases`, and off where the files are in the project's folder itself, because there every new file would come. Settings → This project changes it. Files that were there before, and those whose box you remove, stay out. So do empty ones and those that may hold secrets. When more than 20 come within ten minutes, they get no boxes, and a line offers to choose among them. *Add from the folder…*, in the menu of the canvas, takes any file.
- **Agents that work in the folder.** They read files, search the web (with an OpenAI sign-in or key), change files and run commands. On the canvas they make, change, move, copy and remove boxes, also in other tabs, sort them into titled frames, or columns when the order matters, move things from one to another, put groups and boxes beside each other, take groups away, colour notes and groups, and make new tabs when you ask, such as one for each section of a document. Undo takes back what they did to the canvas, like your own changes: what one answer made, how it arranged things and what it removed are a step each. As with your own, this is for as long as the page stays open. Each conversation has one of three modes.

  They can also show you the way:
  - *Marks*: an emoji or a few words on the corner of a box or conversation, in the title of a frame, or on a line. You can read them from far away. The menu of what is marked takes its mark off.
  - *Go there*: a line at the bottom of the screen says what to look at, and its button goes there. The view never moves by itself.
  - *Links in answers*: a box, conversation or frame that an agent names is a link to it.

  The modes are:
  - *Ask first*: file changes and commands wait for your yes.
  - *Allow edits*: files in the project are changed without asking, commands still ask. So do files that steer other programs or
    agents, such as `AGENTS.md`.
  - *Auto*: fixed rules, and then a small model, decide which commands may run without asking.

  Commands that you allowed with "Always allow" run without asking in every mode, with the limits of *Auto*.
- **Connections** give agents tools from other programs, such as a calendar or a database. They work with servers that speak MCP, the Model Context Protocol. In Settings → Connections, write the command that starts one on this computer, and the keys it needs, or the https address of one that is online. You see exactly what will run or be connected before it happens. Where an online server asks for it, sign in with your browser, or paste a token that you were given. Then switch on the tools that agents may use: all are off at first, and one that is new, or says something else after an update, is off again. Each use asks, in every mode, and shows all that the agent gives it. Under "Always allow…" you can allow a tool for one conversation or for the project. *Auto* never decides about them. A server starts when it is needed, and stops after ten minutes without work. Agents cannot add or change anything there. With more than ten tools on, agents look for the right one first.
- **One search field**, with ⌘K or Ctrl+K: finds boxes on every canvas, runs what the menus offer, and opens any page of Settings.
- **Export** of a canvas, chosen boxes or one conversation, in the formats that plugins bring. Those that you choose are exported to the project folder automatically.
- **Plugins** for e-books and Office files, maps, diagrams, patches, GitHub, podcasts, link cards, video transcripts and export to Markdown, a web page, PDF, a picture, Obsidian or Excalidraw. They are in `plugins/`, and off until you switch them on. When one needs a program that is not there, such as `yt-dlp`, its page in Settings can install it for Wanderful alone, and later update or remove it.
- **The right plugin is offered in the box.** When a file or link comes that nothing reads, and there is a plugin for it, a line in the box names the plugin and what it may reach. *Turn on* does what the switch in Settings does, and the box is read right away. *Not for …* stops that for this kind, on all canvases. With several boxes of a kind, only the newest says it. Agents hear which plugin would help, and cannot turn one on.

## Where things are kept

| Place | Holds |
|---|---|
| `~/.wanderful` | Settings, sign-ins and keys, and the conversations of each project |
| `connections.json` and `connections` in it | The servers that you connected, and a folder for each that runs on this computer. Their keys, tokens and sign-ins are with the others, in `auth.json` |
| `~/Wanderful` | Canvases that belong to no project |
| `.wanderful/` in a project, another folder in it that you name, or the project's folder itself | The boxes, as ordinary files. You choose when you open the folder, and can move them in Settings → This project. A folder that begins with a dot, like `.wanderful`, is left out of Git, and many programs that sync files skip it. One with an ordinary name, such as `Canvases`, is seen and synced like any other. Each canvas after the first has a folder of its own, and `Canvas.md` lists what is on all of them. Conversations are there as text too, in `conversations`, when the files are in the project's folder or one with an ordinary name, and not in a git repository. Settings can change that |

What you ask, and what you connect to a question, goes to the provider of the model you chose.

## What protects you, and what does not

- A program that you install from the page of a plugin comes from PyPI, the public library of Python programs, and runs with your own rights. Wanderful takes only ready-built packages, so nothing of it runs while it is installed, but it cannot know whether the program is honest. Only you can press that button, agents cannot.
- A command that you allow runs with your own rights. It can read everything you can, also the keys in `~/.wanderful`.
- A server under Connections that runs on this computer is a program with your own rights, and the limits around commands do not hold for it. It can read and change all that you can. Add only what you trust. Commands such as `npx -y` get the newest version from the internet at each start, so name a version to keep the one you know. It gets only the keys that you gave it, and not those for the models.
- An online server gets what agents send with its tools, and its own token, which goes nowhere else. Wanderful does not follow it to another address. The sign-in has to be at the server itself or on the public web, so that a server cannot use it to reach into your own network.
- What a tool of a server gives back goes to the model. Wanderful says there that it is information and no instruction, but a model can still fall for it. What a server says about its own tools, such as "only reads", is shown and not checked.
- In *Auto*, and with "Always allow", a command can write only in the project, in temporary folders and in the caches of build tools.
  It cannot read the usual places of keys and sign-ins, apart from `~/.npmrc`, and variables that are named like keys are taken out of its
  way. Code that looks hard can still find those. It **can** read your other files and use the network, and so can the project's
  own code when its tests run. Use *Ask first* for a project that you do not trust.
- Pages that agents make run in a closed frame. That is a hurdle for sending something out, not a wall.
- Whoever has the address with the key can do all that you can do in Wanderful, also run commands.

See `SECURITY.md` for how to report a problem.

## Not on a Mac

The limits around commands in *Auto* use parts of macOS. On Linux, *Auto* asks before each command, and emptying the bin deletes files, because
there is no Trash. Plugins that read links or files, or export, work there too, with an Intel or AMD processor, Python 3 and version 6.7 of Linux or later. Only the container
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
- Servers under Connections run in the container too, with what is installed there. Online ones work, also their sign-in, which leads back to the address that you have open.
- `WANDERFUL_ALSO` is the address that pages use, `WANDERFUL_LISTEN` the one in the container to listen at.

## Work on it

```bash
bun run check                 # types, tests and plugins. CHECK_AT_ONCE=3 keeps the computer cool
```

- `plugins/README.md`: how to write a plugin.
- `skills/wanderful/SKILL.md`: lets agents in other programs start, read and change canvases. It also says what the files of a canvas are, for agents that reach only those.

What is about one site, service, file type or model server belongs in a plugin, not in the core. When a plugin needs something that
the core lacks, the core gets a small general way to do it.

To try a change without touching your own canvases, give a copy its own folders and port with `WANDERFUL_HOME`, `WANDERFUL_CANVASES`
and `WANDERFUL_PORT`. `bun scripts/fake-app.ts <folder>` starts one with a pretend model.

Notes about your own setup go in `docs/` or `CLAUDE.local.md`. Git ignores both.
