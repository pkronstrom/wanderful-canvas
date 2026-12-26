# Obsidian canvas, a plugin for Wanderful

Makes a `.canvas` file of each canvas, in the open format [JSON Canvas](https://jsoncanvas.org). It stays up to date by itself in the folder
of the project, and "Export…" gives one for a download too. Settings, This project has the switch.

- **Notes, conversations and PDFs** are the files themselves. Change a note in Obsidian, and it changes on the canvas.
- **Pictures and videos** are embedded in a card. As cards of their own, Obsidian would change their size and save the board when you only look at it.
- **Links** are link cards, **frames** are groups, and **connections** are lines.
- **Other files**, which Obsidian does not show, are cards with their name and first words. So is a note with `#` in the name of its file:
  Obsidian cannot open that from a canvas.

It goes one way: what you move or add on the board in Obsidian does not come to Wanderful. If you changed the board there, your version is kept
beside it as "… (changed elsewhere)" the next time Wanderful writes it.

Paths start at the vault, which is the closest folder above with `.obsidian` in it, or else the folder of the canvas. Files that are kept apart in
`.wanderful` cannot be seen in Obsidian, so there they are cards with words: choose "Tidy in this folder" for a project in a vault.

It asks for nothing: no web, no files and no programs. `src/canvas.ts` makes the file. `bun build.ts` makes `dist/`, and `bun test` checks both.
Tried with Obsidian 1.14.5.
