# Diagram, a plugin for Wanderful

Draws `.mmd` and `.mermaid` files, which are written in Mermaid: flowcharts, sequences, classes, states, timelines, mind maps and more.
The file is plain text, so agents and other programs read and change it as it is.

Open one in full to change the source beside the drawing. The drawing follows after a short pause. A mistake is told with its line, and
the last good drawing stays until it is mended.

- Drag or scroll to move. Pinch, or scroll with Ctrl or Cmd, to zoom. With keys: arrows, `+`, `-`, and `0` for all of it.
- Click boxes and words in the drawing to ask an agent only about them. Some kinds, such as gantt charts, have nothing to click.
- Agents can put a diagram on the canvas themselves. `agents` in `plugin.json` tells them how, once you agreed to that in Settings.
- What an agent proposes is drawn first. It is in the file when you press Apply, and Undo takes it back until you change something else.

It asks for nothing: no web and no programs. Links, pictures and scripts in a file are left out, and so are icons and formulas. The
colours are those of Wanderful, also when the file names a theme. Colours of single boxes stay. It draws at most 50,000 characters and
2,000 arrows. Without the plugin, the file is shown as plain text.

`src/drawing.ts` draws with Mermaid 13 and says what may be in a drawing, `src/words.ts` is what an agent gets, `src/view.ts` is moving
and zooming, and `src/main.ts` is the screen. `bun install --frozen-lockfile`, then `bun build.ts` makes `dist/`, and `bun test` checks it.
Mermaid is under the MIT licence, and its notices are at the top of `dist/view.js`.
