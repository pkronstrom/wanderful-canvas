# Changes, a plugin for Wanderful

Shows `.diff` and `.patch` files, such as those from `git diff > my.patch`: file by file, with the lines that were taken out and put in.
Open one in full to choose some files, and only their changes go along with your question to an agent.

It asks for nothing: no web and no programs. It only shows, and never changes the file. Without it, a patch is shown as plain text.

`src/diff.ts` reads the patch and `src/main.ts` is the screen. `bun build.ts` makes `dist/`, and `bun test` checks both.
