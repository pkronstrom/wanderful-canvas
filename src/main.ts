#!/usr/bin/env bun
import { join, resolve } from "node:path";
import css from "../dist/page/app.css.txt" with { type: "text" };
import js from "../dist/page/app.js.txt" with { type: "text" };
import pdf from "../dist/page/pdf.js.txt" with { type: "text" };
import html from "./page/index.html.txt" with { type: "text" };
import { start } from "./app.ts";
import { UserError } from "./errors.ts";
import { setPassword } from "./password.ts";
import { Plugins } from "./plugins.ts";
import { COMMANDS, scratch, USAGE } from "./scratch.ts";
import { READ, readOne } from "./parse.ts";
import { SEALED, sealed } from "./sealed/child.ts";
import { appDir } from "./store/paths.ts";

const args = process.argv.slice(2);
if (args[0] === READ) await readOne();
if (args[0] === SEALED) await sealed();
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Usage: wanderful [folder] [--no-open]\n\nOpens the start page, or a folder as a project. \`wanderful .\` opens the current folder.\n\n${USAGE}\n\nPlugins:\n  wanderful plugin list\n  wanderful plugin add <folder>    Copies it. It stays off until you allow it in Settings\n  wanderful plugin remove <id>     What it made stays on your canvases\n\nOn a server:\n  wanderful password < file        Lets pages sign in with the password in the file. Restart Wanderful after it`);
  process.exit(0);
}
if (COMMANDS.includes(args[0]!)) process.exit(await scratch(args, [process.execPath, ...(import.meta.dir.startsWith("/$bunfs") ? [] : [import.meta.path])]));
if (args[0] === "password") {
  try {
    if (process.stdin.isTTY) throw new UserError("Use: wanderful password < file. What is typed here would stay on the screen.");
    await setPassword(appDir(), (await Bun.stdin.text()).replace(/\r?\n$/, ""));
    console.log("The password is set. Restart Wanderful: every page has to sign in then.");
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
if (args[0] === "plugin") {
  const [, what, which] = args;
  try {
    const plugins = new Plugins();
    if (what === "add" && which) {
      const { name, version, enabled } = plugins.add(resolve(which));
      console.log(`${name} ${version} is installed${enabled ? "." : ". Switch it on in Settings, Plugins."}`);
    } else if (what === "remove" && which) plugins.remove(which), console.log("Removed. What it made stays on your canvases.");
    else if (what === "list") for (const { id, name, version, enabled } of plugins.list()) console.log(`${id}  ${name} ${version}${enabled ? "" : "  (off)"}`);
    else throw new UserError("Use: wanderful plugin list, add <folder> or remove <id>");
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
const folder = args.find((arg) => !arg.startsWith("-"));

try {
  const app = await start({ html, js, pdf, css });
  const address = app.address(folder && (await app.add(resolve(folder))));
  // The address holds the key, which has no place in a log.
  if (args.includes("--no-open")) console.log(process.stdout.isTTY ? address : `Wanderful is running. Its port and key are in ${join(appDir(), "server.json")}`);
  else {
    Bun.spawn([process.platform === "darwin" ? "open" : "xdg-open", address], { stdout: "ignore", stderr: "ignore" });
    console.log(app.own ? "Wanderful is running. Press Ctrl+C to quit." : "Opened in the Wanderful that is already running.");
  }
  if (!app.own) process.exit(0);
  let closing = false;
  const quit = async () => {
    if (closing) process.exit(1); // asked twice
    closing = true;
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", quit);
  process.on("SIGTERM", quit);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
