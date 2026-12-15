<script setup lang="ts">
import { computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ChevronDown, Eye, EyeOff, FileKey2 } from '@lucide/vue'
import Modal from './Modal.vue'
import type { Summary } from './model'
import { exportGroups } from './services'
import { notify } from './ui'

const props = defineProps<{ accounts: Summary[] }>()
const emit = defineEmits<{ close: [] }>()
// Capture the visible results once, even if a date-based filter changes while the dialog is open.
const groups = exportGroups(props.accounts)
const count = props.accounts.length
const password = ref('')
const confirm = ref('')
const visible = ref(false)
const busy = ref(false)
const warning = ref(false)
const error = ref('')
const mismatch = computed(() => password.value !== confirm.value)

function submit() {
  if (busy.value || mismatch.value) return
  visible.value = false
  if (!password.value) warning.value = true
  else save()
}
async function save() {
  if (busy.value) return
  warning.value = false
  busy.value = true
  error.value = ''
  try {
    const written = await invoke<boolean>('export_kdbx', { groups, password: password.value })
    if (written) {
      password.value = confirm.value = ''
      emit('close')
      notify('已导出 ' + count + ' 个账号')
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Modal title="导出为 KDBX" small :busy="busy" @close="emit('close')">
    <form class="modal-form" @submit.prevent="submit">
      <div class="scroll stack">
        <details class="export-summary">
          <summary>
            <FileKey2 />当前列表 · {{ count }} 个账号
            <small class="end">{{ groups.length }} 个群组</small><ChevronDown />
          </summary>
          <div v-for="group in groups" :key="group.name" class="row">
            <span class="truncate" :title="group.name">{{ group.name }}</span>
            <span class="end">{{ group.accounts.length }}</span>
          </div>
        </details>
        <p class="muted">
          按服务类型分组，组内按名称排序。导出名称、用户名、密码和 TOTP，备用码写入条目备注。
        </p>
        <label for="export-password"
          >数据库密码（可选）
          <span class="input-wrap">
            <input
              id="export-password"
              v-model="password"
              :type="visible ? 'text' : 'password'"
              placeholder="为导出的文件设置密码"
              autocomplete="new-password"
              :disabled="busy"
              spellcheck="false"
              autofocus
            />
            <button
              class="icon"
              type="button"
              :disabled="busy"
              :title="visible ? '隐藏密码' : '显示密码'"
              @click="visible = !visible"
            >
              <EyeOff v-if="visible" /><Eye v-else />
            </button>
          </span>
        </label>
        <label>
          <span class="row"
            >确认密码<small v-if="mismatch && confirm" class="end error" role="alert"
              >两次输入的密码不一致</small
            ></span
          >
          <input
            v-model="confirm"
            type="password"
            placeholder="再次输入数据库密码"
            autocomplete="new-password"
            :disabled="busy"
          />
        </label>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
      </div>
      <footer>
        <small>KDBX 4.1</small>
        <button type="button" class="end" :disabled="busy" @click="emit('close')">取消</button>
        <button class="primary" :disabled="busy || mismatch || !count">
          {{ busy ? '正在导出…' : '选择保存位置' }}
        </button>
      </footer>
    </form>
  </Modal>
  <Modal v-if="warning" title="使用空密码导出？" small @close="warning = false">
    <div class="scroll">
      <p>任何拿到文件的人都可以用空密码打开它，查看账号密码、TOTP 密钥和备用码。</p>
    </div>
    <footer>
      <button autofocus class="end" @click="warning = false">返回设置密码</button>
      <button class="danger" @click="save">使用空密码导出</button>
    </footer>
  </Modal>
</template>
<style scoped>
.modal-form .export-summary {
  border: 1px solid var(--edge);
  background: var(--background);
  border-radius: 10px;
  padding: 4px 12px;
}
.export-summary summary {
  font-weight: 550;
  color: var(--text);
}
.export-summary summary > svg:first-child {
  color: var(--accent);
}
.export-summary .row {
  padding: 6px 0;
  font-size: 13px;
  border-top: 1px solid var(--edge);
  color: var(--secondary);
}
</style>
