<script setup lang="ts">
import { computed } from 'vue'
import {
  Mail,
  Camera,
  Cloud,
  Send,
  Gamepad2,
  GitBranch,
  Globe2,
  AtSign,
  Shield,
  Apple,
} from '@lucide/vue'
import { serviceIcon } from './ui'
const props = defineProps<{ icon: string; name: string; kind?: string }>()
const preset = computed(() => props.icon || serviceIcon(props.name))
const colors: Record<string, string> = {
  Gmail: '#fff',
  Outlook: '#0d72d4',
  iCloud: '#3d9bfa',
  'QQ 邮箱': '#ef9e25',
  网易邮箱: '#d74444',
  'Proton Mail': '#7857de',
  Facebook: '#1877f2',
  Instagram: 'linear-gradient(35deg,#f5aa38,#e33369,#7935cc)',
  X: '#18191b',
  GitHub: '#272932',
  Telegram: '#299fdb',
  LinkedIn: '#0966b9',
  Google: '#fff',
  Microsoft: '#fff',
  Apple: '#343638',
  Discord: '#6466e9',
}
const symbols: Record<string, string> = { Facebook: 'f', X: '𝕏', LinkedIn: 'in' }
</script>
<template>
  <span class="avatar" :style="{ background: colors[preset] }" aria-hidden="true">
    <img v-if="icon.startsWith('data:image/png;base64,')" :src="icon" alt="" />
    <svg v-else-if="preset === 'Gmail'" viewBox="0 0 32 32" fill="none" stroke-width="5.5">
      <path stroke="#4285f4" d="M4 9V27" />
      <path stroke="#34a853" d="M28 9V27" />
      <path stroke="#ea4335" d="m3 7 13 10L29 7" />
      <path stroke="#c5221f" d="M4 6v6" />
      <path stroke="#fbbc04" d="M28 6v6" />
    </svg>
    <svg v-else-if="preset === 'Microsoft'" viewBox="0 0 22 22">
      <rect width="10" height="10" fill="#f25022" />
      <rect x="12" width="10" height="10" fill="#7fba00" />
      <rect y="12" width="10" height="10" fill="#00a4ef" />
      <rect x="12" y="12" width="10" height="10" fill="#ffb900" />
    </svg>
    <strong v-else-if="preset === 'Google'" style="color: #4285f4">G</strong>
    <strong v-else-if="symbols[preset]">{{ symbols[preset] }}</strong>
    <Camera v-else-if="preset === 'Instagram'" /><Cloud v-else-if="preset === 'iCloud'" />
    <Send v-else-if="preset === 'Telegram'" /><Gamepad2 v-else-if="preset === 'Discord'" />
    <GitBranch v-else-if="preset === 'GitHub'" /><Apple v-else-if="preset === 'Apple'" />
    <Shield v-else-if="preset === 'Proton Mail'" /><AtSign v-else-if="preset === '网易邮箱'" />
    <Mail v-else-if="kind === 'email' || preset === 'Outlook' || preset === 'QQ 邮箱'" />
    <Globe2 v-else />
  </span>
</template>
