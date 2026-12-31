# Export, a plugin for Wanderful

Takes a canvas to other programs. "Export…" in the menu of a canvas, or of the boxes that you choose, gives a file to download, named
after the canvas or the one box. **Automatic export**, on the page of this plugin in Settings, has a tick for the small map, Obsidian and
Excalidraw: Wanderful then writes one file for each canvas to the project folder, and
again soon after a change. Nothing is written there until you tick it, and each project can switch it off.

It goes one way: what you change in an exported file does not come back to the canvas. Your version is kept beside it as "… (changed elsewhere)".

| Format | What you get |
|---|---|
| Markdown | One `.md` with all words |
| Markdown and files | A `.zip` with the notes, conversations, pictures and files |
| Web page | One `.html` with everything in it, pictures too |
| PDF | The same page, in the print window of the browser |
| Picture (PNG), Picture (SVG) | The whole canvas, with everything in the boxes to read |
| Small map (SVG) | The canvas as it is, with the first words of each box |
| Obsidian canvas, Excalidraw | A board to go on with there |

Of a page behind a link, a PDF and other files that are not plain text, there are only the first words. Drawings and comments are in none of them.
The lines between boxes are in every format, with their labels: in text, they stand under the box where they begin.

The colours of notes and frames are in all but the two Markdown formats. Excalidraw gives a frame no ground, so there only its edge may be coloured.

## Markdown, web page and PDF

They go through the canvas row by row from the top: first what is in no frame, then frame by frame. Each box says what it leads to.

- **Markdown and files** keeps each file where it is in the folder of the canvas, so links between notes go on working. What has no place there
  goes to `files/` and `conversations/`. A page with the name of the canvas leads to everything.
- **Web page** has a map on top. Click a box there to read it. The page runs nothing and loads nothing, so you can send it to anybody. Pictures from
  the web that a note shows are only their names.

## Picture (`.png`, `.svg`)

Closed boxes are open, boxes grow until all their words fit, and what is below them moves down. The colours are dark where your device is dark. A PNG
has twice the size, or less when the canvas is very large: then the SVG is sharper.

## Obsidian canvas (`.canvas`)

A board in the open format [JSON Canvas](https://jsoncanvas.org), made to open well in Obsidian. Tried with 1.14.5.

- **Notes, conversations and PDFs** are the files themselves. Change a note in Obsidian, and it changes on the canvas.
- **Pictures and videos** are embedded in a card. As cards of their own, Obsidian would change their size and save the board when you only look at it.
- **Links** are link cards, **frames** are groups, and **connections** are lines. Lines that were drawn between boxes keep their label.
- **Other files**, which Obsidian does not show, are cards with their name and first words. So is a note with `#` in the name of its file:
  Obsidian cannot open that from a canvas.

Paths start at the vault, which is the closest folder above with `.obsidian` in it, or else the folder of the canvas. Files that are kept apart in
`.wanderful` cannot be seen in Obsidian, so there they are cards with words: choose "Tidy in this folder" for a project in a vault.

## Excalidraw (`.excalidraw`)

A drawing that you can go on with in Excalidraw. Each box has all its words, up to 6000 signs, so boxes grow and what is below them moves down.
Frames are frames, connections are arrows that hold on to their boxes, and links can be opened. Excalidraw shows no Markdown, so words are plain.
Pictures are boxes with their name.

## Small map (`.svg`)

A small picture: each box with its title and first words, the frames, and the connections as arrows. Dashed ones show what a conversation was given.
Conversations have a green edge. It is a map and not a screenshot: pictures, drawings and comments are not in it. It brings its own background,
and is dark where your device is dark. `Canvas.md` shows it when it is exported automatically.

## One more format

A file in `src/` that makes text of a `Board`, a line in `FORMATS` in `src/export.ts`, and an entry in `plugin.json`. A format that needs a service
or a key is a plugin of its own.

The plugin asks for nothing: no web, no files and no programs. `bun build.ts` makes `dist/`, and `bun test` checks everything.

The web page is made with marked, which is under the MIT licence. Its notice is at the top of `dist/export.js`.
