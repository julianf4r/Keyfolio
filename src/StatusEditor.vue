<script setup lang="ts">
import Choice from './Choice.vue'
import DatePicker from './DatePicker.vue'
import { computed, onMounted, ref } from 'vue'
import { Trash2 } from '@lucide/vue'
import {
  clone,
  day,
  statusConfig,
  statusOptions,
  statusNoteField,
  type Account,
  type Status,
  type StatusTarget,
} from './model'
import Modal from './Modal.vue'
import { readField } from './ui'
const props = defineProps<{
  account: Account
  target: StatusTarget
  names: string[]
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; submit: [value: Account] }>()
const kind = typeof props.target === 'string' ? props.target : undefined
const current =
  typeof props.target === 'number' ? props.account.statuses[props.target] : props.account[props.target]
const label = kind ? statusConfig[kind].label : '状态'
const options = kind ? statusOptions(kind) : []
const title = kind ? (current ? '编辑' : '设置') + label : current ? '编辑状态' : '添加状态'
const original: Status = {
  name: current?.name ?? '',
  note: '',
  changed: current?.changed ?? day(),
  expires: current?.expires ?? '',
}
const entry = ref(clone(original))
const allowExpiry = computed(
  () => !kind || (kind === 'distributionStatus' && entry.value.name === '等待处理'),
)
function changeValue(name: string) {
  if (entry.value.name === name) return
  entry.value.name = name
  if (current) entry.value.changed = name === original.name ? original.changed : day()
}
const loading = ref(!!current)
const loadError = ref('')
async function loadNote() {
  loading.value = true
  loadError.value = ''
  try {
    original.note = entry.value.note = await readField(props.account, statusNoteField(props.target))
  } catch (e) {
    loadError.value = String(e)
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  if (current) loadNote()
})
const dirty = computed(() =>
  (['name', 'note', 'changed', 'expires'] as const).some((key) => entry.value[key] !== original[key]),
)
const names = computed(() => props.names.map((name) => [name, name] as const))
const removing = ref(false)
const canSave = computed(
  () =>
    !props.busy && !loading.value && !loadError.value && (removing.value || !!entry.value.name.trim()),
)
function save() {
  if (!canSave.value) return
  emit('submit', {
    ...props.account,
    statusChange: {
      target: kind,
      index: typeof props.target === 'number' && props.target >= 0 ? props.target : null,
      value: removing.value
        ? null
        : { ...entry.value, expires: allowExpiry.value ? entry.value.expires : '' },
    },
  })
}
</script>
<template>
  <Modal
    v-slot="{ requestClose }"
    small
    :dirty="dirty"
    :title="removing ? '移除' + label : title"
    :busy="busy"
    @close="$emit('close')"
  >
    <form class="modal-form" @submit.prevent="save">
      <div v-if="loadError" class="scroll stack">
        <p class="error">{{ loadError }}</p>
        <button type="button" @click="loadNote">重试</button>
      </div>
      <fieldset v-else class="scroll stack" :disabled="busy || loading">
        <p v-if="removing">确定移除「{{ current?.name }}」及其备注？</p>
        <template v-else>
          <label v-if="kind"
            >{{ label }}
            <Choice
              :label="label"
              :model-value="entry.name"
              :options="options"
              @update:model-value="changeValue"
            >
              <span v-if="!entry.name" class="muted">请选择{{ label }}</span>
            </Choice>
          </label>
          <label v-else
            >状态名称<Choice
              label="状态名称"
              editable
              v-model="entry.name"
              :options="names"
              placeholder="如 待验证、临时受限"
          /></label>
          <label>状态备注<textarea rows="3" v-model="entry.note"></textarea></label>
          <div :class="{ two: allowExpiry }">
            <label
              >更改日期<DatePicker label="更改日期" required v-model="entry.changed" :max="day()"
            /></label>
            <label v-if="allowExpiry"
              >到期日期（可选）<DatePicker label="到期日期" v-model="entry.expires" :min="entry.changed"
            /></label>
          </div>
        </template>
        <p class="error" v-if="error" role="alert">{{ error }}</p>
      </fieldset>
      <footer>
        <button
          class="danger-text"
          type="button"
          v-if="current && !removing && !loadError && !loading"
          :disabled="busy"
          @click="removing = true"
        >
          <Trash2 />移除
        </button>
        <button
          type="button"
          class="end"
          :disabled="busy"
          @click="removing ? (removing = false) : requestClose()"
        >
          取消
        </button>
        <button :class="removing ? 'danger' : 'primary'" :disabled="!canSave">
          {{ removing ? '确认移除' : '保存状态' }}
        </button>
      </footer>
    </form>
  </Modal>
</template>
