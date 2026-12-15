<script lang="ts">
import {
  KeyRound,
  Package,
  CircleCheck,
  LockKeyhole,
  UserRoundX,
  PackageCheck,
  UserRound,
  Ban,
  Clock3,
  CircleSlash,
  Send,
} from '@lucide/vue'
import { statusConfig, type FixedStatus, type StatusSummary } from './model'

const icons = {
  正常登录: [CircleCheck, 'success'],
  无法登录: [LockKeyhole, 'danger'],
  已注销: [UserRoundX, 'muted'],
  可分发: [PackageCheck, 'blue'],
  自用: [UserRound, 'violet'],
  不可用: [Ban, 'danger'],
  等待处理: [Clock3, 'pending'],
  放弃: [CircleSlash, 'muted'],
  已转交: [Send, 'success'],
} as const
</script>
<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ kind: FixedStatus; status: StatusSummary | null }>()
const mark = computed(() => {
  const name = props.status?.name
  if (name && Object.hasOwn(icons, name)) return icons[name as keyof typeof icons]
  return [props.kind === 'loginStatus' ? KeyRound : Package, 'unset'] as const
})
const label = computed(() => statusConfig[props.kind].label + '：' + (props.status?.name ?? '未设置'))
</script>
<template>
  <span class="status-icon" :class="'tone-' + mark[1]" :title="label" role="img" :aria-label="label">
    <component :is="mark[0]" aria-hidden="true" />
  </span>
</template>
