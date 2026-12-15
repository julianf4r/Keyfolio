<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Pencil,
  Trash2,
  Plus,
  ChevronDown,
  ChevronRight,
  Copy,
  CircleAlert,
  Link2,
  Tags,
  StickyNote,
} from '@lucide/vue'
import { due, dateTime, type Account, type Summary } from './model'
import { copy, isCopyClick } from './ui'
import Avatar from './Avatar.vue'
import Field from './Field.vue'
import Otp from './Otp.vue'
const props = defineProps<{ account: Account; linked: Summary[]; today: string; readOnly: boolean }>()
defineEmits<{ edit: []; remove: []; status: [index: number]; go: [id: string]; child: [] }>()
const email = computed(() => props.account.kind === 'email')
const more = computed(() => {
  const a = props.account
  return a.hasTotp || a.hasCodes || a.hasPhone || a.hasRecovery || a.hasNotes
})
const expanded = ref(false)
const openStatuses = ref(new Set<number>())
function toggleStatus(event: Event, i: number) {
  if ((event.currentTarget as HTMLDetailsElement).open) openStatuses.value.add(i)
  else openStatuses.value.delete(i)
}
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
        <small>{{ email ? '邮箱账号' : '平台账号' }}</small>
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
        <summary><ChevronDown />更多信息</summary>
        <template v-if="expanded">
          <Field v-if="account.hasTotp" label="TOTP 密钥" :account="account" field="totp" secret />
          <Field v-if="account.hasCodes" label="备用码" :account="account" field="codes" secret />
          <Field v-if="account.hasPhone" label="辅助电话" :account="account" field="phone" />
          <Field v-if="account.hasRecovery" label="辅助邮箱" :account="account" field="recovery" />
          <Field v-if="account.hasNotes" label="备注" :account="account" field="notes" />
        </template>
      </details>
    </section>
    <section>
      <div class="row section-title">
        <Tags />
        <h3>当前状态</h3>
        <small>{{ account.statuses.length }}</small>
        <button v-if="!readOnly" class="link end" @click="$emit('status', -1)"><Plus />添加状态</button>
      </div>
      <div v-if="account.statuses.length" class="card">
        <details
          v-for="(s, i) in account.statuses"
          :key="i"
          class="status"
          @toggle="toggleStatus($event, i)"
        >
          <summary>
            <ChevronDown /><span class="truncate">{{ s.name }}</span>
            <span v-if="s.hasNote" class="status-note" role="img" aria-label="有备注" title="有备注">
              <StickyNote aria-hidden="true" />
            </span>
            <span v-if="s.expires" class="end badge" :class="{ warning: due(s, today) }">
              <CircleAlert v-if="due(s, today)" />{{ s.expires }} {{ due(s, today) ? '已到期' : '到期' }}
            </span>
          </summary>
          <div class="row status-actions">
            <button class="link" @click="copy(s.name, '状态')"><Copy />复制状态</button>
            <button v-if="!readOnly" class="subtle end" @click="$emit('status', i)">
              <Pencil />编辑状态
            </button>
          </div>
          <Field
            v-if="s.hasNote && openStatuses.has(i)"
            label="状态备注"
            :account="account"
            :field="{ statusNote: i }"
          />
          <div class="dates">
            <span
              >更改日期 <time :datetime="s.changed">{{ s.changed }}</time></span
            >
            <span v-if="s.expires"
              >到期日期 <time :datetime="s.expires">{{ s.expires }}</time></span
            >
          </div>
        </details>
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
