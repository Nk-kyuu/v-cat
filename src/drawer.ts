import { byId, el } from './dom'
import type { PDFDocumentProxy } from './pdf'
import type { PageRenderer } from './renderer'

interface OutlineItem {
  title: string
  dest: string | unknown[] | null
  url: string | null
  items: OutlineItem[]
}

export interface DrawerOptions {
  pageCount: number
  cover: boolean
  renderer: PageRenderer
  onSelect: (index: number) => void
  onToggle: (open: boolean) => void
}

/** Side panel with a thumbnail of every page (laid out in spreads) and the PDF's bookmarks, if any. */
export class Drawer {
  private dialog = byId<HTMLDialogElement>('drawer')
  private body = byId('drawer-body')
  private list = byId<HTMLOListElement>('thumbs')
  private outline = byId('outline')
  private tabs = byId('drawer-tabs')
  private buttons: HTMLButtonElement[] = []
  private images: HTMLImageElement[] = []
  private inView = new Set<number>()

  constructor(private o: DrawerOptions) {
    this.list.classList.toggle('has-cover', o.cover)
    for (let i = 0; i < o.pageCount; i++) {
      const item = el('li')
      const button = el('button', 'thumb')
      button.type = 'button'
      button.dataset.index = String(i)
      button.setAttribute('aria-label', `ไปที่หน้า ${i + 1}`)
      const frame = el('span', 'thumb__frame')
      const img = el('img')
      img.alt = ''
      img.decoding = 'async'
      img.addEventListener('load', () => img.classList.add('is-loaded'))
      frame.append(img)
      const number = el('span', 'thumb__num')
      number.textContent = String(i + 1)
      button.append(frame, number)
      item.append(button)
      this.list.append(item)
      this.buttons.push(button)
      this.images.push(img)
    }

    this.list.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLButtonElement>('.thumb')
      if (button) this.select(Number(button.dataset.index))
    })

    // render thumbnails only while they are (nearly) visible in the open panel
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.index)
          if (entry.isIntersecting) this.inView.add(index)
          else this.inView.delete(index)
        }
        this.requestThumbs()
      },
      { root: this.body, rootMargin: '400px 0px' },
    )
    for (const button of this.buttons) observer.observe(button)
    o.renderer.onThumb = (index, url) => {
      if (this.images[index]) this.images[index].src = url
    }

    this.dialog.addEventListener('click', (e) => {
      // a click on the backdrop lands on the <dialog> itself
      if (e.target === this.dialog || (e.target as HTMLElement).closest('[data-close]')) this.close()
    })
    this.dialog.addEventListener('close', () => {
      this.o.renderer.wantThumbs([])
      this.o.onToggle(false)
    })

    this.tabs.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="tab"]')
      if (tab) this.showTab(tab.id === 'tab-outline')
    })
    this.tabs.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const outline = byId('tab-outline').getAttribute('aria-selected') !== 'true'
        this.showTab(outline)
        byId(outline ? 'tab-outline' : 'tab-pages').focus()
      }
    })
  }

  get isOpen() {
    return this.dialog.open
  }

  open() {
    if (this.dialog.open) return
    this.dialog.showModal()
    this.o.onToggle(true)
    const current = this.buttons.find((b) => b.getAttribute('aria-current') === 'true')
    current?.scrollIntoView({ block: 'center' })
    this.requestThumbs()
  }

  close() {
    if (this.dialog.open) this.dialog.close()
  }

  setCurrent(pages: number[]) {
    this.buttons.forEach((button, i) => {
      if (pages.includes(i)) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    })
  }

  /** Adds a "สารบัญ" (contents) tab when the PDF has bookmarks. */
  async loadOutline(pdf: PDFDocumentProxy) {
    const outline = (await pdf.getOutline().catch(() => null)) as OutlineItem[] | null
    if (!outline?.length) return

    const toIndex = async (dest: OutlineItem['dest']): Promise<number | null> => {
      try {
        const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
        const target = Array.isArray(explicit) ? explicit[0] : null
        if (Number.isInteger(target)) return target as number
        if (target && typeof target === 'object') return await pdf.getPageIndex(target as Parameters<typeof pdf.getPageIndex>[0])
      } catch {
        // broken bookmark: shown disabled
      }
      return null
    }

    const build = async (items: OutlineItem[]): Promise<HTMLUListElement> => {
      const ul = el('ul')
      for (const item of items) {
        const li = el('li')
        if (item.url) {
          const link = el('a')
          link.href = item.url
          link.target = '_blank'
          link.rel = 'noopener'
          link.textContent = item.title
          li.append(link)
        } else {
          const button = el('button')
          button.type = 'button'
          const index = await toIndex(item.dest)
          const title = el('span')
          title.textContent = item.title
          button.append(title)
          if (index === null) {
            button.disabled = true
          } else {
            const pg = el('span', 'pg')
            pg.textContent = String(index + 1)
            button.append(pg)
            button.addEventListener('click', () => this.select(index))
          }
          li.append(button)
        }
        if (item.items?.length) li.append(await build(item.items))
        ul.append(li)
      }
      return ul
    }

    this.outline.replaceChildren(await build(outline))
    this.tabs.hidden = false
  }

  private showTab(outline: boolean) {
    byId('tab-pages').setAttribute('aria-selected', String(!outline))
    byId('tab-outline').setAttribute('aria-selected', String(outline))
    byId('tab-pages').tabIndex = outline ? -1 : 0
    byId('tab-outline').tabIndex = outline ? 0 : -1
    this.list.hidden = outline
    this.outline.hidden = !outline
    this.body.scrollTop = 0
  }

  private select(index: number) {
    this.close()
    this.o.onSelect(index)
  }

  private requestThumbs() {
    if (!this.dialog.open) return
    this.o.renderer.wantThumbs([...this.inView].sort((a, b) => a - b))
  }
}
