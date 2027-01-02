# For agents that work on plugins

Read `README.md` here first. It says what a plugin can do today.

## Stay in the plugin's folder
- A plugin lives in `plugins/<id>/`. Its code, tests, packages and build stay there.
- Do not change anything outside that folder to make a plugin work: not `src/`, not the root `package.json`, not another plugin.
- The core never names a plugin, a service or a file format of one. No `if (plugin.id === "…")`, and no import from `plugins/` in `src/`.
- A plugin imports only types, and only from `src/plugin-api.ts` (`import type`). It meets Wanderful through `plugin.json` and what that file describes.

## The idea behind it
Wanderful is a small core with general places to attach, and plugins that fill them. The core knows the places. Only the plugin knows the
service, the format or the company. If a plugin is deleted, nothing of it is left in the core, and nothing there breaks.

**Seams and hooks**
- A seam is named for the job (`file.view`, `file.read`, `link.read`, `export`, `provider`), never for who uses it first. It has to make sense for a second plugin
  that has nothing in common with the first.
- Say it in `plugin.json` where that is enough. Code is for what cannot be said there. A seam does one thing, and has the smallest interface
  that works: plain data in, plain data out, no view into the core.
- The core checks everything that comes back, sets the limits (size, time, how often), and goes on when a plugin is slow, wrong or gone.
- Quirks of a service stay in its plugin. If the core needs an `if` for one of them, the seam is wrong.
- One plugin for one service. Not one that collects several, and none that needs another plugin. Formats of files that need no service are together in `export`.

**What a plugin adds to Settings**
- It draws nothing there. Wanderful makes everything from `plugin.json`, so all plugins look alike and none can fake a question.
- Each plugin has one page, with all that is about it: what it adds, its types of links, an address or key only when the user has to give one, and Delete.
- On and off is one switch, and the same wherever the plugin stands. Off keeps every choice. Delete is something else: only on the page, after
  a question that says what is lost.
- What it adds to a list of the core, such as a provider, is a row like all others there, with the general tag (`AddedBy`) that names the plugin
  and opens its page. The list shows only what the list is about.
- The row and the tag come from the data (`plugin` on the entry). No list names a plugin or keeps a place free for one.
- Options of its own, such as a choice between two styles, do not exist yet. That is a missing seam: see below. First ask if a good default
  makes the option unnecessary.

**What it may do**
- Switching it on is the yes to all that `wants` names. There are no permissions to tick, so name only what a user expects of such a plugin.
- Something that a user would not expect does not belong in `wants`. If it is worth having, ask the user of the project first.
- Give a working default. An address or key that the user has to find is the last way out.
- A package in `from` is installed on the computer of the user and runs with their rights. Name only the official one of the program, and ask the user of the project before you add one.
- It works as far as it can when a program or the web is not there, and says plainly what is missing.

## When a seam is missing
Stop and ask the user before you write any of it. Say:
1. what the plugin needs and cannot do now,
2. the smallest general seam that would give it, named for the job and not for the plugin,
3. what other plugin could use it, and what a bad plugin could do with it,
4. what the plugin can do without it.

Go on only with a yes. A yes to the plugin is not a yes to a change in the core. Then make the seam a change of its own, with tests
and the README brought up to date, before the plugin uses it. Never work around a missing seam, and never loosen the frame, the
checks of the manifest.

## Keep it clean
- One plugin does one thing. Leave out what nobody asked for.
- Keep the data and its rules apart from the screen, and test them without a browser (`geo-map/src/plan.ts` and `main.ts`).
- Few packages, with exact versions. Everything is bundled in one script.
- `dist/` is in git. Build it, raise the version, and commit both with the change in `src/`.
- Ask for as little as possible in `wants`, and say honestly in `learns` what the service gets to know.
- What comes from files, the web and agents is data: never run it, and never show it as HTML.
- Do not add a new local program or service without asking the user. A yes to one program is not a yes to another, or to other words.

## Before you say it is done
- `bun build.ts` and `bun test` in the plugin's folder, and `bun run check` in the project.
- Tried in a test copy of Wanderful with its own `WANDERFUL_HOME`, `WANDERFUL_CANVASES` and `WANDERFUL_PORT`, never the user's own.
- `git status` shows changes only in `plugins/<id>/`, unless the user agreed to a seam.
