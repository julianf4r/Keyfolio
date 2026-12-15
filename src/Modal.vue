<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { X } from '@lucide/vue'
const props = defineProps<{
  title: string
  small?: boolean
  wide?: boolean
  busy?: boolean
  dirty?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const confirming = ref(false)
function requestClose() {
  if (props.busy) return
  if (props.dirty) confirming.value = true
  else emit('close')
}
const el = ref<HTMLDialogElement>()
onMounted(() => el.value?.showModal())
</script>
<template>
  <dialog ref="el" :class="{ small, wide }" :aria-label="title" @cancel.prevent="requestClose">
    <div class="modal-top row">
      <h2>{{ title }}</h2>
      <button type="button" class="icon end" :disabled="busy" title="关闭" @click="requestClose">
        <X />
      </button>
    </div>
    <slot :requestClose="requestClose" />
  </dialog>
  <Modal v-if="confirming" small title="放弃未保存的修改？" @close="confirming = false">
    <div class="scroll"><p>关闭后，本次修改将丢失。</p></div>
    <footer>
      <button type="button" class="end" autofocus @click="confirming = false">继续编辑</button>
      <button type="button" class="danger" @click="emit('close')">放弃修改</button>
    </footer>
  </Modal>
</template>
