<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { RefreshCw, Check, Copy } from '@lucide/vue'
import { generate, classes } from './model'
import { copy, message } from './ui'
defineProps<{ standalone?: boolean }>()
defineEmits<{ use: [password: string] }>()
const length = ref(20)
const enabled = ref([true, true, true, true])
const clear = ref(true)
const password = ref('')
function roll() {
  password.value = generate(length.value, enabled.value, clear.value)
}
watchEffect(roll)
</script>
<template>
  <div class="generator stack">
    <div class="row">
      <code class="grow">{{ password || '请选择字符类型及 8–128 位长度' }}</code>
      <button type="button" class="icon" title="重新生成" @click="roll"><RefreshCw /></button>
      <button
        type="button"
        class="icon"
        title="复制密码"
        :disabled="!password"
        @click="copy(password, '密码')"
      >
        <Copy />
      </button>
    </div>
    <div class="row">
      长度 <input type="range" aria-label="密码长度" min="8" max="128" v-model.number="length" />
      <input aria-label="输入密码长度" type="number" min="8" max="128" v-model.number="length" />
    </div>
    <div class="choices">
      <label v-for="([name], i) in classes" :key="name"
        ><input type="checkbox" v-model="enabled[i]" />{{ name }}</label
      >
      <label><input type="checkbox" v-model="clear" />排除易混淆字符</label>
    </div>
    <div class="row" v-if="message || !standalone">
      <small>{{ message }}</small>
      <button
        v-if="!standalone"
        type="button"
        class="primary end"
        :disabled="!password"
        @click="$emit('use', password)"
      >
        <Check />使用此密码
      </button>
    </div>
  </div>
</template>
