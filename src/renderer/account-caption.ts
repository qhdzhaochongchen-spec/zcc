import type { LivePage } from '../shared'

export function shortCaption(page: LivePage): string {
  return page.shortName?.trim() || page.name.match(/投放|大屏|素材|计划|订单|报表|余额|复盘/)?.[0]
    || Array.from(page.name.trim()).slice(0, 2).join('')
}
