import { colors, icons, validBadge, validSwatch, type Profile } from './shared'

const colorNames = ['蓝', '粉', '紫', '绿', '橙', '灰']

// The preview and the save path intentionally parse the same three display fields.
// Never accept IDs, browser data or start URLs from a spreadsheet.
export function previewProfiles(text: string, profiles: Profile[]) {
  if (typeof text !== 'string') throw Error('请粘贴环境清单')
  const existing = new Map(profiles.map(p => [p.name, p]))
  const seen = new Map<string, number>()
  const rows: {line:number; name:string; icon:string; color:string; error:string}[] = []
  let first = true
  for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
    if (!line.trim()) continue
    const cells = line.split(line.includes('\t') ? '\t' : /[,，]/).map(cell => cell.trim())
    const [name, short = '', swatch = ''] = cells
    const header = first && /^(环境名|环境名称)$/.test(name) && cells.length <= 3 &&
      (!short || short === '简称') && (!swatch || swatch === '颜色')
    first = false
    if (header) continue

    const i = profiles.length + rows.length
    const firstChar = Array.from(name)[0] || ''
    const icon = short || (validBadge(firstChar) ? firstChar : icons[i % icons.length])
    const color = !swatch ? colors[i % colors.length] :
      colors[colorNames.indexOf(swatch.replace(/色$/, ''))] || swatch.toLowerCase()
    const old = existing.get(name)
    const earlier = seen.get(name)
    let error = ''
    if (cells.length > 3) error = '仅支持三列'
    else if (!name || name.length > 24 || /[\u0000-\u001f]/.test(name)) error = '名称限 1–24 字'
    else if (old) error = old.archived ? '已归档同名环境' : '已有同名环境'
    else if (earlier) error = '与第 ' + earlier + ' 行重名'
    else if (!validBadge(icon)) error = '简称限 1–2 个汉字、字母或数字'
    else if (!validSwatch(color)) error = '颜色无效'
    if (!earlier) seen.set(name, index + 1)
    rows.push({ line: index + 1, name, icon, color, error })
  }
  return rows
}
