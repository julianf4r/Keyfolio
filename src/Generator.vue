<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watchEffect } from 'vue'
import { RefreshCw, Check, Copy } from '@lucide/vue'
import { generate, classes, minPasswordLength as min, maxPasswordLength as max } from './model'
import { copy, message } from './ui'
const props = defineProps<{ standalone?: boolean }>()
defineEmits<{ use: [password: string] }>()
const panel = useTemplateRef('panel')
onMounted(() => {
  if (!props.standalone) panel.value?.scrollIntoView({ block: 'nearest' })
})
const length = ref(20)
const sliderLength = computed({
  get: () => Math.min(max, Math.max(min, Math.round(length.value))),
  set: (value: number) => (length.value = value),
})
const progress = computed(() => ((sliderLength.value - min) / (max - min)) * 100 + '%')
const enabled = ref([true, true, true, true])
const clear = ref(true)
const password = ref('')
function roll() {
  password.value = generate(length.value, enabled.value, clear.value)
}
watchEffect(roll)
</script>
<template>
  <div class="generator stack" ref="panel">
    <div class="row">
      <code class="grow">{{ password || `请选择字符类型及 ${min}–${max} 位长度` }}</code>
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
      长度
      <input
        type="range"
        aria-label="密码长度"
        :min="min"
        :max="max"
        v-model.number="sliderLength"
        :style="{ '--progress': progress }"
      />
      <!-- Keep generator constraints separate from the account form. -->
      <input
        form=""
        @keydown.enter.prevent
        aria-label="输入密码长度"
        type="number"
        :min="min"
        :max="max"
        v-model.number="length"
      />
    </div>
    <div class="choices">
      <label v-for="([name], i) in classes" :key="name">
        <input type="checkbox" v-model="enabled[i]" /><Check aria-hidden="true" />{{ name }}
      </label>
      <label><input type="checkbox" v-model="clear" /><Check aria-hidden="true" />排除易混淆字符</label>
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
