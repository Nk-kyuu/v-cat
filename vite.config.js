import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { defineConfig } from 'vite'
import book from './book.config.ts'

const PDFJS_DIR = resolve('node_modules/pdfjs-dist')
// Loaded by pdf.js only when a PDF needs them (CJK text, non-embedded fonts, JPX/JBIG2 images, …)
const PDFJS_DATA = ['cmaps', 'standard_fonts', 'iccs', 'wasm']

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Short content hash of the PDF, appended as ?v=… so browsers and CDNs never serve an old copy. */
function pdfVersion() {
  const file = resolve('public', book.pdf)
  if (!existsSync(file)) {
    console.warn(`\n[flipbook] ไม่พบไฟล์ public/${book.pdf} — หน้าเว็บจะแสดงข้อความ "ไม่พบไฟล์หนังสือ"\n`)
    return ''
  }
  return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12)
}

/** Fills %BOOK_…% placeholders in index.html from book.config.ts */
function bookMeta() {
  return {
    name: 'book-meta',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html
          .replaceAll('%BOOK_TITLE%', escapeHtml(book.title))
          .replaceAll('%BOOK_DESCRIPTION%', escapeHtml(book.description))
          .replaceAll('%BOOK_PDF%', escapeHtml(book.pdf)),
    },
  }
}

/** Serves (dev) and copies (build) pdf.js runtime data to ./pdfjs/ */
function pdfjsData() {
  return {
    name: 'pdfjs-data',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const file = join(PDFJS_DIR, decodeURIComponent(req.url.split('?')[0]))
        const dir = file.slice(PDFJS_DIR.length + 1).split(sep)[0]
        if (!file.startsWith(PDFJS_DIR + sep) || !PDFJS_DATA.includes(dir) || !existsSync(file) || !statSync(file).isFile()) {
          return next()
        }
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const dir of PDFJS_DATA) {
        for (const name of readdirSync(join(PDFJS_DIR, dir))) {
          if (name.startsWith('quickjs')) continue // PDF form scripting engine, not used here
          this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${name}`, source: readFileSync(join(PDFJS_DIR, dir, name)) })
        }
      }
    },
  }
}

export default defineConfig({
  // Relative asset URLs: the same build works at a domain root (Cloudflare Pages, custom domain)
  // and in a sub-folder (GitHub Pages: https://<user>.github.io/<repo>/).
  base: './',
  define: {
    __PDF_VERSION__: JSON.stringify(pdfVersion()),
  },
  plugins: [bookMeta(), pdfjsData()],
  build: {
    chunkSizeWarningLimit: 1500, // pdf.js alone is ~1 MB minified
  },
})
