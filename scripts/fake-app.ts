// The real app with the fake model from the tests, for trying the page without a sign-in.
// WANDERFUL_HOME=/tmp/somewhere bun scripts/fake-app.ts <folder>
import { resolve } from "node:path";
import { start } from "../src/app.ts";
import { fakeModels } from "../test/fake.ts";

if (!process.env.WANDERFUL_HOME) throw new Error("Set WANDERFUL_HOME, so this does not touch your own data.");
const read = (path: string) => Bun.file(path).text();
const SAYS = "This is the pretend model of the example app. It cannot answer or do anything. For a real answer, choose a real model at the cog of this conversation.";
const page = { html: await read("src/page/index.html.txt"), js: await read("dist/page/app.js.txt"), pdf: await read("dist/page/pdf.js.txt"), css: await read("dist/page/app.css.txt") };
const app = await start(page, async (access) => {
  const provider = fakeModels(Number(process.env.SPEED ?? 60), SAYS).models.getProvider("faux")!;
  access.models.setProvider(provider);
});
console.log(app.address(process.argv[2] && (await app.add(resolve(process.argv[2])))));
process.on("SIGTERM", () => app.close().then(() => process.exit(0)));
