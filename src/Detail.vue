<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pencil, Trash2, Plus, ChevronDown, ChevronRight, Copy, Link2, Tags } from '@lucide/vue'
import {
  dateTime,
  fixedStatuses,
  statusConfig,
  type StatusTarget,
  type Account,
  type Summary,
} from './model'
import { copy, isCopyClick } from './ui'
import { serviceName } from './services'
import Avatar from './Avatar.vue'
import Field from './Field.vue'
import Otp from './Otp.vue'
import NoteIndicator from './NoteIndicator.vue'
import StatusRow from './StatusRow.vue'
import StatusIcon from './StatusIcon.vue'
const props = defineProps<{ account: Account; linked: Summary[]; today: string; readOnly: boolean }>()
defineEmits<{ edit: []; remove: []; status: [target: StatusTarget]; go: [id: string]; child: [] }>()
const email = computed(() => props.account.kind === 'email')
const more = computed(() => {
  const a = props.account
  return a.hasTotp || a.hasCodes || a.hasPhone || a.hasRecovery || a.hasNotes
})
const expanded = ref(false)
</script>
<template>
  <article class="detail scroll">
    <header class="row">
      <Avatar :icon="account.icon" :name="account.name" :kind="account.kind" />
      <div class="grow">
        <div class="row name-title copyable" @click="isCopyClick($event) && copy(account.name, '名称')">
          <h2>{{ account.name }}</h2>
          <button class="icon" title="复制名称" @click="copy(account.name, '名称')"><Copy /></button>
        </div>
        <small class="truncate" :title="serviceName(account) || '服务类型未设置'"
          >{{ email ? '邮箱账号' : '平台账号' }} · {{ serviceName(account) || '服务类型未设置' }}</small
        >
      </div>
      <button v-if="!readOnly" class="subtle" @click="$emit('edit')"><Pencil />编辑</button>
      <button v-if="!readOnly" class="icon danger-text" title="删除账号" @click="$emit('remove')">
        <Trash2 />
      </button>
    </header>
    <section class="card">
      <Field :label="email ? '邮箱地址' : '账号名'" :value="account.login" />
      <Field v-if="account.hasPassword" label="密码" :account="account" field="password" secret />
      <Otp v-if="account.hasTotp" :id="account.id" />
      <details v-if="more" @toggle="expanded = ($event.target as HTMLDetailsElement).open">
        <summary><ChevronDown />更多信息<NoteIndicator v-if="account.hasNotes" /></summary>
        <template v-if="expanded">
          <Field v-if="account.hasTotp" label="TOTP 密钥" :account="account" field="totp" secret />
          <Field v-if="account.hasCodes" label="备用码" :account="account" field="codes" secret />
          <Field v-if="account.hasPhone" label="辅助电话" :account="account" field="phone" />
          <Field v-if="account.hasRecovery" label="辅助邮箱" :account="account" field="recovery" />
          <Field v-if="account.hasNotes" label="备注" :account="account" field="notes" />
        </template>
      </details>
    </section>
    <section class="card fixed-statuses">
      <template v-for="kind in fixedStatuses" :key="kind">
        <StatusRow
          v-if="account[kind]"
          :target="kind"
          :account="account"
          :status="account[kind]"
          :today="today"
          :read-only="readOnly"
          @edit="$emit('status', kind)"
        />
        <button
          v-else
          class="empty-status"
          :disabled="readOnly"
          :aria-label="'设置' + statusConfig[kind].label"
          @click="$emit('status', kind)"
        >
          <StatusIcon :kind="kind" :status="null" />
          <span>{{ statusConfig[kind].label }}</span>
          <span class="muted">未设置</span>
          <span v-if="!readOnly" class="end">设置</span>
        </button>
      </template>
    </section>
    <section>
      <div class="row section-title">
        <Tags />
        <h3>当前状态</h3>
        <small>{{ account.statuses.length }}</small>
        <button v-if="!readOnly" class="link end" @click="$emit('status', -1)"><Plus />添加状态</button>
      </div>
      <div v-if="account.statuses.length" class="card">
        <StatusRow
          v-for="(s, i) in account.statuses"
          :key="i"
          class="status"
          :account="account"
          :target="i"
          :status="s"
          :today="today"
          :read-only="readOnly"
          @edit="$emit('status', i)"
        />
      </div>
      <p v-else class="hint">暂无状态</p>
    </section>
    <section v-if="email || linked.length">
      <div class="row section-title">
        <Link2 />
        <h3>{{ email ? '关联平台' : '关联邮箱' }}</h3>
        <small v-if="email">{{ linked.length }}</small>
        <button v-if="email && !readOnly" class="link end" @click="$emit('child')">
          <Plus />添加平台
        </button>
      </div>
      <div v-if="linked.length" class="card">
        <button v-for="item in linked" :key="item.id" class="relation" @click="$emit('go', item.id)">
          <Avatar :icon="item.icon" :name="item.name" :kind="item.kind" />
          <span class="truncate">{{ item.name }}</span
          ><small class="truncate">{{ item.login }}</small
          ><ChevronRight class="end" />
        </button>
      </div>
      <p v-else class="hint">尚未关联平台账号</p>
    </section>
    <div class="dates">
      <span
        >添加日期 <time :datetime="account.created">{{ dateTime(account.created) }}</time></span
      >
      <span
        >更新日期 <time :datetime="account.updated">{{ dateTime(account.updated) }}</time></span
      >
    </div>
  </article>
</template>
