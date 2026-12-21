const modifierBits = { Ctrl: 2, Alt: 1, Shift: 4, Win: 8 }
const virtualKeys = new Map<string, number>(Object.entries({
  Backspace: 8, Tab: 9, Clear: 12, Enter: 13, Pause: 19, CapsLock: 20, Escape: 27,
  Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PrintScreen: 44,
  Insert: 45, Delete: 46, NumpadMultiply: 106, NumpadAdd: 107,
  NumpadSubtract: 109, NumpadDecimal: 110, NumpadDivide: 111, NumLock: 144, ScrollLock: 145,
  Semicolon: 186, Equal: 187, Comma: 188, Minus: 189, Period: 190, Slash: 191,
  Backquote: 192, BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222,
}))
for (const c of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') virtualKeys.set(c, c.charCodeAt(0))
for (let i = 0; i < 10; i++) virtualKeys.set('Numpad' + i, 96 + i)
for (let i = 1; i <= 24; i++) virtualKeys.set('F' + i, 111 + i)
const names = new Map([...virtualKeys.keys()].map(key => [key.toLowerCase(), key]))

export function parseShortcut(input: string) {
  const parts = input.split('+').map(s => s.trim().toLowerCase())
  const key = names.get(parts.pop() || '')
  if (!key) return
  const modifiers = Object.entries(modifierBits).filter(([name]) => parts.includes(name.toLowerCase()))
  if (modifiers.length !== parts.length) return
  return { shortcut: [...modifiers.map(([name]) => name), key].join('+'),
    modifiers: modifiers.reduce((mask, [, bit]) => mask | bit, 0), vk: virtualKeys.get(key)! }
}

export function shortcutFromEvent(e: KeyboardEvent) {
  if (e.isComposing || e.getModifierState('AltGraph')) return
  let key = e.code || e.key
  if (/^(Key[A-Z]|Digit[0-9])$/.test(key)) key = key.slice(-1)
  // With Num Lock off, Windows delivers the navigation virtual key for the same physical keypad key.
  if (/^Numpad(?:[0-9]|Decimal)$/.test(key) && /^(?:Clear|Insert|Delete|Home|End|PageUp|PageDown|Arrow(?:Left|Right|Up|Down))$/.test(e.key)) key = e.key
  if (key === 'NumpadEnter') key = 'Enter'
  return parseShortcut([e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift',
    e.metaKey && 'Win', key].filter(Boolean).join('+'))?.shortcut
}
