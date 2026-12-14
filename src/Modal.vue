<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { X } from '@lucide/vue'
defineProps<{ title: string; small?: boolean; busy?: boolean }>()
defineEmits<{ close: [] }>()
const el = ref<HTMLDialogElement>()
onMounted(() => el.value?.showModal())
</script>
<template>
  <dialog ref="el" :class="{ small }" :aria-label="title" @cancel.prevent="!busy && $emit('close')">
    <div class="modal-top row">
      <h2>{{ title }}</h2>
      <button type="button" class="icon end" :disabled="busy" title="关闭" @click="$emit('close')">
        <X />
      </button>
    </div>
    <slot />
  </dialog>
</template>
