import type { PDFDocumentProxy } from "unpdf/pdfjs";
import type * as Lib from "./pdf-lib.ts";

/** Most dots that one page may take. Phones refuse larger ones, and a few pages are drawn at a time. */
const MOST = 12_000_000;
/** How finely a page is drawn that is shown at this scale. */
export const drawnAt = (w: number, h: number, scale: number, dense: number) => Math.min(scale * dense, Math.sqrt(MOST / (w * h)));

let lib: Promise<{ lib: typeof Lib; worker: Lib.PDFWorker }> | undefined;
function library() {
  return (lib ??= (async () => {
    const address = document.querySelector<HTMLMetaElement>('meta[name="pdf"]')!.content;
    const lib = (await import(address)) as typeof Lib;
    return { lib, worker: new lib.PDFWorker({ port: new Worker(address, { type: "module" }) as unknown as null }) };
  })().catch((error) => { lib = undefined; throw error; }));
}
/** Opens a PDF. `close` has to be called when it is not needed any more. */
export async function openPdf(data: ArrayBuffer): Promise<{ doc: PDFDocumentProxy; close: () => void }> {
  const { lib, worker } = await library();
  // The rules of this page do not let WebAssembly run.
  const task = lib.getDocument({ data, worker, useWasm: false, useSystemFonts: true, verbosity: 0 });
  try {
    return { doc: await task.promise, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    throw new Error((error as Error).name === "PasswordException" ? "This PDF needs a password." : "This PDF could not be shown.");
  }
}
