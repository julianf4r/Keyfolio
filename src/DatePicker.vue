<script setup lang="ts">
import { computed, nextTick, ref, watch, watchEffect } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, ChevronDown } from '@lucide/vue'
import { day } from './model'
import { monthDays, parseDate, shiftMonth } from './calendar'
import { usePopup } from './usePopup'

const props = defineProps<{ label: string; min?: string; max?: string; required?: boolean }>()
const model = defineModel<string>({ required: true })
const { id, panel, host, open, show, close } = usePopup(280)
const input = ref<HTMLInputElement>()
const today = ref(day())
const cursor = ref(new Date())
const year = computed(() => cursor.value.getFullYear())
const month = computed(() => cursor.value.getMonth())
const months = ref(false)
const cells = computed(() => monthDays(year.value, month.value))
const min = computed(() => (parseDate(props.min || '') ? props.min! : '1000-01-01'))
const max = computed(() => (parseDate(props.max || '') ? props.max! : '9999-12-31'))
function permitted(value: string) {
  return value >= min.value && value <= max.value && !!parseDate(value)
}
function clamp(value: string) {
  return value < min.value ? min.value : value > max.value ? max.value : value
}
watchEffect(() => {
  const value = model.value
  const problem = !value
    ? ''
    : !parseDate(value)
      ? '请输入有效日期，格式为 YYYY-MM-DD'
      : value < min.value
        ? '日期不能早于 ' + min.value
        : value > max.value
          ? '日期不能晚于 ' + max.value
          : ''
  input.value?.setCustomValidity(problem)
})
function sync() {
  today.value = day()
  cursor.value = parseDate(clamp(parseDate(model.value) ? model.value : today.value))!
  months.value = false
}
function expand() {
  if (open.value) return
  sync()
  show()
}
watch(model, (value) => {
  if (open.value && parseDate(value)) sync()
})
function confirmInput(e: KeyboardEvent) {
  if (!open.value || e.isComposing) return
  e.preventDefault()
  close()
  input.value?.reportValidity()
}
function selectMonth(n: number) {
  move(n - 1 - month.value)
  months.value = false
  focusDate()
}
function choose(value: string) {
  model.value = value
  close(true)
}
function available(y: number, m: number) {
  if (y < 1000 || y > 9999) return false
  return day(new Date(y, m, 1, 12)) <= max.value && day(new Date(y, m + 1, 0, 12)) >= min.value
}
function canMove(delta: number) {
  if (months.value)
    return (
      year.value + delta >= Number(min.value.slice(0, 4)) &&
      year.value + delta <= Number(max.value.slice(0, 4))
    )
  const next = shiftMonth(cursor.value, delta)
  return available(next.getFullYear(), next.getMonth())
}
function move(delta: number) {
  const next = shiftMonth(cursor.value, delta)
  cursor.value = parseDate(clamp(day(next)))!
}
function focusDate() {
  nextTick(() =>
    panel.value
      ?.querySelector<HTMLButtonElement>('.day-grid [tabindex="0"]')
      ?.focus({ preventScroll: true }),
  )
}
function enterGrid() {
  expand()
  months.value = false
  focusDate()
}
function navigate(e: KeyboardEvent) {
  const jumps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 7, ArrowUp: -7 }
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    const delta = e.key === 'PageUp' ? -1 : 1
    if (canMove(delta)) move(delta)
  } else if (jumps[e.key]) {
    const next = new Date(year.value, month.value, cursor.value.getDate() + jumps[e.key], 12)
    if (permitted(day(next))) cursor.value = next
  } else return
  e.preventDefault()
  focusDate()
}
</script>
<template>
  <span ref="anchor" class="date-field input-wrap" :class="{ expanded: open }">
    <input
      ref="input"
      type="text"
      v-model="model"
      :required="required"
      :aria-label="label"
      :aria-expanded="open"
      :aria-controls="id"
      aria-haspopup="dialog"
      placeholder="年-月-日"
      autocomplete="off"
      spellcheck="false"
      maxlength="10"
      @click="expand"
      @keydown.down.prevent="enterGrid"
      @keydown.tab="close()"
      @keydown.enter="confirmInput"
    />
    <button
      type="button"
      class="icon"
      :title="'选择' + label"
      :aria-expanded="open"
      @click="open ? close(true) : expand()"
    >
      <CalendarDays />
    </button>
    <Teleport v-if="open && host" :to="host">
      <div class="popup calendar" :id="id" ref="panel" role="dialog" :aria-label="label">
        <div class="calendar-head">
          <button
            type="button"
            class="icon"
            :title="months ? '上一年' : '上个月'"
            :disabled="!canMove(-1)"
            @click="move(months ? -12 : -1)"
          >
            <ChevronLeft />
          </button>
          <button type="button" class="month-title" @click="months = !months" :aria-expanded="months">
            {{ year }} 年 <template v-if="!months">{{ month + 1 }} 月</template><ChevronDown />
          </button>
          <button
            type="button"
            class="icon"
            :title="months ? '下一年' : '下个月'"
            :disabled="!canMove(1)"
            @click="move(months ? 12 : 1)"
          >
            <ChevronRight />
          </button>
        </div>
        <div v-if="months" class="month-grid">
          <button
            v-for="n in 12"
            :key="n"
            type="button"
            :disabled="!available(year, n - 1)"
            :class="{ picked: n === month + 1 }"
            @click="selectMonth(n)"
          >
            {{ n }} 月
          </button>
        </div>
        <div v-else class="day-grid" @keydown="navigate">
          <span v-for="weekday in '一二三四五六日'" :key="weekday">{{ weekday }}</span>
          <button
            type="button"
            v-for="cell in cells"
            :key="cell.value"
            :aria-label="cell.value"
            :aria-pressed="cell.value === model"
            :aria-current="cell.value === today ? 'date' : undefined"
            :tabindex="cell.value === day(cursor) ? 0 : -1"
            :class="{ outside: cell.outside, picked: cell.value === model }"
            :disabled="!permitted(cell.value)"
            @click="choose(cell.value)"
          >
            {{ cell.number }}
          </button>
        </div>
        <div class="calendar-actions">
          <button type="button" v-if="!required" class="subtle" :disabled="!model" @click="choose('')">
            清空
          </button>
          <button type="button" class="link end" :disabled="!permitted(today)" @click="choose(today)">
            今天
          </button>
        </div>
      </div>
    </Teleport>
  </span>
</template>
