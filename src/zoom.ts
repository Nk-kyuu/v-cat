import { clamp, el, pixelRatio } from './dom'
import { isCancelled, releaseCanvas, renderPage, type RenderTask } from './pdf'
import type { PageRenderer } from './renderer'

export const MAX_ZOOM = 4
const STEPS = [1, 1.5, 2, 3, 4]

export interface ZoomHost {
  ratio: number
  renderer: PageRenderer
  /** pages on screen and their size in the book, used as the 100% reference */
  visible(): number[]
  pageSize(): { width: number; height: number }
  /** zoom level changed (1 = closed) */
  onLevel(level: number): void
}

/**
 * Zoomed reading: the visible page(s) in a scrollable layer, re-rendered sharp at the
 * current zoom. Pan with a finger, the mouse (drag) or the trackpad; pinch or Ctrl+wheel
 * to zoom; double-tap / double-click toggles.
 */
export class ZoomView {
  level = 1
  private pages: number[] = []
  private fit = { width: 0, height: 0 }
  private boxes = new Map<number, HTMLElement>()
  private canvases = new Map<number, HTMLCanvasElement>()
  private tasks = new Set<RenderTask>()
  private renderTimer = 0
  private labelTimer = 0
  private closeTimer = 0
  private renderToken = 0

  constructor(
    private root: HTMLElement,
    private scroller: HTMLElement,
    private content: HTMLElement,
    private label: HTMLElement,
    private host: ZoomHost,
  ) {
    this.scroller.tabIndex = -1 // arrow keys / PageUp / PageDown scroll it once focused
    this.root.querySelector('.zoom__close')?.addEventListener('click', () => this.close())
    this.setupPointer()
  }

  get isOpen() {
    return this.level > 1
  }

  /** Zooms keeping the point under (clientX, clientY) still. Level 1 closes the view. */
  zoomTo(level: number, clientX?: number, clientY?: number) {
    level = clamp(level, 1, MAX_ZOOM)
    if (level < 1.02) {
      this.close()
      return
    }
    if (!this.isOpen) this.open()

    const view = this.scroller.getBoundingClientRect()
    const fx = (clientX ?? view.left + view.width / 2) - view.left
    const fy = (clientY ?? view.top + view.height / 2) - view.top
    const before = this.offset()
    const px = (this.scroller.scrollLeft + fx - before.x) / this.level
    const py = (this.scroller.scrollTop + fy - before.y) / this.level

    this.level = level
    this.layout()
    const after = this.offset()
    this.scroller.scrollLeft = px * level + after.x - fx
    this.scroller.scrollTop = py * level + after.y - fy

    this.showLabel()
    this.scheduleRender()
    this.host.onLevel(level)
  }

  /** Next/previous preset level (100 → 150 → 200 → 300 → 400 %). */
  step(direction: 1 | -1) {
    const next =
      direction > 0
        ? STEPS.find((s) => s > this.level + 0.01)
        : [...STEPS].reverse().find((s) => s < this.level - 0.01)
    if (next !== undefined) this.zoomTo(next)
  }

  /** Call after a pinch ends: snap shut when back near 100 %. */
  settle() {
    if (this.isOpen && this.level < 1.08) this.close()
  }

  /** Keeps the zoom view in sync after page turns and window resizes. */
  sync() {
    if (!this.isOpen) return
    const pages = this.host.visible()
    const fit = this.host.pageSize()
    if (pages.join() !== this.pages.join()) {
      this.pages = pages
      this.fit = fit
      this.build()
      this.layout()
      this.scroller.scrollTop = 0
      this.scheduleRender()
    } else if (Math.abs(fit.width - this.fit.width) > 1 || Math.abs(fit.height - this.fit.height) > 1) {
      // keep the same spot centred
      const before = this.offset()
      const cx = (this.scroller.scrollLeft + this.scroller.clientWidth / 2 - before.x) / this.contentWidth()
      const cy = (this.scroller.scrollTop + this.scroller.clientHeight / 2 - before.y) / this.contentHeight()
      this.fit = fit
      this.layout()
      const after = this.offset()
      this.scroller.scrollLeft = cx * this.contentWidth() + after.x - this.scroller.clientWidth / 2
      this.scroller.scrollTop = cy * this.contentHeight() + after.y - this.scroller.clientHeight / 2
      this.scheduleRender()
    }
  }

  close() {
    if (this.root.hidden) return
    this.level = 1
    this.cancelRenders()
    clearTimeout(this.renderTimer)
    this.root.classList.remove('is-open')
    document.body.classList.remove('is-zoomed')
    clearTimeout(this.closeTimer)
    this.closeTimer = window.setTimeout(() => {
      if (this.isOpen) return
      this.root.hidden = true
      this.clear()
    }, 200)
    this.host.onLevel(1)
  }

  private open() {
    clearTimeout(this.closeTimer)
    this.pages = this.host.visible()
    this.fit = this.host.pageSize()
    this.build()
    this.root.hidden = false
    document.body.classList.add('is-zoomed')
    void this.root.offsetWidth // start the fade-in from opacity 0
    this.root.classList.add('is-open')
    this.scroller.focus({ preventScroll: true })
  }

