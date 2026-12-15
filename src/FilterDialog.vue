<script setup lang="ts">
import { computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import type { Conditions, SavedFilter } from './conditions'
import Modal from './Modal.vue'

const props = defineProps<{
  action: 'create' | 'update' | 'delete'
  item?: SavedFilter
  conditions: Conditions
  saved: SavedFilter[]
}>()
const emit = defineEmits<{ close: []; saved: [item: SavedFilter]; deleted: [id: string] }>()
const title = { create: '保存筛选方案', update: '更新筛选方案', delete: '删除筛选方案' }
const name = ref(props.action === 'update' ? props.item!.name : '')
const busy = ref(false)
const error = ref('')
const duplicate = computed(() =>
  props.saved.some(
    (item) =>
      (props.action !== 'update' || item.id !== props.item?.id) &&
      item.name.toLowerCase() === name.value.trim().toLowerCase(),
  ),
)
const disabled = computed(
  () => busy.value || (props.action !== 'delete' && (!name.value.trim() || duplicate.value)),
)

async function submit() {
  if (disabled.value) return
  busy.value = true
  error.value = ''
  try {
    if (props.action === 'delete') {
      const { id, revision } = props.item!
      await invoke('delete_filter', { id, revision })
      emit('deleted', id)
    } else {
      const previous = props.action === 'update' ? props.item : undefined
      const filter = {
        id: previous?.id ?? '',
        revision: previous?.revision ?? 0,
        name: name.value.trim(),
        conditions: props.conditions,
      }
      emit('saved', await invoke<SavedFilter>('save_filter', { filter }))
    }
    emit('close')
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Modal small :title="title[action]" :busy="busy" @close="emit('close')">
    <form class="modal-form" @submit.prevent="submit">
      <div class="scroll stack">
        <p v-if="action === 'delete'" class="filter-delete">
          确定删除「{{ item?.name }}」？当前筛选条件和账号不会被删除。
        </p>
        <template v-else>
          <label
            >方案名称
            <input
              v-model="name"
              placeholder="例如，待验证的邮箱"
              maxlength="50"
              autofocus
              required
              autocomplete="off"
              :disabled="busy"
              @input="error = ''"
            />
          </label>
          <p v-if="duplicate" class="error">已有同名筛选方案</p>
          <small v-else-if="action === 'update'" class="muted">将用当前条件替换原方案。</small>
        </template>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
      </div>
      <footer>
        <button type="button" class="end" :disabled="busy" @click="emit('close')">取消</button>
        <button :class="action === 'delete' ? 'danger' : 'primary'" :disabled="disabled">
          {{ action === 'delete' ? '确认删除' : action === 'update' ? '确认更新' : '保存' }}
        </button>
      </footer>
    </form>
  </Modal>
</template>
