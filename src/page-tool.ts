export type PageField = {label: string; type: 'title' | 'after' | 'selector'; value: string}
export type PageTool = {
  apiVersion: 1
  id: string
  name: string
  version: string
  origin: string
  permissions: ('page.read' | 'page.capture')[]
  fields: PageField[]
}

function record(input: unknown, keys: string[], title: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(k => Object.hasOwn(input, k)))
    throw Error(title + '缺少必填项或含不支持的设置')
  return input as Record<string, unknown>
}

function plain(input: unknown, max: number, title: string) {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > max ||
      /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(input))
    throw Error(title + '请填写 1～' + max + ' 字的单行文本')
  return input.trim()
}

function website(value: unknown) {
  // Check the original string too: URL normalizes paths such as /a/.. to a bare origin.
  if (typeof value === 'string' && /^https?:\/\/[^\s\\/?#@*%]+\/?$/i.test(value) &&
      !/:\/?$/.test(value) && URL.canParse(value)) {
    const url = new URL(value)
    if (url.hostname && !url.hostname.includes('*') && !url.hostname.startsWith('.') &&
        !url.hostname.includes('..') && !url.username && !url.password) return url.origin
  }
  throw Error('请指定单一网站，例如 https://example.com，不能含路径、通配符或登录信息')
}

function parseField(input: unknown, index: number): PageField {
  const title = '第 ' + (index + 1) + ' 项'
  const row = record(input, ['label', 'type', 'value'], title)
  const label = plain(row.label, 20, title + '名称')
  const type = row.type
  if (type === 'title') {
    if (row.value !== '') throw Error(title + '读取网页标题时，请将 value 留为空字符串')
    return {label, type, value: ''}
  }
  if (type !== 'after' && type !== 'selector') throw Error(title + '的读取方式不受支持')
  const value = plain(row.value, 100, title + '读取条件')
  if (type === 'selector' && !/^[.#]?[A-Za-z_][A-Za-z0-9_-]*(?: [.#]?[A-Za-z_][A-Za-z0-9_-]*){0,5}$/.test(value))
    throw Error(title + '请选择简单的标签、类名或 ID，最多 6 层，例如 .card .price')
  return {label, type, value}
}

// Only data goes into the runtime. Files cannot supply executable code or binding IDs.
export function parsePageTool(text: string): PageTool {
  const limit = 64 * 1024
  if (text.length > limit || new TextEncoder().encode(text).length > limit)
    throw Error('插件文件不能超过 64 KB')
  let input: unknown
  try { input = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw Error('无法读取插件，请检查 JSON 格式') }
  const data = record(input, ['apiVersion', 'id', 'name', 'version', 'origin', 'permissions', 'fields'], '插件')
  if (data.apiVersion !== 1) throw Error('仅支持第 1 版插件格式')
  const {id, version, permissions, fields} = data
  if (typeof id !== 'string' || !/^[a-z][a-z0-9._-]{0,63}$/.test(id))
    throw Error('插件 ID 须以小写字母开头，最多 64 位，仅限小写字母、数字、点、下划线和短横线')
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version))
    throw Error('插件版本应为三段数字，例如 1.0.0')
  const name = plain(data.name, 24, '插件名称')
  const origin = website(data.origin)
  if (!Array.isArray(permissions) || !permissions.length || permissions.length > 2 ||
      permissions.some(p => p !== 'page.read' && p !== 'page.capture') ||
      new Set(permissions).size !== permissions.length) throw Error('只支持读取网页文字和截取当前网页，权限不可重复')
  if (!Array.isArray(fields) || fields.length > 12) throw Error('请提供字段列表，最多可读取 12 项')
  if (permissions.includes('page.read') !== (fields.length > 0))
    throw Error('读取文字至少需要 1 个字段，仅截图时请将字段列表留空')
  return {apiVersion: 1, id, name, version, origin, permissions, fields: fields.map(parseField)}
}
