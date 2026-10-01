import '@fontsource/ibm-plex-sans-thai/thai-400.css'
import '@fontsource/ibm-plex-sans-thai/latin-400.css'
import '@fontsource/ibm-plex-sans-thai/thai-500.css'
import '@fontsource/ibm-plex-sans-thai/latin-500.css'
import '@fontsource/ibm-plex-sans-thai/thai-600.css'
import '@fontsource/ibm-plex-sans-thai/latin-600.css'
import './styles.css'

import config from '../book.config'
import { byId, clamp, delay, el, icon, pageLabel, pixelRatio } from './dom'
import { Drawer } from './drawer'
import { Flipbook, supportsFlip } from './flipbook'
import { classifyError, openPdf, type LoadError, type PDFDocumentProxy } from './pdf'
import { PageRenderer } from './renderer'
import { ScrollView } from './scrollview'
import { setupShare } from './share'
import type { View, ViewOptions } from './view'
import { MAX_ZOOM, ZoomView } from './zoom'

window.__bookStarted = true

const ui = {
  title: byId('book-title'),
  meta: byId('book-meta'),
  stage: byId('stage'),
  book: byId('book'),
  loaderText: byId('loader-text'),
  loaderBar: byId('loader-bar'),
  share: byId<HTMLButtonElement>('btn-share'),
  shareDialog: byId<HTMLDialogElement>('share-dialog'),
  thumbs: byId<HTMLButtonElement>('btn-thumbs'),
  first: byId<HTMLButtonElement>('btn-first'),
  prev: byId<HTMLButtonElement>('btn-prev'),
  next: byId<HTMLButtonElement>('btn-next'),
  last: byId<HTMLButtonElement>('btn-last'),
  sidePrev: byId<HTMLButtonElement>('side-prev'),
  sideNext: byId<HTMLButtonElement>('side-next'),
  pageInput: byId<HTMLInputElement>('page-input'),
  pageTotal: byId('page-total'),
  progress: byId('progress'),
  zoomIn: byId<HTMLButtonElement>('btn-zoom-in'),
  zoomOut: byId<HTMLButtonElement>('btn-zoom-out'),
  fullscreen: byId<HTMLButtonElement>('btn-fullscreen'),
  announcer: byId('announcer'),
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

boot()

async function boot() {
  const pdfUrl = new URL(config.pdf + (__PDF_VERSION__ ? `?v=${__PDF_VERSION__}` : ''), document.baseURI).href
  let pdf: PDFDocumentProxy
  try {
    pdf = await openPdf(pdfUrl, showProgress).promise
  } catch (error) {
    console.error('[flipbook] could not open the PDF', error)
    showError(classifyError(error))
    return
  }

  try {
    await start(pdf)
  } catch (error) {
    console.error('[flipbook] could not show the book', error)
    showError('unknown')
  }
}

async function start(pdf: PDFDocumentProxy) {
  const count = pdf.numPages
  const firstPage = await pdf.getPage(1)
  const { width, height } = firstPage.getViewport({ scale: 1 })
  const ratio = width / height
  document.documentElement.style.setProperty('--ratio', String(ratio))

  let title = config.title.trim()
  if (!title) {
    const meta = await pdf.getMetadata().catch(() => null)
    title = String((meta?.info as { Title?: string } | undefined)?.Title ?? '').trim() || 'หนังสือ'
    document.title = title
    ui.title.textContent = title
  }
  ui.meta.textContent = `${count} หน้า`
  ui.pageTotal.textContent = String(count)
  ui.loaderText.textContent = 'กำลังเตรียมหน้าหนังสือ…'

  const renderer = new PageRenderer(pdf, Math.ceil(150 * pixelRatio()))
  let view: View | undefined

  const zoom = new ZoomView(byId('zoom'), byId('zoom-scroller'), byId('zoom-content'), byId('zoom-level'), {
    ratio,
    renderer,
    visible: () => view!.visible(),
    pageSize: () => view!.pageSize(),
    onLevel: (level) => {
      ui.zoomOut.disabled = level <= 1
      ui.zoomIn.disabled = level >= MAX_ZOOM
      syncInteractive()
    },
  })

  const drawer = new Drawer({
    pageCount: count,
    cover: config.cover,
    renderer,
    onSelect: (index) => {
      zoom.close()
      view?.goTo(index)
    },
    onToggle: () => syncInteractive(),
  })
  drawer.loadOutline(pdf)

  const openShare = setupShare(() => title)
  ui.shareDialog.addEventListener('close', () => syncInteractive())

  const anyDialogOpen = () => drawer.isOpen || ui.shareDialog.open
  function syncInteractive() {
    view?.setInteractive(!zoom.isOpen && !anyDialogOpen())
  }

  // ---------- The book ----------

  const options: ViewOptions = {
    pageCount: count,
    ratio,
    cover: config.cover,
    start: clamp(readHashPage() ?? 0, 0, count - 1),
    renderer,
    reducedMotion,
    onChange: () => update(),
  }
  const forceScroll = new URLSearchParams(location.search).get('view') === 'scroll'
  try {
    if (forceScroll || !supportsFlip()) throw new Error('page-turn effect not available')
    view = new Flipbook(ui.book, options)
  } catch (error) {
    if (!forceScroll) console.warn('[flipbook] falling back to the scrolling reader', error)
    ui.book.replaceChildren()
    view = new ScrollView(ui.book, options)
  }
  const book = view

  const next = () => book.next(zoom.isOpen)
  const prev = () => book.prev(zoom.isOpen)
  const goTo = (index: number) => book.goTo(clamp(index, 0, count - 1), zoom.isOpen)

  function update() {
    const visible = book.visible()
    const first = visible[0]
    const last = visible[visible.length - 1]
    const label = pageLabel(visible)
    if (document.activeElement !== ui.pageInput) ui.pageInput.value = label
    ui.pageInput.style.width = `${Math.max(3, label.length + 1)}ch`
    ui.first.disabled = ui.prev.disabled = ui.sidePrev.disabled = first <= 0
    ui.last.disabled = ui.next.disabled = ui.sideNext.disabled = last >= count - 1
    ui.progress.style.width = `${((last + 1) / count) * 100}%`
    ui.announcer.textContent = `หน้า ${label} จาก ${count}`
    writeHash(visible)
    drawer.setCurrent(visible)
    zoom.sync()
  }

  // ---------- Controls ----------

  ui.first.addEventListener('click', () => goTo(0))
  ui.last.addEventListener('click', () => goTo(count - 1))
  ui.prev.addEventListener('click', prev)
  ui.next.addEventListener('click', next)
  ui.sidePrev.addEventListener('click', prev)
  ui.sideNext.addEventListener('click', next)
  ui.thumbs.addEventListener('click', () => drawer.open())
  ui.share.addEventListener('click', () => {
    openShare()
    syncInteractive()
  })
  ui.zoomIn.addEventListener('click', () => zoom.step(1))
  ui.zoomOut.addEventListener('click', () => zoom.step(-1))

  const input = ui.pageInput
  input.addEventListener('focus', () => {
    input.value = String(book.visible()[0] + 1)
    input.select()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      // accept Thai digits too (๑๒๓)
      const typed = input.value.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50)).replace(/\D/g, '')
      if (typed) goTo(Number(typed) - 1)
      input.blur()
    } else if (e.key === 'Escape') {
      input.blur()
    }
  })
  input.addEventListener('blur', () => update())

  setupFullscreen()
  setupGestures(zoom, () => book, anyDialogOpen)

  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || anyDialogOpen()) return
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return
    switch (e.key) {
      case 'ArrowRight':
      case 'PageDown':
        next()
        break
      case 'ArrowLeft':
      case 'PageUp':
        prev()
        break
      case 'Home':
        goTo(0)
        break
      case 'End':
        goTo(count - 1)
        break
      case 'Escape':
        if (!zoom.isOpen) return
        zoom.close()
        break
      default:
        // physical keys, so shortcuts also work with a Thai keyboard layout
        switch (e.code) {
          case 'Equal':
          case 'NumpadAdd':
            zoom.step(1)
            break
          case 'Minus':
          case 'NumpadSubtract':
            zoom.step(-1)
            break
          case 'Digit0':
          case 'Numpad0':
            zoom.close()
            break
          case 'KeyF':
            ui.fullscreen.click()
            break
          case 'KeyT':
            drawer.open()
            break
          default:
            return
        }
    }
    e.preventDefault()
  })

  window.addEventListener('hashchange', () => {
    const page = readHashPage()
    if (page !== null) goTo(page)
  })

  // ---------- Reveal ----------

  update()
  await Promise.race([book.ready(), delay(8000)])
  document.body.classList.add('is-ready')
  for (const control of [ui.share, ui.thumbs, ui.zoomIn, ui.fullscreen, ui.pageInput]) control.disabled = false
  update()
  removeLoader()
}

