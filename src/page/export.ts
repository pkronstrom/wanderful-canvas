/** Gives a file to the user, as a download of the browser. */
export function download(name: string, content: BlobPart): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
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
