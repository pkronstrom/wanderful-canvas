# Map, a plugin for Wanderful

Draws a canvas as one small `.svg` picture: each box with its title and first words, the frames, and the connections as arrows. Dashed ones show
what a conversation was given. Conversations have a green edge. It is drawn from what is on the canvas, so it is a map and not a screenshot:
pictures, drawings and comments are not in it.

"Export…" gives it for a canvas or for the boxes that you choose. It also stays up to date by itself in the folder of the project, and `Canvas.md`
shows it. Settings, This project has the switch.

It opens in browsers, in Obsidian and in most programs that show pictures. It brings its own background, and is dark where your device is dark.

It asks for nothing: no web, no files and no programs. `src/text.ts` cuts the words to fit and `src/map.ts` draws. `bun build.ts` makes `dist/`,
and `bun test` checks both.
