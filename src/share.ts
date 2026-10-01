import config from '../book.config'
import { byId } from './dom'

type QRCodeModule = typeof import('qrcode')

let qrModule: Promise<QRCodeModule> | undefined
// loaded only when someone opens the QR dialog
const loadQr = () =>
  (qrModule ??= import('qrcode').then((mod) => ((mod as { default?: QRCodeModule }).default ?? mod) as QRCodeModule))

/**
 * The address the QR code points to: this web page — never the PDF file — without
 * #page=… or ?query, so replacing book.pdf later keeps printed QR codes working.
 */
export function bookUrl(): string {
  const fixed = config.shareUrl.trim()
  if (fixed) return fixed
  const url = new URL(location.href)
  url.hash = ''
  url.search = ''
  url.pathname = url.pathname.replace(/\/index\.html?$/i, '/')
  return url.href
}

export function setupShare(title: () => string) {
  const dialog = byId<HTMLDialogElement>('share-dialog')
  const box = byId('qr-box')
  const input = byId<HTMLInputElement>('share-url')
  const copyButton = byId<HTMLButtonElement>('btn-copy')
  const downloadButton = byId<HTMLButtonElement>('btn-download-qr')
  const copyLabel = copyButton.querySelector('span')!

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || (e.target as HTMLElement).closest('[data-close]')) dialog.close()
  })

  input.addEventListener('focus', () => input.select())

  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(input.value)
    } catch {
      input.select()
      document.execCommand('copy')
    }
    copyButton.classList.add('is-done')
    copyLabel.textContent = 'คัดลอกแล้ว'
    setTimeout(() => {
      copyButton.classList.remove('is-done')
      copyLabel.textContent = 'คัดลอก'
    }, 1800)
  })

  downloadButton.addEventListener('click', async () => {
    const QRCode = await loadQr()
    const canvas = document.createElement('canvas')
    // large, pure black on white with the standard quiet zone: prints and scans reliably
    await QRCode.toCanvas(canvas, bookUrl(), {
      width: 1024,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
    canvas.toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `QR - ${title().replace(/[\\/:*?"<>|]+/g, '-').trim() || 'book'}.png`
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    }, 'image/png')
  })

  return async function openShare() {
    const url = bookUrl()
    input.value = url
    dialog.showModal()
    const QRCode = await loadQr()
    const svg = await QRCode.toString(url, {
      type: 'svg',
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1a33', light: '#ffffff' },
    })
    const img = document.createElement('img')
    img.alt = ''
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    box.replaceChildren(img)
  }
}
