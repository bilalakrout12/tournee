// Worker de pdf.js pour l'aperçu des PDF.
// L'import "?url" fait copier le fichier par Vite dans l'app finale ; l'ancien
// `new URL("pdfjs-dist/...", import.meta.url)` n'était pas résolu au build,
// et l'aperçu échouait ("Failed to load PDF file") dans l'app installée.
// pdfjs-dist doit rester à la même version que celle utilisée par react-pdf.
import { pdfjs } from "react-pdf";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
