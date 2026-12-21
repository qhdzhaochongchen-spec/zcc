export interface ResourceRequest {
  op: 'scan' | 'preview' | 'save' | 'cancel'
  id: string
  profile: string
  url: string
  token?: string
  keys?: string[]
}
export interface ResourceItem {
  key: string
  kind: 'image' | 'video'
  name: string
  width: number
  height: number
  host: string
}
export interface ResourceResult {
  token?: string
  items?: ResourceItem[]
  preview?: string
  files?: {key: string; name: string; error?: string}[]
  folder?: string
  cancelled?: boolean
  limited?: boolean
}
