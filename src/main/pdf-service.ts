import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

let pdfjs: any = null;

export async function extractPdfText(filePath: string): Promise<string> {
  const vendorRoot = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'vendor/pdfjs')
    : path.join(__dirname, '../../vendor/pdfjs');

  if (!pdfjs) {
    pdfjs = require(path.join(vendorRoot, 'legacy/build/pdf.js'));
    pdfjs.GlobalWorkerOptions.workerSrc = path.join(vendorRoot, 'legacy/build/pdf.worker.js');
  }

  const data = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    cMapUrl: path.join(vendorRoot, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(vendorRoot, 'standard_fonts') + path.sep,
  });
  const pdf = await loadingTask.promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((item: any) => item.str).join(' ') + '\n';
  }
  return text;
}
