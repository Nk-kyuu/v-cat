import { PageFlip } from 'page-flip/dist/js/page-flip.module.js'
import type { FlippingState, Point } from 'page-flip/dist/js/page-flip.module.js'
import { delay, el, pixelRatio } from './dom'
import type { View, ViewOptions } from './view'

const FLIP_MS = 800
/** page-flip switches to single-page mode when the area is narrower than 2 × minWidth */
const FORCE_PORTRAIT = 100_000

// page-flip internals used below. The package has been frozen at 2.0.7 since 2021, so they are stable.
interface RenderInternals {
  animation: unknown
  drawFrame(): void
  finishAnimation(): void
  getDirection(): number // 0 = forward, 1 = back
}
interface UIInternals {
  onResize(): void
  touchPoint: unknown
}
interface FlipInternals {
  flip(pos: Point): void
  showCorner(pos: Point): void
}
interface AppInternals {
  isUserTouch: boolean
  isUserMove: boolean
}

/** True when the browser has what the page-turn effect needs. */
export function supportsFlip(): boolean {
  const clip = 'polygon(0 0, 1px 0, 0 1px)'
  return (
    typeof ResizeObserver === 'function' &&
    (CSS.supports('clip-path', clip) || CSS.supports('-webkit-clip-path', clip))
  )
}

/** Splits pages into two-page spreads exactly like page-flip does. */
function landscapeSpreads(count: number, cover: boolean): number[][] {
  const spreads: number[][] = []
  let start = 0
  if (cover) {
    spreads.push([0])
    start = 1
  }
  for (let i = start; i < count; i += 2) spreads.push(i < count - 1 ? [i, i + 1] : [i])
  return spreads
}

export class Flipbook implements View {
  private pf: PageFlip
  private inner = el('div', 'book__inner')
  private base = el('div', 'book__base')
  private pages: HTMLElement[] = []
  private images: HTMLImageElement[] = []
  private spreadsLandscape: number[][]
  private spreadsPortrait: number[][]
  private size = { width: 0, height: 0 }
  private awakeUntil = 0
  private navToken = 0
  private slowFlips = 0
  private lite = 0

  constructor(
    private root: HTMLElement,
    private o: ViewOptions,
  ) {
    const count = o.pageCount
    this.spreadsLandscape = landscapeSpreads(count, o.cover)
    this.spreadsPortrait = Array.from({ length: count }, (_, i) => [i])

    const flipRoot = el('div', 'book__flip')
    this.inner.append(this.base, flipRoot)
    root.append(this.inner)

    const lastAlone = this.spreadsLandscape[this.spreadsLandscape.length - 1].length === 1
    for (let i = 0; i < count; i++) {
      const page = el('div', 'page')
      // covers turn like stiff board (page-flip makes them "hard" anyway; this also sets the CSS class)
      if ((o.cover && i === 0) || (lastAlone && i === count - 1)) page.dataset.density = 'hard'
      const img = el('img', 'page__img')
      img.alt = `หน้า ${i + 1}`
      img.draggable = false
      img.decoding = 'async'
      page.append(img, el('div', 'page__shade'))
      this.pages.push(page)
      this.images.push(img)
    }

    const flipMs = o.reducedMotion ? 1 : FLIP_MS
    this.pf = new PageFlip(flipRoot, {
      // with size "stretch" only the aspect ratio matters; the book fills .book
      width: Math.round(1000 * o.ratio),
      height: 1000,
      size: 'stretch',
      minWidth: this.wantPortrait() ? FORCE_PORTRAIT : 1,
      maxWidth: FORCE_PORTRAIT,
      minHeight: 1,
      maxHeight: FORCE_PORTRAIT,
      autoSize: false,
      usePortrait: true,
      showCover: o.cover,
      startPage: o.start,
      flippingTime: flipMs,
      maxShadowOpacity: 0.45,
      mobileScrollSupport: true,
      showPageCorners: true,
    })
    this.pf.loadFromHTML(this.pages)

    // page-flip pins the root's min size to minWidth; sizing is ours
    flipRoot.style.minWidth = ''
    flipRoot.style.minHeight = ''
    // …and listens to window resize itself; a ResizeObserver on .book covers more cases
    window.removeEventListener('resize', this.internals.ui.onResize)
    this.throttleRenderLoop()
    this.setFlipDuration(flipMs)

    this.pf.on('flip', () => this.changed())
    this.pf.on('changeOrientation', () => this.changed())
    this.pf.on('changeState', (e) => this.stateChanged(e.data))

    o.renderer.onImage = (index, url) => this.setImage(index, url)
    o.renderer.onEvict = (index) => this.clearImage(index)
    o.renderer.onError = (index) => this.pages[index]?.classList.add('is-loaded', 'is-error')

    new ResizeObserver(() => this.resize()).observe(root)
    this.wake()
  }

  // ---------- View ----------

