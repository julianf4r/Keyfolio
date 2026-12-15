<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { Trash2, Save } from '@lucide/vue'
import Modal from './Modal.vue'
import { builtins, customName, fieldGroups, previewTemplate, type NoteTemplate } from './noteTemplate'

const props = defineProps<{ item: NoteTemplate; saved: NoteTemplate[]; readOnly: boolean }>()
const emit = defineEmits<{
  close: []
  use: [text: string]
  saved: [item: NoteTemplate]
  deleted: [id: string]
}>()
const text = ref(props.item.text)
const input = ref<HTMLTextAreaElement>()
const example = computed(() => previewTemplate(text.value))
const stored = props.item.revision > 0
const canSave = computed(() => !!text.value.trim() && !example.value.error)
const action = ref<'new' | 'update' | 'delete'>()
const titles = { new: '保存备注模板', update: '更新备注模板', delete: '删除备注模板' }
const name = ref('')
const busy = ref(false)
const error = ref('')
const duplicate = computed(() => {
  const value = name.value.trim().toLowerCase()
  return (
    value === customName ||
    [...builtins, ...props.saved].some(
      (item) =>
        (action.value !== 'update' || item.id !== props.item.id) && item.name.toLowerCase() === value,
    )
  )
})
function insert(field: string) {
  const el = input.value!
  const token = '{{' + field + '}}'
  const pos = el.selectionStart
  text.value = text.value.slice(0, pos) + token + text.value.slice(el.selectionEnd)
  nextTick(() => {
    el.focus()
    el.setSelectionRange(pos + token.length, pos + token.length)
  })
}
function open(mode: 'new' | 'update' | 'delete') {
  name.value = mode === 'update' ? props.item.name : ''
  error.value = ''
  action.value = mode
}
async function commit() {
  if (!action.value || busy.value || props.readOnly) return
  if (action.value !== 'delete' && (!canSave.value || !name.value.trim() || duplicate.value)) return
  busy.value = true
  error.value = ''
  try {
    if (action.value === 'delete') {
      const { id, revision } = props.item
      await invoke('delete_note_template', { id, revision })
      emit('deleted', id)
    } else {
      const old = action.value === 'update' ? props.item : undefined
      const template = {
        id: old?.id ?? '',
        revision: old?.revision ?? 0,
        name: name.value.trim(),
        text: text.value,
      }
      emit('saved', await invoke<NoteTemplate>('save_note_template', { template }))
    }
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Modal
    wide
    title="编辑备注模板"
    :dirty="text !== item.text"
    @close="emit('close')"
    v-slot="{ requestClose }"
  >
    <div class="scroll template-layout">
      <div class="stack compose">
        <div class="stack compact">
          <div class="row">
            <h3 class="truncate" :title="item.name">{{ stored ? item.name : '模板内容' }}</h3>
            <button type="button" class="link end" @click="text = ''">清空</button>
          </div>
          <textarea
            ref="input"
            v-model="text"
            aria-label="备注模板内容"
            rows="5"
            autofocus
            autocomplete="off"
            spellcheck="false"
            placeholder="输入文字，点击右侧字段插入占位符"
          ></textarea>
          <small v-if="example.error" role="alert" class="error">{{ example.error }}</small>
          <small v-else>无值的字段会留空，保留其他文字和换行。</small>
        </div>
        <div class="stack compact">
          <h3>示例预览</h3>
          <pre class="scroll">{{
            example.error ? '请先修正占位符' : example.preview || '（空备注）'
          }}</pre>
        </div>
      </div>
      <div class="scroll tokens">
        <section v-for="group in fieldGroups" :key="group.label">
          <h3>{{ group.label }}</h3>
          <div class="row">
            <button
              v-for="field in group.names"
              :key="field"
              type="button"
              :title="'插入 {{' + field + '}}'"
              @mousedown.prevent
              @click="insert(field)"
            >
              {{ field }}
            </button>
          </div>
        </section>
      </div>
    </div>
    <footer>
      <template v-if="!readOnly">
        <button type="button" :disabled="!canSave" @click="open('new')">
          <Save />{{ stored ? '另存为' : '保存模板' }}
        </button>
        <template v-if="stored">
          <button type="button" :disabled="!canSave" @click="open('update')">更新模板</button>
          <button class="icon danger-text" title="删除备注模板" @click="open('delete')">
            <Trash2 />
          </button>
        </template>
      </template>
      <button class="end" @click="requestClose">取消</button>
      <button class="primary" :disabled="!!example.error" @click="emit('use', text)">本次使用</button>
    </footer>
  </Modal>
  <Modal v-if="action" small :title="titles[action]" :busy="busy" @close="action = undefined">
    <form class="modal-form" @submit.prevent="commit">
      <div class="scroll stack">
        <p v-if="action === 'delete'">确定删除「{{ item.name }}」？已导出的文件不受影响。</p>
        <template v-else>
          <label
            >模板名称<input
              v-model="name"
              required
              autofocus
              maxlength="50"
              :disabled="busy"
              autocomplete="off"
              placeholder="例如，账号交接"
              @input="error = ''"
          /></label>
          <p v-if="duplicate" class="error">已有同名备注模板</p>
          <small v-else-if="action === 'update'">将用当前内容替换已保存的模板。</small>
        </template>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
      </div>
      <footer>
        <button class="end" type="button" :disabled="busy" @click="action = undefined">取消</button>
        <button v-if="action === 'delete'" class="danger" :disabled="busy">确认删除</button>
        <button v-else class="primary" :disabled="busy || !name.trim() || duplicate">
          {{ action === 'update' ? '确认更新' : '保存并使用' }}
        </button>
      </footer>
    </form>
  </Modal>
</template>
<style scoped>
.template-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 18px;
}
.compose textarea {
  line-height: 1.6;
  resize: vertical;
  min-height: 108px;
}
.compose pre {
  height: 124px;
  margin: 3px 0 0;
  background: var(--background);
  color: var(--secondary);
  border-radius: 9px;
  font: inherit;
  font-size: 13px;
  padding: 10px 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.tokens {
  padding: 0 6px 0 19px;
  border-left: 1px solid var(--edge);
  max-height: min(388px, 60vh);
}
.tokens section + section {
  margin-top: 10px;
}
.tokens h3 {
  color: var(--secondary);
  font-size: 13px;
  margin-bottom: 4px;
}
.tokens .row {
  flex-wrap: wrap;
  gap: 4px;
}
.tokens button {
  min-height: 25px;
  padding: 2px 6px;
  font-size: 12px;
}
.tokens button:hover {
  color: var(--accent);
  border-color: var(--mark);
  background: var(--tint);
}
</style>