  private build() {
    this.clear()
    const spread = this.pages.length === 2
    this.pages.forEach((index, i) => {
      const box = el('div', 'zoom__page')
      if (spread) box.classList.add(i === 0 ? 'zoom__page--left' : 'zoom__page--right')
      // the book's image shows immediately; a sharper render replaces it
      const url = this.host.renderer.image(index)
      if (url) {
        const img = el('img')
        img.src = url
        img.alt = `หน้า ${index + 1}`
        box.append(img)
      }
      this.boxes.set(index, box)
      this.content.append(box)
    })
  }

  private clear() {
    this.cancelRenders()
    for (const canvas of this.canvases.values()) releaseCanvas(canvas)
    this.canvases.clear()
    this.boxes.clear()
    this.content.replaceChildren()
  }

  private contentWidth() {
    return this.fit.width * this.level * this.pages.length
  }

  private contentHeight() {
    return this.fit.height * this.level
  }

  private layout() {
    const width = `${this.fit.width * this.level}px`
    const height = `${this.fit.height * this.level}px`
    for (const box of this.boxes.values()) {
      box.style.width = width
      box.style.height = height
    }
  }

  /** Where the content starts inside the scroller (it is centred while smaller). */
  private offset() {
    return {
      x: Math.max(0, (this.scroller.clientWidth - this.contentWidth()) / 2),
      y: Math.max(0, (this.scroller.clientHeight - this.contentHeight()) / 2),
    }
  }

  private showLabel() {
    this.label.textContent = `${Math.round(this.level * 100)}%`
    this.label.classList.add('is-visible')
    clearTimeout(this.labelTimer)
    this.labelTimer = window.setTimeout(() => this.label.classList.remove('is-visible'), 900)
  }

  // ---------- Sharp rendering ----------

  private scheduleRender() {
    clearTimeout(this.renderTimer)
    this.renderTimer = window.setTimeout(() => this.render(), 160)
  }

  private cancelRenders() {
    this.renderToken++
    for (const task of this.tasks) task.cancel()
    this.tasks.clear()
  }

  private async render() {
    this.cancelRenders()
    const token = this.renderToken
    // Canvas memory is limited (especially on iOS); beyond this, zooming further just upscales.
    const maxPixels = (matchMedia('(pointer: coarse)').matches ? 8e6 : 16e6) / this.pages.length
    const maxWidth = Math.floor(Math.sqrt(maxPixels * this.host.ratio))
    for (const index of this.pages) {
      const width = Math.min(Math.round(this.fit.width * this.level * pixelRatio()), maxWidth)
      const existing = this.canvases.get(index)
      if (existing && existing.width >= width * 0.9 && existing.width <= width * 1.6) continue
      const page = await this.host.renderer.page(index)
      if (token !== this.renderToken) return
      const canvas = el('canvas')
      const task = renderPage(page, canvas, width)
      this.tasks.add(task)
      try {
        await task.promise
      } catch (error) {
        releaseCanvas(canvas)
        if (isCancelled(error)) return
        console.warn(`[flipbook] zoom render of page ${index + 1} failed`, error)
        continue
      } finally {
        this.tasks.delete(task)
      }
      const box = this.boxes.get(index)
      if (token !== this.renderToken || !box) {
        releaseCanvas(canvas)
        return
      }
      box.append(canvas)
      if (existing) {
        existing.remove()
        releaseCanvas(existing)
      }
      this.canvases.set(index, canvas)
    }
  }

  // ---------- Mouse drag & double tap ----------

  private setupPointer() {
    const down = new Map<number, { x: number; y: number }>()
    let multiTouch = false
    let drag: { id: number; x: number; y: number; left: number; top: number } | null = null
    let lastTap = { time: 0, x: 0, y: 0 }

    this.scroller.addEventListener('pointerdown', (e) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (down.size > 1) multiTouch = true
      if (e.pointerType === 'mouse' && e.button === 0) {
        e.preventDefault()
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: this.scroller.scrollLeft, top: this.scroller.scrollTop }
        this.scroller.setPointerCapture(e.pointerId)
        this.scroller.classList.add('is-dragging')
      }
    })

    this.scroller.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return
      this.scroller.scrollLeft = drag.left - (e.clientX - drag.x)
      this.scroller.scrollTop = drag.top - (e.clientY - drag.y)
    })

    const up = (e: PointerEvent, cancelled: boolean) => {
      const start = down.get(e.pointerId)
      down.delete(e.pointerId)
      if (drag?.id === e.pointerId) {
        drag = null
        this.scroller.classList.remove('is-dragging')
      }
      const moved = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : Infinity
      if (!cancelled && !multiTouch && moved < 8) {
        const now = performance.now()
        if (now - lastTap.time < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 32) {
          lastTap.time = 0
          if (this.level < 1.9) this.zoomTo(2.5, e.clientX, e.clientY)
          else this.close()
        } else {
          lastTap = { time: now, x: e.clientX, y: e.clientY }
        }
      }
      if (down.size === 0) multiTouch = false
    }
    this.scroller.addEventListener('pointerup', (e) => up(e, false))
    this.scroller.addEventListener('pointercancel', (e) => up(e, true))
  }
}
