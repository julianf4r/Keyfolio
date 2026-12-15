import { invoke } from '@tauri-apps/api/core'
import { ref, watchEffect } from 'vue'
import type { Account, PrivateField } from './model'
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
// Keep embedded buttons independent and let users select part of a field.
export function isCopyClick(event: MouseEvent) {
  if (event.composedPath().some((node) => node instanceof HTMLButtonElement)) return false
  const selection = window.getSelection()
  return (
    !selection || selection.isCollapsed || !selection.containsNode(event.currentTarget as Node, true)
  )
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

export function readField({ id, revision }: Account, field: PrivateField) {
  return invoke<string>('read_field', { id, revision, field })
}
export async function copyField({ id, revision }: Account, field: PrivateField, label: string) {
  try {
    await invoke('copy_field', { id, revision, field })
    notify(label + '已复制')
  } catch (e) {
    notify(String(e))
  }
}
