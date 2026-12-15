<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Eye, EyeOff, Copy } from '@lucide/vue'
import { copy, isCopyClick, copyField, readField, notify } from './ui'
import type { Account, PrivateField } from './model'
const props = defineProps<{
  label: string
  value?: string
  account?: Account
  field?: PrivateField
  secret?: boolean
}>()
const text = ref(props.value ?? '')
const show = ref(false)
const loading = ref(false)
const showCodes = computed(() => props.field === 'codes' && show.value)
let active = true
async function toggle() {
  if (show.value) {
    show.value = false
    text.value = ''
    return
  }
  if (!props.account || !props.field || loading.value) return
  loading.value = true
  try {
    const value = await readField(props.account, props.field)
    if (active) {
      text.value = value
      show.value = true
    }
  } catch (e) {
    if (active) notify(String(e))
  } finally {
    loading.value = false
  }
}
function copyValue(index?: number) {
  if (props.account && props.field) {
    return copyField(props.account, index === undefined ? props.field : { code: index }, props.label)
  }
  return copy(text.value, props.label)
}
onMounted(() => {
  if (props.field && !props.secret) {
    toggle()
  }
})
onBeforeUnmount(() => {
  active = false
  text.value = ''
})
</script>
<template>
  <div
    v-if="text || secret"
    class="field"
    :class="{ copyable: !showCodes }"
    @click="!showCodes && isCopyClick($event) && copyValue()"
  >
    <div class="grow">
      <small>{{ label }}</small>
      <p v-if="secret && !show" class="masked">••••••••••</p>
      <div v-else-if="showCodes" class="codes">
        <button
          v-for="(line, i) in text.split(/\r?\n/).filter((s) => s.trim())"
          :key="i"
          title="复制这条备用码"
          @click="copyValue(i)"
        >
          {{ line }}<Copy />
        </button>
      </div>
      <p v-else :class="{ mono: secret }">{{ text }}</p>
    </div>
    <button
      v-if="secret"
      class="icon"
      :disabled="loading"
      :title="(show ? '隐藏' : '显示') + label"
      @click="toggle"
    >
      <EyeOff v-if="show" /><Eye v-else />
    </button>
    <button class="icon" :title="'复制' + label" @click="copyValue()"><Copy /></button>
  </div>
</template>