/** Takes the loader out after it fades, so its looping animations stop costing frames. */
function removeLoader() {
  setTimeout(() => byId('loader').remove(), 600)
}

// ---------- Loading & errors ----------

function showProgress(loaded: number, total: number) {
  if (!total) return
  const percent = Math.min(100, Math.round((loaded / total) * 100))
  ui.loaderBar.parentElement!.classList.add('is-determinate')
  ui.loaderBar.style.width = `${percent}%`
  ui.loaderText.textContent = `กำลังโหลดหนังสือ… ${percent}%`
}

function showError(kind: LoadError) {
  const file = `public/${config.pdf}`
  const code = (text: string) => {
    const node = el('code')
    node.textContent = text
    return node
  }
  const messages: Record<LoadError, { title: string; text: string; hint?: (string | Node)[] }> = {
    missing: {
      title: 'ไม่พบไฟล์หนังสือ',
      text: 'ขออภัย ขณะนี้ยังเปิดหนังสือเล่มนี้ไม่ได้ เนื่องจากไม่พบไฟล์หนังสือบนเว็บไซต์',
      hint: ['สำหรับผู้ดูแลเว็บไซต์: วางไฟล์ PDF ไว้ที่ ', code(file), ' (ชื่อไฟล์ต้องตรงกัน) แล้ว deploy ใหม่'],
    },
    invalid: {
      title: 'เปิดไฟล์หนังสือไม่ได้',
      text: 'ไฟล์หนังสืออาจเสียหาย หรือไม่ใช่ไฟล์ PDF',
      hint: ['สำหรับผู้ดูแลเว็บไซต์: ตรวจสอบว่า ', code(file), ' เป็นไฟล์ PDF ที่เปิดได้ตามปกติ แล้ว deploy ใหม่'],
    },
    password: {
      title: 'ไฟล์หนังสือถูกตั้งรหัสผ่านไว้',
      text: 'หนังสือที่มีรหัสผ่านไม่สามารถแสดงแบบพลิกหน้าได้',
      hint: ['สำหรับผู้ดูแลเว็บไซต์: บันทึก PDF ใหม่โดยไม่ตั้งรหัสผ่านสำหรับเปิดไฟล์'],
    },
    network: {
      title: 'โหลดหนังสือไม่สำเร็จ',
      text: 'กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต แล้วลองใหม่อีกครั้ง',
    },
    unknown: {
      title: 'เกิดข้อผิดพลาดระหว่างเปิดหนังสือ',
      text: 'ลองโหลดหน้าเว็บใหม่อีกครั้ง หรือเปิดไฟล์ PDF โดยตรง',
    },
  }
  const message = messages[kind]

  document.body.classList.add('has-error')
  removeLoader()
  byId('notice-title').textContent = message.title
  byId('notice-text').textContent = message.text
  const hint = byId('notice-hint')
  hint.replaceChildren(...(message.hint ?? []))
  hint.hidden = !message.hint

  const actions = byId('notice-actions')
  actions.replaceChildren()
  if (kind === 'network' || kind === 'unknown') {
    const retry = el('button', 'button button--gold')
    retry.type = 'button'
    retry.append(icon('i-refresh'), 'ลองใหม่')
    retry.addEventListener('click', () => location.reload())
    actions.append(retry)
  }
  if (kind === 'password' || kind === 'unknown') {
    const link = el('a', 'button button--ghost')
    link.href = config.pdf
    link.textContent = 'เปิดไฟล์ PDF โดยตรง'
    actions.append(link)
  }
  byId('notice').hidden = false
}

