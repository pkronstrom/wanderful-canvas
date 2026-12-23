# For agents that work on plugins

Read `README.md` here first. It says what a plugin can do today.

## Stay in the plugin's folder
- A plugin lives in `plugins/<id>/`. Its code, tests, packages and build stay there.
- Do not change anything outside that folder to make a plugin work: not `src/`, not the root `package.json`, not another plugin.
- The core never names a plugin, a service or a file format of one. No `if (plugin.id === "…")`, and no import from `plugins/` in `src/`.
- A plugin imports only types, and only from `src/plugin-api.ts` (`import type`). It meets Wanderful through `plugin.json` and what that file describes.

## When a seam is missing
Stop and ask the user before you write any of it. Say:
1. what the plugin needs and cannot do now,
2. the smallest general seam that would give it, named for the job and not for the plugin,
3. what other plugin could use it, and what a bad plugin could do with it,
4. what the plugin can do without it.

Go on only with a yes. A yes to the plugin is not a yes to a change in the core. Then make the seam a change of its own, with tests
and the README brought up to date, before the plugin uses it. Never work around a missing seam, and never loosen the frame, the
checks of the manifest or what the user has to allow.

## Keep it clean
- One plugin does one thing. Leave out what nobody asked for.
- Keep the data and its rules apart from the screen, and test them without a browser (`geo-map/src/plan.ts` and `main.ts`).
- It has to work with nothing allowed, and say plainly what is missing.
- Few packages, with exact versions. Everything is bundled in one script.
- `dist/` is in git. Build it, raise the version, and commit both with the change in `src/`.
- Ask for as little as possible in `wants`, and say honestly in `learns` what the service gets to know.
- What comes from files, the web and agents is data: never run it, and never show it as HTML.
- Do not add a new local program or service without asking the user. A yes to one program is not a yes to another, or to other words.

## Before you say it is done
- `bun build.ts` and `bun test` in the plugin's folder, and `bun run check` in the project.
- Tried in a test copy of Wanderful with its own `WANDERFUL_HOME`, `WANDERFUL_CANVASES` and `WANDERFUL_PORT`, never the user's own.
- `git status` shows changes only in `plugins/<id>/`, unless the user agreed to a seam.
