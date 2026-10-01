import type { PDFDocumentProxy, PDFPageProxy } from './pdf'
import { canvasToBlob, releaseCanvas, renderPage } from './pdf'

export interface Wish {
  index: number
  /** wanted width in device pixels */
  width: number
}

interface PageImage {
  url: string
  width: number
  bytes: number
}

/** Encoded page images kept in memory (~100–400 KB each); the farthest pages are dropped beyond this. */
const MAX_BYTES = 96 * 1024 * 1024

/**
 * Renders PDF pages to images on demand, one at a time, most important first.
 * Pages are never all rendered up front: views say which pages they want (current spread
 * and its neighbours) and the wish list is replaced on every page turn.
 */
export class PageRenderer {
  private pages = new Map<number, Promise<PDFPageProxy>>()
  private images = new Map<number, PageImage>()
  private thumbs = new Map<number, string>()
  private failed = new Set<string>()
  private wishes: Wish[] = []
  private thumbWishes: number[] = []
  private waiters: { indices: number[]; resolve: () => void }[] = []
  private bytes = 0
  private busy = false

  onImage: (index: number, url: string) => void = () => {}
  onEvict: (index: number) => void = () => {}
  onError: (index: number) => void = () => {}
  onThumb: (index: number, url: string) => void = () => {}

  constructor(
    private pdf: PDFDocumentProxy,
    private thumbWidth: number,
  ) {}

  page(index: number): Promise<PDFPageProxy> {
    let page = this.pages.get(index)
    if (!page) {
      page = this.pdf.getPage(index + 1)
      this.pages.set(index, page)
    }
    return page
  }

  image(index: number): string | undefined {
    return this.images.get(index)?.url
  }

  thumb(index: number): string | undefined {
    return this.thumbs.get(index)
  }

  /** Replaces the list of pages the view wants, most important first. */
  want(wishes: Wish[]) {
    this.wishes = wishes
    this.pump()
  }

  wantThumbs(indices: number[]) {
    this.thumbWishes = indices
    this.pump()
  }

  /** Resolves when the given pages have an image (or failed to render). */
  whenReady(indices: number[]): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push({ indices, resolve })
      this.checkWaiters()
    })
  }

  private nextJob(): (() => Promise<void>) | undefined {
    for (const wish of this.wishes) {
      const image = this.images.get(wish.index)
      if ((!image || image.width < wish.width * 0.85) && !this.failed.has(`p${wish.index}`)) {
        return () => this.renderImage(wish)
      }
    }
    for (const index of this.thumbWishes) {
      if (!this.thumbs.has(index) && !this.failed.has(`t${index}`)) return () => this.renderThumb(index)
    }
    return undefined
  }

  private async pump() {
    if (this.busy) return
    this.busy = true
    try {
      for (let job = this.nextJob(); job; job = this.nextJob()) {
        await job()
        this.checkWaiters()
      }
    } finally {
      this.busy = false
    }
  }

  private checkWaiters() {
    this.waiters = this.waiters.filter((waiter) => {
      const done = waiter.indices.every((i) => this.images.has(i) || this.failed.has(`p${i}`))
      if (done) waiter.resolve()
      return !done
    })
  }

  private async renderImage({ index, width }: Wish) {
    const canvas = document.createElement('canvas')
    try {
      const page = await this.page(index)
      await renderPage(page, canvas, width).promise
      const blob = await canvasToBlob(canvas)
      const previous = this.images.get(index)
      const url = URL.createObjectURL(blob)
      this.images.set(index, { url, width, bytes: blob.size })
      this.bytes += blob.size - (previous?.bytes ?? 0)
      this.onImage(index, url)
      if (previous) setTimeout(() => URL.revokeObjectURL(previous.url), 2000)
      this.release(page)
      this.evict()
    } catch (error) {
      console.warn(`[flipbook] page ${index + 1} could not be rendered`, error)
      this.failed.add(`p${index}`)
      this.onError(index)
    } finally {
      releaseCanvas(canvas)
    }
  }

  private async renderThumb(index: number) {
    const canvas = document.createElement('canvas')
    try {
      const page = await this.page(index)
      await renderPage(page, canvas, this.thumbWidth).promise
      const url = URL.createObjectURL(await canvasToBlob(canvas, 0.8))
      this.thumbs.set(index, url)
      this.onThumb(index, url)
      this.release(page)
    } catch (error) {
      console.warn(`[flipbook] thumbnail ${index + 1} could not be rendered`, error)
      this.failed.add(`t${index}`)
    } finally {
      releaseCanvas(canvas)
    }
  }

  /** Lets pdf.js free parsed page data unless the page is on screen or about to be. */
  private release(page: PDFPageProxy) {
    const hot = this.wishes.slice(0, 4).some((wish) => wish.index === page.pageNumber - 1)
    if (!hot) page.cleanup()
  }

  private evict() {
    if (this.bytes <= MAX_BYTES) return
    const wanted = new Set(this.wishes.map((wish) => wish.index))
    const anchor = this.wishes[0]?.index ?? 0
    const victims = [...this.images.keys()]
      .filter((index) => !wanted.has(index))
      .sort((a, b) => Math.abs(b - anchor) - Math.abs(a - anchor))
    for (const index of victims) {
      if (this.bytes <= MAX_BYTES * 0.8) break
      const image = this.images.get(index)!
      this.images.delete(index)
      this.bytes -= image.bytes
      this.onEvict(index)
      URL.revokeObjectURL(image.url)
    }
  }
}
