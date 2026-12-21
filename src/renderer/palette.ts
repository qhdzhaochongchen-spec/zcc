import { ref } from 'vue'

export const palettes = { white: '经典白', blue: '深海蓝 · 柔奶白', pink: '甜酷粉 · 炭黑' } as const
type Palette = keyof typeof palettes
const storageKey = 'bole:palette'
export const palette = ref<Palette>('white')

function display(value: string | null) {
  palette.value = value === 'pink' || value === 'blue' ? value : 'white'
  document.documentElement.dataset.palette = palette.value
}

// The native shell and the floating window share one local WebView2 origin.
export function initPalette() {
  try { display(localStorage.getItem(storageKey)) } catch { display(null) }
  window.addEventListener('storage', event => {
    if (event.storageArea === localStorage && (event.key === storageKey || event.key === null)) display(event.newValue)
  })
}

export function choosePalette(value: Palette) {
  display(value)
  try { localStorage.setItem(storageKey, value) } catch { /* Still usable in this window. */ }
}
