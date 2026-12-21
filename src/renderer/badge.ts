import { validSwatch } from '../shared'

// Batch creation also accepts very pale colors. Keep the chosen swatch and
// change only the lettering, both on solid badges and on tinted home cards.
export function badgeStyle(color?: string, tinted = false) {
  if (!validSwatch(color)) return {}
  const [r,g,b] = [1,3,5].map(index => {
    const c = parseInt(color.slice(index,index+2),16) / 255
    return c <= .04045 ? c / 12.92 : ((c+.055)/1.055) ** 2.4
  })
  const light = .2126*r + .7152*g + .0722*b > .18
  return { background: tinted ? undefined : color, color: light ? '#101625' : undefined }
}
