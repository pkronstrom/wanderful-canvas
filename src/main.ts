#!/usr/bin/env bun
import { resolve } from "node:path";
import css from "../dist/page/app.css.txt" with { type: "text" };
import js from "../dist/page/app.js.txt" with { type: "text" };
import html from "./page/index.html.txt" with { type: "text" };
import { start } from "./app.ts";
import { COMMANDS, scratch, USAGE } from "./scratch.ts";
import { READ, readOne } from "./parse.ts";

const args = process.argv.slice(2);
if (args[0] === READ) await readOne();
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Usage: wanderful [folder] [--no-open]\n\nOpens the start page, or a folder as a project. \`wanderful .\` opens the current folder.\n\n${USAGE}`);
  process.exit(0);
}
if (COMMANDS.includes(args[0]!)) process.exit(await scratch(args, [process.execPath, ...(import.meta.dir.startsWith("/$bunfs") ? [] : [import.meta.path])]));
const folder = args.find((arg) => !arg.startsWith("-"));

try {
  const app = await start({ html, js, css });
  const address = app.address(folder && (await app.add(resolve(folder))));
  if (args.includes("--no-open")) console.log(address);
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
