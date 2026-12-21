import { colors, icons, type LiveGroup, type LivePage, type State, type Profile } from '../shared'
import { pageLoadIssue } from './page-load-status'

export function blankProfile(index: number, name = ''): Profile {
  return { id: '', name, group: '', start: '', archived: false,
    color: colors[index % colors.length], icon: icons[index % icons.length] }
}

export function duplicateProfile(profiles: Profile[], name: string, id = '') {
  const found = profiles.find(p => p.id !== id && p.name === name.trim())
  return !found ? '' : found.archived ? '同名环境已归档，请恢复或换个名称' : '环境名称已使用'
}

export function groupPages(state: State, group: LiveGroup) {
  return group.pages.map((page) => {
    const tab = state.tabs.find((t) => t.groupId === group.id && t.slot === page.id && t.profile === page.profile)
    const issue = tab && pageLoadIssue(tab)
    const status = !tab
      ? '未打开'
      : issue === '失败'
        ? '异常'
        : issue === '未加载'
          ? '休眠'
          : issue
            ? issue
            : tab.url !== page.url && tab.url.split('#')[0] !== page.url.split('#')[0]
              ? '已跳转'
              : '已打开'
    return { page, tab, status, profile: state.profiles.find((p) => p.id === page.profile)?.name }
  })
}
export function pageName(url: string, title = '') {
  return ((title === '首页' ? '' : title) || (URL.canParse(url) ? new URL(url).hostname : '')).slice(0, 24)
}
export function samePage(
  a: Pick<LivePage, 'profile' | 'url'>,
  b: Pick<LivePage, 'profile' | 'url'>,
) {
  return a.profile === b.profile && a.url === b.url
}
