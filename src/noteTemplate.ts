import fields from './noteFields.json'

export type NoteTemplate = { id: string; revision: number; name: string; text: string }
export const builtins: NoteTemplate[] = [
  { id: 'codes', revision: 0, name: '仅备用码', text: '{{备用码}}' },
  { id: 'none', revision: 0, name: '不写备注', text: '' },
]
export const customName = '本次自定义'
export const fieldGroups = Object.entries(fields).map(([label, group]) => ({
  label,
  names: Object.keys(group),
}))
const samples = new Map(Object.values(fields).flatMap((group) => Object.entries(group)))

export function previewTemplate(text: string) {
  const [prefix, ...parts] = text.split('{{')
  let preview = prefix
  let error = prefix.includes('}}') ? '占位符缺少左侧双花括号' : ''
  let sensitive = false
  for (const part of parts) {
    const end = part.indexOf('}}')
    if (end < 0 || part.slice(end + 2).includes('}}')) {
      error = '请检查占位符的双花括号是否成对'
      break
    }
    const name = part.slice(0, end).trim()
    if (!samples.has(name)) {
      error = name ? '未知占位符「' + name.slice(0, 30) + '」' : '占位符缺少字段名'
      break
    }
    if (name === '密码' || name === 'TOTP密钥') sensitive = true
    preview += samples.get(name) + part.slice(end + 2)
  }
  return { preview, error, sensitive }
}
