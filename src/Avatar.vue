<script setup lang="ts">
import { computed } from 'vue'
import { AtSign, Globe2, Mail } from '@lucide/vue'
import { iconUrls, serviceIcon } from './services'

const props = defineProps<{ icon: string; name: string; kind?: string }>()
const preset = computed(() => props.icon || serviceIcon(props.name))
const image = computed(() =>
  props.icon.startsWith('data:image/png;base64,') ? props.icon : iconUrls.get(preset.value),
)
const colors: Record<string, string> = {
  'QQ 邮箱': '#ef9e25',
  网易邮箱: '#d74444',
}
</script>
<template>
  <span
    class="avatar"
    :class="{ fallback: !image }"
    :style="{ background: colors[preset] }"
    aria-hidden="true"
  >
    <img v-if="image" :src="image" :class="{ 'microsoft-logo': preset === 'Microsoft' }" alt="" />
    <AtSign v-else-if="preset === '网易邮箱'" />
    <Mail v-else-if="kind === 'email' || preset === 'QQ 邮箱'" />
    <Globe2 v-else />
  </span>
</template>
