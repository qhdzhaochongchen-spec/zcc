import { onBeforeUnmount, ref } from 'vue'
import type { Tab } from '../shared'

export type InsertSide = 'before' | 'after'

// Keep a wide central target, even when many tabs have been compressed.
export function insertSide(event: DragEvent): InsertSide | undefined {
  const {left, width} = (event.currentTarget as Element).getBoundingClientRect()
  const x = event.clientX - left
  if (x < width / 4) return 'before'
  if (x > width * 3 / 4) return 'after'
}

// The pending target is a browser tab, never its URL or its position in the strip.
export function useTabMerge(merge: (source: string, target: string) => void) {
  const pending = ref('')
  const consumed = ref(false)
  let source: Tab | undefined
  let origin: Element | undefined
  let target: Element | undefined
  let timer: number | undefined

  function cancelHover() {
    window.clearTimeout(timer)
    target = timer = undefined
    pending.value = ''
  }

  function end() {
    cancelHover()
    origin = source = undefined
    window.removeEventListener('dragover', checkTarget, true)
    window.removeEventListener('dragend', end)
    window.removeEventListener('drop', end)
    window.removeEventListener('blur', end)
    // A successful merge can replace the original DOM node before the eventual drop.
    // Keep that drag consumed until the next dragstart, even across a re-render.
  }
  onBeforeUnmount(end)

  function checkTarget(event: DragEvent) {
    if (target && !target.contains(event.target as Node)) cancelHover()
  }

  function start(event: DragEvent, tab: Tab) {
    end()
    consumed.value = false
    if (tab.mode !== 'internal' || !/^https?:/.test(tab.url)) return
    source = tab
    origin = event.currentTarget as Element
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
    window.addEventListener('dragover', checkTarget, true)
    window.addEventListener('dragend', end)
    window.addEventListener('drop', end)
    window.addEventListener('blur', end)
  }

  function over(event: DragEvent, tab: Tab, side: InsertSide | undefined) {
    const from = source
    if (side || !from || consumed.value || from.id === tab.id || from.profile !== tab.profile ||
        (from.groupId || '') !== (tab.groupId || '') || tab.mode !== 'internal' || !/^https?:/.test(tab.url)) {
      cancelHover()
      return
    }
    event.preventDefault()
    if (pending.value === tab.id && target === event.currentTarget) return
    cancelHover()
    target = event.currentTarget as Element
    pending.value = tab.id
    timer = window.setTimeout(() => {
      const valid = origin?.isConnected && target?.isConnected
      end()
      if (!valid) return
      consumed.value = true
      merge(from.id, tab.id)
    }, 1000)
  }

  function leave(event: DragEvent, tab: Tab) {
    if (pending.value !== tab.id || target !== event.currentTarget) return
    if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
    cancelHover()
  }

  return { start, over, leave, end, pending, consumed }
}
