// The "legacy" build of pdf.js includes polyfills, so older iPhones/iPads and browsers still work.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type { PDFDocumentProxy, PDFPageProxy, RenderTask }

export function openPdf(url: string, onProgress: (loaded: number, total: number) => void): PDFDocumentLoadingTask {
  // Absolute URL: pdf.js fetches these from its worker, which lives in another folder
  const data = new URL('pdfjs/', document.baseURI).href
  const task = pdfjs.getDocument({
    url,
    cMapUrl: `${data}cmaps/`,
    standardFontDataUrl: `${data}standard_fonts/`,
    iccUrl: `${data}iccs/`,
    wasmUrl: `${data}wasm/`,
  })
  task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => onProgress(loaded, total)
  return task
}

export type LoadError = 'missing' | 'invalid' | 'password' | 'network' | 'unknown'

export function classifyError(error: unknown): LoadError {
  const err = error as { name?: string; message?: string; status?: number; missing?: boolean } | null
  switch (err?.name) {
    case 'PasswordException':
      return 'password'
    case 'InvalidPDFException':
      return 'invalid'
    case 'ResponseException':
    case 'MissingPDFException':
    case 'UnexpectedResponseException':
      return err.missing || err.status === 404 ? 'missing' : 'network'
  }
  // fetch() itself failed (offline, DNS, connection reset…); pdf.js may pass it on wrapped.
  // Chrome: "Failed to fetch", Safari: "Load failed", Firefox: "NetworkError when attempting…"
  if (
    (err?.name === 'TypeError' || err?.name === 'UnknownErrorException') &&
    /fetch|network|load failed/i.test(err.message ?? '')
  ) {
    return 'network'
  }
  return 'unknown'
}

export function isCancelled(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'RenderingCancelledException'
}

/** Renders a page into `canvas` at `width` device pixels (height follows the page's aspect ratio). */
export function renderPage(page: PDFPageProxy, canvas: HTMLCanvasElement, width: number): RenderTask {
  const unscaled = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / unscaled.width })
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  return page.render({ canvas, viewport })
}

// WebP keeps text crisp at a fraction of the size; Safari cannot encode it, so fall back to JPEG
const IMAGE_TYPE = (() => {
  const probe = document.createElement('canvas')
  probe.width = probe.height = 1
  return probe.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
})()

export function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), IMAGE_TYPE, quality),
  )
}

/** Frees a canvas' pixel memory right away (iOS Safari keeps it otherwise). */
export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}
