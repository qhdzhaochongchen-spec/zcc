// Stable entry pages only. Never store a room, session, redirect token or staff identifier.
export const starterSites = [
  {
    name: '直播', icon: '播', color: '#185ec5',
    pages: [
      { name: '巨量百应', url: 'https://buyin.jinritemai.com/dashboard/live/control' },
      { name: '视频号助手', url: 'https://channels.weixin.qq.com/login.html' },
      { name: '快手助手', url: 'https://zs.kwaixiaodian.com/page/helper' },
      { name: '小红书直播助手', url: 'https://redlive.xiaohongshu.com/' },
      { name: '淘宝直播', url: 'https://liveplatform.taobao.com/' },
    ],
    more: [{ name: '快手直播伴侣', url: 'https://live.kuaishou.com/live-partner' }],
  },
  {
    name: '小店', icon: '店', color: '#008173',
    pages: [
      { name: '抖音小店', url: 'https://fxg.jinritemai.com/ffa/ml/home' },
      { name: '微信小店', url: 'https://channels.weixin.qq.com/shop' },
    ],
    more: [
      { name: '抖音电商官网', url: 'https://www.douyinec.com/' },
      { name: '快手小店', url: 'https://www.kwaixiaodian.com/' },
      { name: '小红书千帆', url: 'https://ark.xiaohongshu.com/' },
      { name: '拼多多商家后台', url: 'https://mms.pinduoduo.com/home/' },
    ],
  },
]

export const starterKey = 'bole:starter-profiles:v1'

// Each brand gets its own WebView2 profile. The three tabs within it share that profile.
export const arkBrands = [
  { name: '账号A', color: '#2460ef' },
  { name: '账号B', color: '#e8790a' },
  { name: '账号C', color: '#008771' },
  { name: '账号D', color: '#8350d8' },
  { name: '账号E', color: '#ed3974' },
]
export const arkPages = [
  { name: '投放管理', shortName: '投放', url: 'https://qianchuan.jinritemai.com/uni-prom' },
  { name: '直播大屏', shortName: '大屏', url: 'https://qianchuan.jinritemai.com/board-next' },
  { ...starterSites[1].pages[0], shortName: '抖店' },
]
