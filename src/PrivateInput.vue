<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Eye, EyeOff } from '@lucide/vue'
import type { Account, EditableField } from './model'
import { readField } from './ui'

const props = defineProps<{
  account: Account
  field: EditableField
  label: string
  saved: boolean
}>()
// Only deliberate edits belong to the parent draft. Previously saved values stay local.
const model = defineModel<string>()
const secret = ['password', 'totp', 'codes'].includes(props.field)
const visible = ref(!secret || (props.field === 'codes' && !props.saved && !model.value))
const original = ref<string>()
const loading = ref(false)
const error = ref('')
const content = computed(() => model.value ?? original.value ?? '')
const masked = computed(() => props.saved && model.value === undefined && !visible.value)
let active = true
async function reveal() {
  if (props.saved && model.value === undefined) {
    loading.value = true
    error.value = ''
    try {
      const value = await readField(props.account, props.field)
      if (!active) return
      original.value = value
    } catch (e) {
      error.value = String(e)
      return
    } finally {
      loading.value = false
    }
  }
  visible.value = true
}
function toggle() {
  if (!visible.value) return reveal()
  original.value = undefined
  visible.value = false
}
function edit(event: Event) {
  const input = event.target as HTMLInputElement | HTMLTextAreaElement
  const value = props.field === 'phone' || props.field === 'recovery' ? input.value.trim() : input.value
  model.value = value === (props.saved ? original.value : '') ? undefined : value
}
onMounted(() => {
  if (!secret) reveal()
})
onBeforeUnmount(() => {
  active = false
  original.value = undefined
})
</script>
<template>
  <div v-if="secret" :class="field === 'codes' && visible ? 'row' : 'input-wrap'">
    <textarea
      v-if="field === 'codes' && visible"
      id="codes"
      :aria-label="label"
      :value="content"
      :disabled="loading"
      spellcheck="false"
      rows="3"
      placeholder="每行一个"
      @input="edit"
    ></textarea>
    <input
      v-else
      :id="field"
      :aria-label="label"
      :type="visible ? 'text' : 'password'"
      :value="field === 'codes' ? '' : content"
      :readonly="field === 'codes' || loading"
      :placeholder="
        masked || (field === 'codes' && content)
          ? '••••••••••'
          : field === 'totp'
            ? 'Base32 或 otpauth://totp/…'
            : ''
      "
      autocomplete="new-password"
      spellcheck="false"
      @input="edit"
    />
    <button
      class="icon"
      type="button"
      :title="(visible ? '隐藏' : '显示') + label"
      :disabled="loading"
      @click="toggle"
    >
      <EyeOff v-if="visible" /><Eye v-else />
    </button>
  </div>
  <textarea
    v-else-if="field === 'notes'"
    :aria-label="label"
    :value="content"
    rows="3"
    :disabled="loading || !!error"
    @input="edit"
  ></textarea>
  <input
    v-else
    :aria-label="label"
    :type="field === 'phone' ? 'tel' : 'email'"
    @invalid="($event.target as HTMLElement).closest('details')!.open = true"
    :value="content"
    :disabled="loading || !!error"
    @input="edit"
  />
  <small v-if="error" class="error" role="alert">{{ error }}</small>
</template>
