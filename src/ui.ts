import { invoke } from '@tauri-apps/api/core'
import { ref, watchEffect } from 'vue'
export const theme = ref(localStorage.getItem('theme') || 'system')
const system = window.matchMedia('(prefers-color-scheme: dark)')
const systemTheme = ref(system.matches ? 'dark' : 'light')
system.addEventListener('change', (e) => (systemTheme.value = e.matches ? 'dark' : 'light'))
watchEffect(() => {
  document.documentElement.dataset.theme = theme.value === 'system' ? systemTheme.value : theme.value
  localStorage.setItem('theme', theme.value)
})
export const message = ref('')
let timer: number
export function notify(text: string) {
  message.value = text
  window.clearTimeout(timer)
  timer = window.setTimeout(() => (message.value = ''), 2400)
}
export async function copy(text: string, label = '') {
  try {
    await invoke('copy_text', { text })
    notify(label + '已复制')
  } catch (error) {
    notify(String(error))
  }
}
export const pick = (create: boolean) => invoke<string | null>('pick_file', { create })
export const emailServices = ['Gmail', 'Outlook', 'iCloud', 'Proton Mail']
export const platformServices = [
  'Facebook',
  'Instagram',
  'X',
  'GitHub',
  'Telegram',
  'LinkedIn',
  'Google',
  'Microsoft',
  'Apple',
  'Discord',
]
const services = [...emailServices, ...platformServices]
export function serviceIcon(name: string) {
  const text = name.toLowerCase()
  if (text === 'twitter' || text === 'twitter (x)') return 'X'
  return services.find((s) => text === s.toLowerCase() || text.startsWith(s.toLowerCase() + ' ')) || ''
}