  visible(): number[] {
    const index = this.pf.getCurrentPageIndex()
    if (this.isPortrait()) return [index]
    return this.spreadsLandscape.find((spread) => spread[0] === index) ?? [index]
  }

  pageSize() {
    const rect = this.pf.getBoundsRect()
    return { width: rect.pageWidth, height: rect.height }
  }

  next(instant = false) {
    this.settle() // so a quick second click counts from the page being turned to
    this.goToSpread(this.spreadIndex() + 1, instant)
  }

  prev(instant = false) {
    this.settle()
    this.goToSpread(this.spreadIndex() - 1, instant)
  }

  goTo(index: number, instant = false) {
    const target = this.spreads().findIndex((spread) => spread.includes(index))
    if (target >= 0) this.goToSpread(target, instant)
  }

  setInteractive(on: boolean) {
    this.pf.getSettings().showPageCorners = on
    // fold back a page corner that is lifted under the mouse
    if (!on && this.pf.getState() === 'fold_corner') this.internals.flip.showCorner({ x: -1e5, y: -1e5 })
    this.wake()
  }

  cancelTouch() {
    const { ui, app } = this.internals
    ui.touchPoint = null // cancels page-flip's pending swipe/drag start
    if (app.isUserTouch) this.pf.userStop({ x: 0, y: 0 }, !app.isUserMove)
    this.wake()
  }

  ready() {
    return this.o.renderer.whenReady(this.visible())
  }

  // ---------- Navigation ----------

  private isPortrait() {
    return this.pf.getOrientation() === 'portrait'
  }

  private spreads() {
    return this.isPortrait() ? this.spreadsPortrait : this.spreadsLandscape
  }

  private spreadIndex() {
    return this.pf.getPageCollection().getCurrentSpreadIndex()
  }

  private goToSpread(target: number, instant: boolean) {
    const spreads = this.spreads()
    if (target < 0 || target >= spreads.length) return
    if (this.pf.getState() === 'user_fold') return // the reader is dragging a page
    this.settle()
    const current = this.spreadIndex()
    if (target === current) return
    const token = ++this.navToken
    this.wake()

    if (instant || this.o.reducedMotion) {
      this.pf.turnToPage(spreads[target][0])
      return
    }

    const flip = () => {
      if (token !== this.navToken) return
      this.settle()
      const now = this.spreadIndex()
      if (target === now) return
      // jump next to the target, then turn one page so the reader sees a single flip
      this.pf.getPageCollection().setCurrentSpreadIndex(target > now ? target - 1 : target + 1)
      this.flipFromCorner(target > now ? 1 : -1)
    }

    if (Math.abs(target - current) === 1) {
      flip()
    } else {
      // far jump: give the destination pages a moment to render so they don't flip in blank
      const width = this.pixelWidth()
      this.o.renderer.want(spreads[target].map((index) => ({ index, width })))
      Promise.race([this.o.renderer.whenReady(spreads[target]), delay(400)]).then(flip)
    }
  }

  /** Turns a page from its bottom corner, like a hand would. */
  private flipFromCorner(direction: 1 | -1) {
    const rect = this.pf.getBoundsRect()
    const x =
      direction > 0 ? rect.left + rect.width - 8 : this.isPortrait() ? rect.left + rect.pageWidth + 8 : rect.left + 8
    this.wake()
    this.internals.flip.flip({ x, y: rect.top + rect.height - 4 })
  }

  /** Completes a running page-turn animation immediately. */
  private settle() {
    const render = this.internals.render
    if (render.animation) render.finishAnimation()
  }

  // ---------- Layout ----------

  /** Two pages side by side unless that would make them much smaller than a single page. */
  private wantPortrait() {
    if (this.o.pageCount < 2) return true
    const width = this.root.clientWidth
    const height = this.root.clientHeight
    const ratio = this.o.ratio
    const spreadHeight = Math.min(height, width / (2 * ratio))
    const singleHeight = Math.min(height, width / ratio)
    return spreadHeight < singleHeight * 0.75
  }

  private resize() {
    const width = this.root.clientWidth
    const height = this.root.clientHeight
    if (!width || !height || (width === this.size.width && height === this.size.height)) return
    this.size = { width, height }
    this.root.classList.add('is-resizing')
    this.pf.getSettings().minWidth = this.wantPortrait() ? FORCE_PORTRAIT : 1
    this.settle()
    this.pf.update() // recomputes size and orientation, re-shows the current spread
    this.changed()
    requestAnimationFrame(() => requestAnimationFrame(() => this.root.classList.remove('is-resizing')))
  }

  private changed() {
    this.wake()
    this.layoutBase()
    this.positionBook(this.spreadIndex())
    this.requestImages()
    this.o.onChange()
  }

  private stateChanged(state: FlippingState) {
    this.wake()
    if (state === 'flipping') {
      // start sliding toward the destination together with the page turn
      const forward = this.internals.render.getDirection() === 0
      this.positionBook(this.spreadIndex() + (forward ? 1 : -1))
    }
  }

