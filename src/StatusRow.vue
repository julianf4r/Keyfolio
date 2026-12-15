<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, CircleAlert, Copy, Pencil } from '@lucide/vue'
import {
  due,
  statusConfig,
  statusNoteField,
  type Account,
  type StatusSummary,
  type StatusTarget,
} from './model'
import { copy } from './ui'
import NoteIndicator from './NoteIndicator.vue'
import StatusIcon from './StatusIcon.vue'
import Field from './Field.vue'

const props = defineProps<{
  account: Account
  status: StatusSummary
  target: StatusTarget
  today: string
  readOnly: boolean
}>()
defineEmits<{ edit: [] }>()
const expanded = ref(false)
const kind = computed(() => (typeof props.target === 'string' ? props.target : null))
const label = computed(() => (kind.value ? statusConfig[kind.value].label : '状态'))
const expired = computed(() => due(props.status, props.today))
</script>
<template>
  <details class="status-row" @toggle="expanded = ($event.target as HTMLDetailsElement).open">
    <summary>
      <ChevronDown />
      <template v-if="kind">
        <StatusIcon :kind="kind" :status="status" />
        <span class="status-label">{{ label }}</span>
      </template>
      <span class="truncate">{{ status.name }}</span>
      <NoteIndicator v-if="status.hasNote" />
      <span v-if="status.expires" class="end badge" :class="{ warning: expired }">
        <CircleAlert v-if="expired" />{{ status.expires }} {{ expired ? '已到期' : '到期' }}
      </span>
    </summary>
    <div class="row status-actions">
      <button class="link" @click="copy(status.name, label)"><Copy />复制{{ label }}</button>
      <button v-if="!readOnly" class="subtle end" @click="$emit('edit')">
        <Pencil />编辑{{ label }}
      </button>
    </div>
    <Field
      v-if="status.hasNote && expanded"
      label="状态备注"
      :account="account"
      :field="statusNoteField(target)"
    />
    <div class="dates">
      <span
        >更改日期 <time :datetime="status.changed">{{ status.changed }}</time></span
      >
      <span v-if="status.expires"
        >到期日期 <time :datetime="status.expires">{{ status.expires }}</time></span
      >
    </div>
  </details>
</template>
