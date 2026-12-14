<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { onMounted, onUnmounted, ref } from 'vue'
import { Copy } from '@lucide/vue'
import { copy, notify } from './ui'
const props = defineProps<{ id: string }>()
const code = ref(''),
  left = ref(0),
  period = ref(30),
  error = ref('')
let expires = 0,
  pending = false,
  timer: number
const now = () => Math.floor(Date.now() / 1000)
async function tick() {
  if (pending) return
  if (now() >= expires || expires - now() > period.value) {
    pending = true
    code.value = ''
    try {
      const result = await invoke<[string, number, number]>('otp', { id: props.id })
      code.value = result[0]
      expires = result[1]
      period.value = result[2]
      error.value = ''
    } catch (e) {
      error.value = String(e)
      expires = now() + 5
    } finally {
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
  <div class="field otp">
    <div class="grow">
      <small>动态验证码</small>
      <div class="error" v-if="error">{{ error }}</div>
      <strong v-else
        >{{ code.slice(0, Math.ceil(code.length / 2)) }}
        {{ code.slice(Math.ceil(code.length / 2)) }}</strong
      >
    </div>
    <span v-if="code" class="countdown" :style="{ '--remaining': (left / period) * 360 + 'deg' }">{{
      left
    }}</span>
    <button class="icon" title="复制验证码" :disabled="!code" @click="copyOtp"><Copy /></button>
  </div>
</template>
