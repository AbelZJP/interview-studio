import { cpSync, mkdirSync } from 'node:fs'
mkdirSync('public/ocr', { recursive: true })
for (const lang of ['eng', 'chi_sim']) {
  const file = lang + '.traineddata.gz'
  cpSync('node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + file, 'public/ocr/' + file)
}
cpSync('node_modules/pdfjs-dist/cmaps', 'public/cmaps', { recursive: true })
