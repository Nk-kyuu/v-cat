/// <reference types="vite/client" />

/** Short content hash of the PDF, injected at build time (see vite.config.js). */
declare const __PDF_VERSION__: string

interface Window {
  __bookStarted?: boolean
  __bookFail?: () => void
}

interface Document {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

interface HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

/** page-flip (StPageFlip) ships no type declarations — only what this project uses. */
declare module 'page-flip/dist/js/page-flip.module.js' {
  export type FlipCorner = 'top' | 'bottom'
  export type FlippingState = 'user_fold' | 'fold_corner' | 'flipping' | 'read'
  export type Orientation = 'portrait' | 'landscape'

  export interface Point {
    x: number
    y: number
  }

  export interface PageRect {
    left: number
    top: number
    width: number
    height: number
    /** Width of one page */
    pageWidth: number
  }

  export interface FlipSetting {
    startPage: number
    size: 'fixed' | 'stretch'
    width: number
    height: number
    minWidth: number
    maxWidth: number
    minHeight: number
    maxHeight: number
    drawShadow: boolean
    flippingTime: number
    usePortrait: boolean
    startZIndex: number
    autoSize: boolean
    maxShadowOpacity: number
    showCover: boolean
    mobileScrollSupport: boolean
    clickEventForward: boolean
    useMouseEvents: boolean
    swipeDistance: number
    showPageCorners: boolean
    disableFlipByClick: boolean
  }

  export interface WidgetEvent<T> {
    data: T
    object: PageFlip
  }

  export interface PageCollection {
    getCurrentSpreadIndex(): number
    setCurrentSpreadIndex(index: number): void
  }

  export class PageFlip {
    constructor(element: HTMLElement, settings: Partial<FlipSetting>)
    loadFromHTML(items: HTMLElement[]): void
    update(): void
    turnToPage(page: number): void
    getCurrentPageIndex(): number
    getOrientation(): Orientation
    getBoundsRect(): PageRect
    getSettings(): FlipSetting
    getState(): FlippingState
    getPageCollection(): PageCollection
    userStop(pos: Point, isSwipe?: boolean): void
    on(event: 'flip', cb: (e: WidgetEvent<number>) => void): this
    on(event: 'changeOrientation', cb: (e: WidgetEvent<Orientation>) => void): this
    on(event: 'changeState', cb: (e: WidgetEvent<FlippingState>) => void): this
    // Internals used by Flipbook (stable: the package has not changed since 2021)
    getRender(): unknown
    getUI(): unknown
    getFlipController(): unknown
  }
}