// ---------- Address bar: #page=12 ----------

function readHashPage(): number | null {
  const match = location.hash.match(/page=(\d+)/)
  return match ? Number(match[1]) - 1 : null
}

/** Keeps #page=N in the address bar in step with the book, so refresh and shared links open the same page. */
function writeHash(visible: number[]) {
  const current = readHashPage()
  if (current !== null ? visible.includes(current) : visible.includes(0)) return
  const hash = visible[0] > 0 ? `#page=${visible[0] + 1}` : ''
  history.replaceState(history.state, '', hash || location.pathname + location.search)
}

// ---------- Fullscreen ----------

function setupFullscreen() {
  const button = ui.fullscreen
  const supported = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled)
  if (!supported) {
    button.hidden = true // e.g. iPhone Safari
    return
  }
  const active = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement)
  button.addEventListener('click', () => {
    const root = document.documentElement
    const request = active()
      ? document.exitFullscreen
        ? document.exitFullscreen()
        : document.webkitExitFullscreen?.()
      : root.requestFullscreen
        ? root.requestFullscreen()
        : root.webkitRequestFullscreen?.()
    Promise.resolve(request).catch(() => {})
  })
  const sync = () => {
    const on = active()
    button.querySelector('use')?.setAttribute('href', on ? '#i-shrink' : '#i-expand')
    button.setAttribute('aria-label', on ? 'ออกจากโหมดเต็มจอ' : 'เต็มจอ')
    button.title = on ? 'ออกจากโหมดเต็มจอ (F)' : 'เต็มจอ (F)'
  }
  document.addEventListener('fullscreenchange', sync)
  document.addEventListener('webkitfullscreenchange', sync)
}

