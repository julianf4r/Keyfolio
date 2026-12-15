<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, ChevronDown, Search } from '@lucide/vue'
import { usePopup } from './usePopup'

const props = defineProps<{
  label: string
  options: readonly (readonly [string, string])[]
  disabled?: boolean
  compact?: boolean
  editable?: boolean
  optional?: boolean
  placeholder?: string
}>()
const model = defineModel<string>({ required: true })
const { id, panel, host, open, show, close } = usePopup()
const selected = computed(() => props.options.find(([value]) => value === model.value)?.[1])
const search = ref('')
const typing = ref(false)
const searchable = computed(() => !props.editable && props.options.length > 8)
const filtered = computed(() => {
  const query = (props.editable ? (typing.value || !props.optional ? model.value : '') : search.value)
    .trim()
    .toLowerCase()
  return props.options.filter(([, name]) => name.toLowerCase().includes(query))
})
const active = ref(-1)
const activeId = computed(() => (open.value && active.value >= 0 ? id + '-' + active.value : undefined))
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) close()
  },
)
watch(
  filtered,
  () => {
    if (props.editable && !filtered.value.length) close()
    active.value = props.editable || !filtered.value.length ? -1 : 0
  },
  { flush: 'sync' },
)

function highlight(index: number) {
  active.value = index
  nextTick(() =>
    panel.value?.querySelectorAll('[role=option]')[index]?.scrollIntoView({ block: 'nearest' }),
  )
}
async function expand(input = false) {
  if (props.editable) typing.value = input
  if (props.disabled || open.value || (props.editable && !props.options.length)) return
  search.value = ''
  const current = filtered.value.findIndex(([value]) => value === model.value)
  await show()
  if (!open.value) return
  if (searchable.value) panel.value?.querySelector('input')?.focus({ preventScroll: true })
  highlight(props.editable ? -1 : Math.max(0, current))
}
function select(value: string) {
  model.value = value
  close(true)
}
function keydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Tab') {
    close(true)
    return
  }
  const n = filtered.value.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!open.value) {
      expand()
      return
    }
    if (n)
      highlight(
        e.key === 'ArrowDown' ? (active.value + 1) % n : active.value <= 0 ? n - 1 : active.value - 1,
      )
  } else if (open.value && e.key === 'Enter') {
    e.preventDefault()
    const option = filtered.value[active.value]
    if (option) select(option[0])
    else close(true)
  } else if (
    open.value &&
    !props.editable &&
    !searchable.value &&
    (e.key === 'Home' || e.key === 'End')
  ) {
    e.preventDefault()
    highlight(e.key === 'Home' ? 0 : n - 1)
  }
}
</script>
<template>
  <span ref="anchor" class="choice" :class="{ compactChoice: compact, suggested: editable && optional }">
    <input
      v-if="editable"
      v-model="model"
      :placeholder="placeholder"
      :required="!optional"
      maxlength="50"
      autocomplete="off"
      :autofocus="!optional"
      role="combobox"
      aria-autocomplete="list"
      :aria-label="label"
      :aria-expanded="open && !!filtered.length"
      :aria-controls="id"
      :aria-activedescendant="activeId"
      @input="expand(true)"
      @click="expand()"
      @keydown="keydown"
    />
    <button
      v-else
      type="button"
      class="choice-trigger"
      role="combobox"
      :title="selected"
      :aria-label="label"
      :aria-expanded="open"
      :aria-controls="id"
      :aria-activedescendant="activeId"
      :disabled="disabled"
      @click="open ? close() : expand()"
      @keydown="keydown"
    >
      <slot />
      <span class="truncate" :class="{ muted: !selected && placeholder }">{{
        selected ?? placeholder
      }}</span>
      <ChevronDown class="choice-arrow" />
    </button>
    <ChevronDown v-if="editable && optional" class="input-arrow" aria-hidden="true" />
    <Teleport v-if="open && host" :to="host">
      <div
        v-show="!editable || filtered.length"
        ref="panel"
        class="popup choice-popup"
        @keydown="keydown"
      >
        <div v-if="searchable" class="option-search">
          <Search />
          <input
            v-model="search"
            :aria-label="'搜索' + label"
            placeholder="搜索…"
            autocomplete="off"
            role="combobox"
            aria-expanded="true"
            :aria-controls="id"
            :aria-activedescendant="activeId"
          />
        </div>
        <div class="option-list" role="listbox" :id="id" :aria-label="label">
          <div
            v-for="([value, name], i) in filtered"
            :id="id + '-' + i"
            :key="value"
            role="option"
            :aria-selected="value === model"
            :class="{ highlight: i === active }"
            @mousedown.prevent
            @mousemove="active = i"
            @click="select(value)"
          >
            <span>{{ name }}</span
            ><Check v-if="value === model" />
          </div>
          <small v-if="!filtered.length">没有匹配项</small>
        </div>
      </div>
    </Teleport>
  </span>
</template>