  /** Centres a closed book: the front cover sits on the right half, the back cover on the left. */
  private positionBook(spreadIndex: number) {
    let offset = 0
    const spread = this.spreads()[spreadIndex]
    if (!this.isPortrait() && spread?.length === 1) {
      const half = this.pf.getBoundsRect().pageWidth / 2
      offset = spread[0] === this.o.pageCount - 1 ? half : -half
    }
    this.inner.style.transform = offset ? `translateX(${offset.toFixed(1)}px)` : ''
  }

  /** The block under the pages: drop shadow plus paper edges that grow/shrink as you read. */
  private layoutBase() {
    const rect = this.pf.getBoundsRect()
    const visible = this.visible()
    const count = this.o.pageCount
    let left = rect.left
    let width = rect.width
    if (this.isPortrait()) {
      left += rect.pageWidth
      width = rect.pageWidth
    } else if (visible.length === 1) {
      width = rect.pageWidth
      if (visible[0] !== count - 1) left += rect.pageWidth
    }
    const edge = (pages: number) => (pages <= 0 || this.isPortrait() ? 0 : Math.min(7, 1.5 + (pages / count) * 8))
    const style = this.base.style
    style.left = `${left}px`
    style.top = `${rect.top}px`
    style.width = `${width}px`
    style.height = `${rect.height}px`
    style.setProperty('--sl', `${edge(visible[0])}px`)
    style.setProperty('--sr', `${edge(count - 1 - visible[visible.length - 1])}px`)
  }

  // ---------- Page images ----------

  private pixelWidth() {
    const width = this.pf.getBoundsRect().pageWidth * pixelRatio(this.lite ? 1.5 : 2)
    return Math.ceil(width / 32) * 32
  }

  /** Current spread first, then the pages a reader is likely to turn to next. */
  private requestImages() {
    const spreads = this.spreads()
    const current = this.spreadIndex()
    const order = [...(spreads[current] ?? this.visible())]
    const ahead = this.isPortrait() ? 3 : 2
    for (let d = 1; d <= ahead; d++) {
      order.push(...(spreads[current + d] ?? []))
      if (d <= ahead - 1) order.push(...(spreads[current - d] ?? []))
    }
    const width = this.pixelWidth()
    for (const index of order) {
      const url = this.o.renderer.image(index)
      if (url) this.setImage(index, url)
    }
    this.o.renderer.want(order.map((index) => ({ index, width })))
  }

  private setImage(index: number, url: string) {
    const img = this.images[index]
    if (!img || img.dataset.src === url) return
    img.dataset.src = url
    const show = () => {
      if (img.dataset.src !== url) return
      img.src = url
      this.pages[index].classList.add('is-loaded')
    }
    // decode first so swapping in a sharper image never flashes
    const probe = new Image()
    probe.src = url
    probe.decode().then(show, show)
  }

  private clearImage(index: number) {
    const img = this.images[index]
    if (!img) return
    delete img.dataset.src
    img.removeAttribute('src')
    this.pages[index].classList.remove('is-loaded')
  }

  // ---------- page-flip render loop ----------

  private get internals() {
    return {
      render: this.pf.getRender() as RenderInternals,
      ui: this.pf.getUI() as UIInternals,
      flip: this.pf.getFlipController() as FlipInternals,
      app: this.pf as unknown as AppInternals,
    }
  }

  private wake() {
    this.awakeUntil = performance.now() + 400
  }

  /**
   * page-flip redraws every page on every animation frame, forever. Only draw while something
   * moves (plus a short tail), which saves battery on phones, and watch the frame rate: if
   * page turns stutter, drop the shadows and then the animation itself.
   */
  private throttleRenderLoop() {
    const render = this.internals.render
    const draw = render.drawFrame.bind(render)
    let frames = 0
    let startedAt = 0
    render.drawFrame = () => {
      const now = performance.now()
      if (render.animation !== null || this.pf.getState() !== 'read') this.awakeUntil = now + 250
      if (render.animation !== null) {
        if (frames++ === 0) startedAt = now
      } else if (frames) {
        this.measureFlip(frames, now - startedAt)
        frames = 0
      }
      if (now < this.awakeUntil) draw()
    }
  }

  private measureFlip(frames: number, ms: number) {
    if (document.hidden || frames < 6 || this.o.reducedMotion || this.lite >= 2) return
    const fps = ((frames - 1) * 1000) / ms
    this.slowFlips = fps < 24 ? this.slowFlips + 1 : Math.max(0, this.slowFlips - 1)
    if (this.slowFlips < 2) return
    this.slowFlips = 0
    this.lite++
    const settings = this.pf.getSettings()
    settings.drawShadow = false
    settings.flippingTime = this.lite === 1 ? 500 : 1
    this.setFlipDuration(settings.flippingTime)
  }

  private setFlipDuration(ms: number) {
    this.root.style.setProperty('--flip-ms', `${ms}ms`)
  }
}
