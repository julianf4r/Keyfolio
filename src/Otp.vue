<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Copy } from '@lucide/vue'
import { copy, isCopyClick, notify } from './ui'
const props = defineProps<{ id: string }>()
const code = ref(''),
  left = ref(0),
  period = ref(30),
  error = ref('')
const displayedCode = computed(() => {
  const value = code.value || '······'
  const middle = Math.ceil(value.length / 2)
  return value.slice(0, middle) + ' ' + value.slice(middle)
})
let expires = 0,
  pending = false,
  timer: number
const now = () => Math.floor(Date.now() / 1000)
async function tick() {
  if (pending) return
  if (now() >= expires || expires - now() > period.value) {
    pending = true
    // Swap fast responses in one paint. Never paint an expired code while waiting.
    const frame = requestAnimationFrame(() => {
      code.value = ''
      left.value = 0
    })
    try {
      const result = await invoke<[string, number, number]>('otp', { id: props.id })
      code.value = result[0]
      expires = result[1]
      period.value = result[2]
      error.value = ''
    } catch (e) {
      code.value = ''
      error.value = String(e)
      expires = now() + 5
    } finally {
      cancelAnimationFrame(frame)
      pending = false
    }
  }
  left.value = Math.max(0, expires - now())
}
async function copyOtp() {
  try {
    const [fresh] = await invoke<[string, number, number]>('otp', { id: props.id })
    await copy(fresh, '验证码')
  } catch (e) {
    notify(String(e))
  }
}
onMounted(() => {
  tick()
  timer = window.setInterval(tick, 250)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="field otp" :class="{ copyable: code }" @click="code && isCopyClick($event) && copyOtp()">
    <div class="grow">
      <small>动态验证码</small>
      <div class="error" v-if="error">{{ error }}</div>
      <strong v-else :aria-busy="!code">{{ displayedCode }}</strong>
    </div>
    <span class="countdown" :style="{ '--remaining': (code ? left / period : 0) * 360 + 'deg' }">{{
      code ? left : '–'
    }}</span>
    <button class="icon" title="复制验证码" :disabled="!code" @click="copyOtp"><Copy /></button>
  </div>
</template>
