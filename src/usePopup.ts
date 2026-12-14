import { nextTick, onBeforeUnmount, ref, shallowRef, useId, useTemplateRef } from 'vue'

// Keep the panel inside the active modal, but outside its scrolling form.
export function usePopup(minWidth = 150) {
  const id = useId()
  const anchor = useTemplateRef<HTMLElement>('anchor')
  const panel = useTemplateRef<HTMLElement>('panel')
  const host = shallowRef<HTMLElement>()
  const open = ref(false)
  const observer = new ResizeObserver(position)

  function position() {
    if (!panel.value || !anchor.value) return
    const box = anchor.value.getBoundingClientRect()
    const popup = panel.value
    const margin = 10
    const gap = 6
    const width = Math.min(Math.max(minWidth, box.width), innerWidth - margin * 2)
    popup.style.width = width + 'px'
    const left = Math.max(margin, Math.min(box.left, innerWidth - margin - width))
    const above = box.top - gap - margin
    const below = innerHeight - box.bottom - gap - margin
    const up = below < popup.offsetHeight && above > below
    const top = up ? box.top - gap - popup.offsetHeight : box.bottom + gap
    popup.style.left = left + 'px'
    popup.style.top = Math.max(margin, Math.min(top, innerHeight - margin - popup.offsetHeight)) + 'px'
  }

  function outside(e: Event) {
    const node = e.target as Node
    if (!anchor.value?.contains(node) && !panel.value?.contains(node)) close()
  }
  function scroll(e: Event) {
    if (panel.value?.contains(e.target as Node)) return
    if (e.target instanceof HTMLElement && anchor.value && e.target.contains(anchor.value)) {
      const area = e.target.getBoundingClientRect()
      const rect = anchor.value.getBoundingClientRect()
      if (rect.bottom < area.top || rect.top > area.bottom) return close()
    }
    position()
  }
  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    close(true)
  }
  function close(restore = false) {
    if (!open.value) return
    open.value = false
    observer.disconnect()
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('focusin', outside, true)
    document.removeEventListener('scroll', scroll, true)
    document.removeEventListener('keydown', escape, true)
    window.removeEventListener('resize', position)
    if (restore) anchor.value?.querySelector<HTMLElement>('input,button')?.focus({ preventScroll: true })
  }
  async function show() {
    if (!anchor.value || open.value) return
    host.value = anchor.value.closest('dialog') ?? document.body
    open.value = true
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', scroll, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', position)
    await nextTick()
    if (!open.value || !panel.value || !anchor.value) return
    observer.observe(anchor.value)
    observer.observe(panel.value)
    position()
  }
  onBeforeUnmount(() => close())
  return { id, panel, host, open, show, close }
}
