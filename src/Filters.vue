<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from './Modal.vue'
import Choice from './Choice.vue'
import DatePicker from './DatePicker.vue'
import { filters, fixedStatuses, statusConfig, statusOptions, type Summary } from './model'
const props = defineProps<{ model: ReturnType<typeof filters>; names: string[]; emails: Summary[] }>()
defineEmits<{ close: []; apply: [value: ReturnType<typeof filters>] }>()
const f = ref({ ...props.model })
const fixedFilters = fixedStatuses.map((kind) => ({
  kind,
  label: statusConfig[kind].label,
  options: [['', '不限'], ['-', '未设置'], ...statusOptions(kind)] as const,
}))
const statuses = computed(() => {
  const names = new Set(props.names)
  // The last account with the selected status may have just left the results.
  if (props.model.status.startsWith('+')) names.add(props.model.status.slice(1))
  return [
    ['', '所有状态'],
    ['-', '无状态'],
    ...Array.from(names, (name) => ['+' + name, name] as const),
  ] as const
})
const parents = computed(
  () =>
    [
      ['', '不限'],
      ['none', '未关联邮箱'],
      ...props.emails.map((a) => [a.id, a.name + ' · ' + a.login] as const),
    ] as const,
)
const expiry = [
  ['', '不限'],
  ['due', '已到期'],
  ['future', '未到期'],
  ['none', '无期限'],
] as const
const configured = [
  ['', '不限'],
  ['yes', '已设置'],
  ['no', '未设置'],
] as const
const recovery = [
  ['', '不限'],
  ['phone', '有辅助电话'],
  ['mail', '有辅助邮箱'],
  ['none', '均未设置'],
] as const
watch(
  () => f.value.status,
  (status) => {
    if (status === '-') f.value.expires = ''
  },
)
</script>
<template>
  <Modal title="筛选账号" @close="$emit('close')">
    <form class="modal-form" @submit.prevent="$emit('apply', f)">
      <div class="scroll stack filter-fields">
        <div class="two">
          <label v-for="{ kind, label, options } in fixedFilters" :key="kind">
            {{ label }}<Choice :label="label" v-model="f[kind]" :options="options" />
          </label>
        </div>
        <div class="two">
          <label>当前状态<Choice label="当前状态" v-model="f.status" :options="statuses" /></label>
          <label
            >状态期限<Choice
              label="状态期限"
              v-model="f.expires"
              :options="expiry"
              :disabled="f.status === '-'"
          /></label>
        </div>
        <label
          >平台账号的关联邮箱<Choice label="平台账号的关联邮箱" v-model="f.parent" :options="parents"
        /></label>
        <div class="two">
          <label>TOTP<Choice label="TOTP" v-model="f.otp" :options="configured" /></label>
          <label>备用码<Choice label="备用码" v-model="f.codes" :options="configured" /></label>
        </div>
        <label>辅助信息<Choice label="辅助信息" v-model="f.recovery" :options="recovery" /></label>
        <div class="two">
          <label>添加日期从<DatePicker label="添加日期从" v-model="f.since" :max="f.until" /></label>
          <label>至<DatePicker label="添加日期至" v-model="f.until" :min="f.since" /></label>
        </div>
      </div>
      <footer>
        <button type="button" @click="f = filters()">重置</button>
        <button class="primary end">应用筛选</button>
      </footer>
    </form>
  </Modal>
</template>
