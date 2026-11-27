import { getDocument, GlobalWorkerOptions, VerbosityLevel } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
export async function extractPdf(
  file: File,
  signal: AbortSignal,
  progress: (page: number, total: number) => void,
) {
  if (file.size > 30 * 1024 * 1024) throw new Error('Choose a PDF smaller than 30 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
    throw new Error('This file is not a valid PDF.');
  if (signal.aborted) throw new Error('PDF import cancelled.');
  const task = getDocument({
    data: bytes,
    useSystemFonts: true,
    verbosity: VerbosityLevel.ERRORS,
    stopAtErrors: true,
  });
  const cancel = () => {
    void task.destroy();
  };
  signal.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    cancel();
  }, 30000);
  try {
    const document = await task.promise;
    if (document.numPages > 50)
      throw new Error('Choose a PDF with up to 50 pages, or split it into a smaller file.');
    let text = '';
    const unreadable: number[] = [];
    let truncated = false;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      if (signal.aborted) throw new Error('PDF import cancelled.');
      progress(pageNumber, document.numPages);
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .trim();
      page.cleanup();
      if (!pageText) unreadable.push(pageNumber);
      else text += `[Page ${pageNumber}]\n${pageText}\n\n`;
      if (text.length > 12000) {
        text = text.slice(0, 12000);
        truncated = true;
        break;
      }
    }
    if (!text.trim())
      throw new Error('No readable text found. This may be a scanned PDF; paste OCR text instead.');
    return { text: text.trim(), pages: document.numPages, unreadable, truncated };
  } catch (error) {
    if (timedOut) throw new Error('This PDF took too long to read. Try a smaller file.');
    if (error instanceof Error && error.name === 'PasswordException')
      throw new Error('This PDF is password protected. Choose an unlocked copy.');
    if (error instanceof Error && error.name === 'InvalidPDFException')
      throw new Error('This PDF could not be read. Try another copy.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    await task.destroy();
  }
}
