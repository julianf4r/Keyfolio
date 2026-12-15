<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ChevronDown, Eye, EyeOff, FileKey2, Pencil } from '@lucide/vue'
import Modal from './Modal.vue'
import Choice from './Choice.vue'
import NoteEditor from './NoteEditor.vue'
import { builtins, customName, previewTemplate, type NoteTemplate } from './noteTemplate'
import type { Summary } from './model'
import { exportGroups } from './services'
import { notify } from './ui'

const props = defineProps<{ accounts: Summary[]; readOnly: boolean }>()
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

const editing = ref(false)
const saved = ref<NoteTemplate[]>([])
const selected = ref(builtins[0].id)
const custom = ref<NoteTemplate>()
const loadError = ref('')
const loading = ref(true)
const available = computed(() => [...builtins, ...saved.value, ...(custom.value ? [custom.value] : [])])
const options = computed(() => available.value.map((item) => [item.id, item.name] as const))
const current = computed(() => available.value.find((item) => item.id === selected.value) ?? builtins[0])
const check = computed(() => previewTemplate(current.value.text))
onMounted(async () => {
  try {
    const result = await invoke<{ items: NoteTemplate[]; damaged: boolean }>('note_templates')
    saved.value = result.items
    if (result.damaged) loadError.value = '部分模板无法读取'
  } catch (e) {
    loadError.value = String(e)
  } finally {
    loading.value = false
  }
})
function useText(text: string) {
  if (text !== current.value.text) {
    custom.value = { id: 'custom', revision: 0, name: customName, text }
    selected.value = 'custom'
  }
  editing.value = false
}
function store(item: NoteTemplate) {
  const i = saved.value.findIndex((it) => it.id === item.id)
  if (i === -1) saved.value.push(item)
  else saved.value[i] = item
  selected.value = item.id
  editing.value = false
}
function remove(id: string) {
  saved.value = saved.value.filter((it) => it.id !== id)
  selected.value = builtins[0].id
  editing.value = false
}

function submit() {
  if (busy.value || mismatch.value || check.value.error) return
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
    const written = await invoke<boolean>('export_kdbx', {
      groups,
      password: password.value,
      noteTemplate: current.value.text,
    })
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
        <div class="stack compact">
          <h3>条目备注</h3>
          <div class="row">
            <Choice
              class="grow"
              label="备注模板"
              v-model="selected"
              :options="options"
              :disabled="busy"
            />
            <button type="button" :disabled="busy || loading" @click="editing = true">
              <Pencil />编辑模板
            </button>
          </div>
          <small v-if="loadError" class="error">{{ loadError }}</small>
          <small v-if="check.error" class="error">{{ check.error }}</small>
          <small v-else-if="check.sensitive" class="sensitive"
            >此模板会将密码或 TOTP 密钥写入备注，请留意可见范围。</small
          >
        </div>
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
        <button class="primary" :disabled="busy || mismatch || !count || !!check.error">
          {{ busy ? '正在导出…' : '选择保存位置' }}
        </button>
      </footer>
    </form>
  </Modal>
  <NoteEditor
    v-if="editing"
    :item="current"
    :saved="saved"
    :read-only="readOnly"
    @close="editing = false"
    @saved="store"
    @deleted="remove"
    @use="useText"
  />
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
.sensitive {
  color: var(--warn);
}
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
