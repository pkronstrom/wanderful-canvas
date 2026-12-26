// A script of its own, which the page loads when a PDF is opened. The same file reads PDFs in a worker, so that the page stays quick.
import { registerImageDecoders } from "unpdf";
// Scanned pages are often packed in ways that browsers do not know.
registerImageDecoders();
export { getDocument, PDFWorker } from "unpdf/pdfjs";
