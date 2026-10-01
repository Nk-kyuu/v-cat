import { clamp, el, pixelRatio } from './dom'
import type { View, ViewOptions } from './view'

/**
 * Fallback reader: pages stacked vertically, rendered as they scroll into view.
 * Used when the page-turn effect is unavailable (or forced with ?view=scroll).
 */
export class ScrollView implements View {
  private scroller = el('div', 'scrollview')
  private boxes: HTMLElement[] = []
  private images: HTMLImageElement[] = []
  private nearby = new Set<number>()
  private current: number
  private ticking = false

  constructor(
    root: HTMLElement,
    private o: ViewOptions,
  ) {
    this.current = o.start
    for (let i = 0; i < o.pageCount; i++) {
      const box = el('div', 'sv-page')
      box.dataset.index = String(i)
      const img = el('img')
      img.alt = `หน้า ${i + 1}`
      img.decoding = 'async'
      box.append(img)
      this.boxes.push(box)
      this.images.push(img)
    }
    this.scroller.append(...this.boxes)
    root.append(this.scroller)

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.index)
          if (entry.isIntersecting) this.nearby.add(index)
          else this.nearby.delete(index)
        }
        this.requestImages()
      },
      { root: this.scroller, rootMargin: '150% 0px' },
    )
    for (const box of this.boxes) observer.observe(box)

    this.scroller.addEventListener('scroll', () => this.onScroll(), { passive: true })
    new ResizeObserver(() => this.requestImages()).observe(this.scroller)

    o.renderer.onImage = (index, url) => this.setImage(index, url)
    o.renderer.onEvict = (index) => {
      this.images[index]?.removeAttribute('src')
      this.boxes[index]?.classList.remove('is-loaded')
    }
    o.renderer.onError = (index) => this.boxes[index]?.classList.add('is-loaded')

    requestAnimationFrame(() => {
      this.boxes[this.current]?.scrollIntoView({ block: 'start' })
      this.requestImages()
      o.onChange()
    })
  }

  visible() {
    return [this.current]
  }

  pageSize() {
    const box = this.boxes[0]
    return { width: box.clientWidth, height: box.clientHeight }
  }

  next(instant = false) {
    this.goTo(this.current + 1, instant)
  }

  prev(instant = false) {
    this.goTo(this.current - 1, instant)
  }

  goTo(index: number, instant = false) {
    index = clamp(index, 0, this.o.pageCount - 1)
    this.boxes[index].scrollIntoView({ block: 'start', behavior: instant || this.o.reducedMotion ? 'auto' : 'smooth' })
    this.setCurrent(index)
  }

  setInteractive() {}

  cancelTouch() {}

  ready() {
    return this.o.renderer.whenReady([this.current])
  }

  private setCurrent(index: number) {
    if (index === this.current) return
    this.current = index
    this.requestImages()
    this.o.onChange()
  }

  private onScroll() {
    if (this.ticking) return
    this.ticking = true
    requestAnimationFrame(() => {
      this.ticking = false
      // the page crossing a line 40% down the screen is the one being read
      const line = this.scroller.scrollTop + this.scroller.clientHeight * 0.4
      let index = 0
      while (index < this.boxes.length - 1 && this.boxes[index + 1].offsetTop <= line) index++
      this.setCurrent(index)
    })
  }

  private requestImages() {
    const width = Math.ceil((this.boxes[0].clientWidth * pixelRatio()) / 32) * 32
    if (!width) return
    const order = [this.current, ...[...this.nearby].sort((a, b) => Math.abs(a - this.current) - Math.abs(b - this.current))]
    const unique = [...new Set(order)]
    for (const index of unique) {
      const url = this.o.renderer.image(index)
      if (url) this.setImage(index, url)
    }
    this.o.renderer.want(unique.map((index) => ({ index, width })))
  }

  private setImage(index: number, url: string) {
    const img = this.images[index]
    if (!img || img.getAttribute('src') === url) return
    img.src = url
    img.onload = () => this.boxes[index].classList.add('is-loaded')
  }
}
