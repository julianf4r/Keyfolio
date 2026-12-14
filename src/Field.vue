<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff, Copy } from '@lucide/vue'
import { copy } from './ui'
defineProps<{ label: string; value: string; secret?: boolean; codes?: boolean }>()
const show = ref(false)
</script>
<template>
  <div v-if="value" class="field">
    <div class="grow">
      <small>{{ label }}</small>
      <p v-if="secret && !show" class="masked">••••••••••</p>
      <div v-else-if="codes" class="codes">
        <button
          v-for="(line, i) in value.split(/\r?\n/).filter((s) => s.trim())"
          :key="i"
          title="复制这条备用码"
          @click="copy(line.trim(), '备用码')"
        >
          {{ line }}<Copy />
        </button>
      </div>
      <p v-else :class="{ mono: secret }">{{ value }}</p>
    </div>
    <button v-if="secret" class="icon" :title="(show ? '隐藏' : '显示') + label" @click="show = !show">
      <EyeOff v-if="show" /><Eye v-else />
    </button>
    <button class="icon" :title="'复制' + label" @click="copy(value, label)"><Copy /></button>
  </div>
</template>
