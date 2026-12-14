<script setup lang="ts">
import Choice from './Choice.vue'
import DatePicker from './DatePicker.vue'
import { computed, ref } from 'vue'
import { Trash2 } from '@lucide/vue'
import { clone, day, type Account } from './model'
import Modal from './Modal.vue'
const props = defineProps<{
  account: Account
  index: number
  names: string[]
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; submit: [value: Account] }>()
const original = props.account.statuses[props.index] ?? {
  name: '',
  note: '',
  changed: day(),
  expires: '',
}
const entry = ref(clone(original))
const dirty = computed(() =>
  (['name', 'note', 'changed', 'expires'] as const).some((key) => entry.value[key] !== original[key]),
)
const names = computed(() => props.names.map((name) => [name, name] as const))
const removing = ref(false)
function save() {
  if (props.busy) return
  const copy = clone(props.account)
  if (removing.value) copy.statuses.splice(props.index, 1)
  else if (props.index < 0) copy.statuses.push(entry.value)
  else copy.statuses[props.index] = entry.value
  emit('submit', copy)
}
</script>
<template>
  <Modal
    v-slot="{ requestClose }"
    small
    :dirty="dirty"
    :title="removing ? '移除状态' : index < 0 ? '添加状态' : '编辑状态'"
    :busy="busy"
    @close="$emit('close')"
  >
    <form class="modal-form" @submit.prevent="save">
      <fieldset class="scroll stack" :disabled="busy">
        <p v-if="removing">确定移除「{{ account.statuses[index].name }}」及其备注？</p>
        <template v-else>
          <label
            >状态名称<Choice
              label="状态名称"
              editable
              v-model="entry.name"
              :options="names"
              placeholder="如 待验证、临时受限"
          /></label>
          <label>状态备注<textarea rows="3" v-model="entry.note"></textarea></label>
          <div class="two">
            <label
              >更改日期<DatePicker label="更改日期" required v-model="entry.changed" :max="day()"
            /></label>
            <label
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
          v-if="index >= 0 && !removing"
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
        <button :class="removing ? 'danger' : 'primary'" :disabled="busy">
          {{ removing ? '确认移除' : '保存状态' }}
        </button>
      </footer>
    </form>
  </Modal>
</template>
