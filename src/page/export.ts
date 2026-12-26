/** Gives a file to the user, as a download of the browser. */
export function download(name: string, content: BlobPart): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The sides and the area that browsers can draw. */
const [MAX_SIDE, MAX_AREA] = [16_000, 100_000_000];
/** Draws an SVG as a PNG, at twice its size where that is not too large. The picture can load nothing and run nothing. */
export async function pngOf(svg: string): Promise<Blob> {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    // Some browsers can draw less than others, and then give nothing.
    for (let scale = Math.min(2, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h))), tries = 0; tries < 4; scale /= 2, tries++) {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [Math.max(1, Math.floor(w * scale)), Math.max(1, Math.floor(h * scale))];
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      if (png) return png;
    }
  } catch {
    // Said below.
  } finally {
    URL.revokeObjectURL(image.src);
  }
  throw new Error("This browser could not make a PNG of this. Export it as SVG instead.");
}

/**
 * Opens the print window with a page that a plugin made, where it can also be saved as PDF. No script in it runs, and it can load
 * nothing: it has the rules of this page too, for what may come from elsewhere.
 */
export function printPage(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.title = "Page to print";
  frame.className = "printed";
  frame.srcdoc = html;
  frame.onload = () => {
    const page = frame.contentWindow!;
    page.addEventListener("afterprint", () => setTimeout(() => frame.remove()));
    page.focus();
    page.print();
  };
  document.body.append(frame);
}
