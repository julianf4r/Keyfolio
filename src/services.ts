import type { Summary } from './model'
import gmail from './assets/services/gmail.jpg'
import outlook from './assets/services/outlook.jpg'
import icloud from './assets/services/icloud.png'
import protonMail from './assets/services/proton-mail.jpg'
import facebook from './assets/services/facebook.jpg'
import instagram from './assets/services/instagram.jpg'
import x from './assets/services/x.jpg'
import github from './assets/services/github.jpg'
import telegram from './assets/services/telegram.jpg'
import linkedin from './assets/services/linkedin.jpg'
import google from './assets/services/google.jpg'
import microsoft from './assets/services/microsoft.svg'
import apple from './assets/services/apple.png'
import discord from './assets/services/discord.jpg'

const emailIcons = { Gmail: gmail, Outlook: outlook, iCloud: icloud, 'Proton Mail': protonMail }
const platformIcons = {
  Facebook: facebook,
  Instagram: instagram,
  X: x,
  GitHub: github,
  Telegram: telegram,
  LinkedIn: linkedin,
  Google: google,
  Microsoft: microsoft,
  Apple: apple,
  Discord: discord,
}
export const emailServices = Object.keys(emailIcons)
export const platformServices = Object.keys(platformIcons)
export const iconUrls = new Map(Object.entries({ ...emailIcons, ...platformIcons }))
export const services = [...emailServices, ...platformServices]
export function serviceIcon(name: string) {
  const text = name.toLowerCase()
  if (text === 'twitter' || text === 'twitter (x)') return 'X'
  return services.find((s) => text === s.toLowerCase() || text.startsWith(s.toLowerCase() + ' ')) || ''
}

// Only infer a service for records that have never been assigned one.
export function serviceName(account: Pick<Summary, 'service' | 'name' | 'icon'>) {
  return (
    account.service ?? (iconUrls.has(account.icon) ? account.icon : serviceIcon(account.name.trim()))
  )
}

type ExportGroup = { name: string; accounts: Pick<Summary, 'id' | 'revision'>[] }

export function exportGroups(accounts: Summary[]) {
  const groups = new Map<string, ExportGroup>()
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'zh-CN')
  for (const account of [...accounts].sort(byName)) {
    const service = serviceName(account) || '未设置'
    const key = service.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      const name = services.find((s) => s.toLowerCase() === key) ?? service
      group = { name, accounts: [] }
      groups.set(key, group)
    }
    group.accounts.push({ id: account.id, revision: account.revision })
  }
  return [...groups.values()].sort(byName)
}
