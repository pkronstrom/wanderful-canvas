// Makes dist/, which is what gets installed: plugin.json, main.js and main.css.
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dir;
const built = await Bun.build({ entrypoints: [join(here, "src/main.ts")], target: "browser", format: "iife", minify: true });
if (!built.success) throw new AggregateError(built.logs);
mkdirSync(join(here, "dist"), { recursive: true });
await Bun.write(join(here, "dist/main.js"), built.outputs.find((one) => one.path.endsWith(".js"))!);
// Its pictures are for controls we do not use, and nothing can be loaded here.
const leaflet = (await Bun.file(join(here, "node_modules/leaflet/dist/leaflet.css")).text()).replace(/url\([^)]*\)/g, "none");
await Bun.write(join(here, "dist/main.css"), `${leaflet}\n${await Bun.file(join(here, "src/main.css")).text()}`);
cpSync(join(here, "plugin.json"), join(here, "dist/plugin.json"));
