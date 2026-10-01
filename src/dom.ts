export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  return node
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`#${id} not found`)
  return node as T
}

/** <svg><use href="#id"></svg> from the sprite in index.html */
export function icon(id: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', `#${id}`)
  svg.append(use)
  return svg
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** "5" or "4–5" (1-based) */
export function pageLabel(pages: number[]): string {
  const first = pages[0] + 1
  const last = pages[pages.length - 1] + 1
  return first === last ? `${first}` : `${first}–${last}`
}

/** Device pixel ratio used for rendering, capped to keep memory in check. */
export function pixelRatio(cap = 2): number {
  return Math.min(window.devicePixelRatio || 1, cap)
}