// ---------- Pinch / Ctrl+wheel zoom ----------

function setupGestures(zoom: ZoomView, view: () => View, blocked: () => boolean) {
  const stage = ui.stage
  let pinching = false
  let safariGesture = false
  let startDistance = 0
  let startLevel = 1
  let frame = 0
  let latest = { scale: 1, x: 0, y: 0 }

  const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)

  // Two-finger pinch anywhere on the book or zoom view. Listening on window in the capture phase
  // keeps the gesture away from page-flip (which would otherwise start turning the page).
  window.addEventListener(
    'touchstart',
    (e) => {
      if (pinching) {
        e.stopPropagation()
        return
      }
      if (e.touches.length !== 2 || blocked() || !stage.contains(e.target as Node)) return
      pinching = true
      e.stopPropagation()
      if (e.cancelable) e.preventDefault()
      view().cancelTouch()
      startDistance = distance(e.touches) || 1
      startLevel = zoom.level
    },
    { capture: true, passive: false },
  )

  window.addEventListener(
    'touchmove',
    (e) => {
      if (!pinching) return
      e.stopPropagation()
      if (e.cancelable) e.preventDefault()
      if (e.touches.length < 2) return
      latest = {
        scale: distance(e.touches) / startDistance,
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      }
      frame ||= requestAnimationFrame(() => {
        frame = 0
        const level = startLevel * latest.scale
        // pinching inward on the closed book does nothing
        if (zoom.isOpen || level > 1.05) zoom.zoomTo(level, latest.x, latest.y)
      })
    },
    { capture: true, passive: false },
  )

  const end = (e: TouchEvent) => {
    if (!pinching) return
    e.stopPropagation()
    if (e.touches.length > 0) return
    pinching = false
    zoom.settle()
  }
  window.addEventListener('touchend', end, { capture: true })
  window.addEventListener('touchcancel', end, { capture: true })

  // Trackpad pinch and Ctrl + mouse wheel arrive as wheel events with ctrlKey
  let wheelTimer = 0
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey || blocked() || safariGesture) return
      e.preventDefault()
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025))
      zoom.zoomTo(zoom.level * clamp(factor, 0.7, 1.4), e.clientX, e.clientY)
      clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => zoom.settle(), 300)
    },
    { passive: false },
  )

  // Safari on macOS reports trackpad pinches as gesture events (on iOS the touch handlers above win)
  type GestureEvent = Event & { scale: number; clientX: number; clientY: number }
  stage.addEventListener('gesturestart', (e) => {
    e.preventDefault()
    if (pinching || blocked()) return
    safariGesture = true
    startLevel = zoom.level
  })
  stage.addEventListener('gesturechange', (e) => {
    e.preventDefault()
    if (!safariGesture || pinching) return
    const g = e as GestureEvent
    const level = startLevel * g.scale
    if (zoom.isOpen || level > 1.05) zoom.zoomTo(level, g.clientX, g.clientY)
  })
  stage.addEventListener('gestureend', (e) => {
    e.preventDefault()
    if (!safariGesture) return
    safariGesture = false
    zoom.settle()
  })
}
