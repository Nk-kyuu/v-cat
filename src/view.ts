import type { PageRenderer } from './renderer'

export interface ViewOptions {
  pageCount: number
  /** page width / height */
  ratio: number
  /** first page is a cover shown on its own */
  cover: boolean
  /** page index to open at */
  start: number
  renderer: PageRenderer
  reducedMotion: boolean
  /** visible pages, size or orientation changed */
  onChange: () => void
}

/** A way of presenting the book: the flipbook, or the plain scrolling fallback. */
export interface View {
  /** Page indices currently on screen (one page, or a two-page spread) */
  visible(): number[]
  /** On-screen size of one page in CSS pixels */
  pageSize(): { width: number; height: number }
  next(instant?: boolean): void
  prev(instant?: boolean): void
  goTo(index: number, instant?: boolean): void
  /** Pause hover/drag effects while an overlay covers the book */
  setInteractive(on: boolean): void
  /** Forget a touch that turned into a pinch gesture */
  cancelTouch(): void
  /** Resolves once the first visible pages are drawn */
  ready(): Promise<void>
}
