<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Plus, Trash2, X, Layers, Bookmark, BookmarkPlus } from '@lucide/vue'
import Modal from './Modal.vue'
import FilterDialog from './FilterDialog.vue'
import Choice from './Choice.vue'
import DatePicker from './DatePicker.vue'
import { clone, statusOptions, type Summary } from './model'
import { platformServices, services as presets } from './services'
import {
  complete,
  emptyConditions,
  fields,
  isDate,
  isText,
  matches,
  named,
  newRule,
  operators,
  type Conditions,
  type Field,
  type Group,
  type PlatformLinks,
  type Rule,
  type SavedFilter,
  sameConditions,
} from './conditions'

const props = defineProps<{
  model: Conditions
  saved: SavedFilter[]
  selectedId?: string
  readOnly: boolean
  candidates: Summary[]
  today: string
  names: string[]
  services: string[]
  platforms: PlatformLinks
}>()
const emit = defineEmits<{
  close: []
  apply: [value: Conditions, id?: string]
  saved: [item: SavedFilter]
  deleted: [id: string]
}>()
const draft = ref(clone(props.model))
const body = ref<HTMLElement>()
const action = ref<'create' | 'update' | 'delete'>()
const selectedId = ref(props.selectedId ?? '')
const selected = computed(() => props.saved.find((item) => item.id === selectedId.value))
const modified = computed(
  () => selected.value && !sameConditions(selected.value.conditions, draft.value),
)
const options = computed(() => props.saved.map((item) => [item.id, item.name] as const))
function load(id: string) {
  selectedId.value = id
  draft.value = selected.value ? clone(selected.value.conditions) : emptyConditions()
  if (body.value) body.value.scrollTop = 0
}
function savedItem(item: SavedFilter) {
  emit('saved', item)
  selectedId.value = item.id
}
function deletedItem(id: string) {
  emit('deleted', id)
  selectedId.value = ''
}
const modes = [
  ['all', '全部满足'],
  ['any', '任一满足'],
] as const
const fieldOptions = Object.entries(fields)
const deadlines = [
  ['', '不限期限'],
  ['due', '已到期'],
  ['future', '未到期'],
  ['none', '无期限'],
] as const
const presence = [
  ['yes', '已设置'],
  ['no', '未设置'],
] as const
type Options = readonly (readonly [string, string])[]
function serviceOptions(names: string[]): Options {
  const services = [...new Map(names.map((name) => [name.toLowerCase(), name])).values()]
  return [[named(''), '未设置'], ...services.map((name) => [named(name), name] as const)]
}
const choices = computed<Partial<Record<Field, Options>>>(() => {
  return {
    service: serviceOptions([...props.services, ...presets]),
    kind: [
      ['email', '邮箱账号'],
      ['platform', '平台账号'],
    ],
    loginStatus: [['-', '未设置'], ...statusOptions('loginStatus')],
    distributionStatus: [['-', '未设置'], ...statusOptions('distributionStatus')],
    status: [['*', '任意状态'], ...props.names.map((name) => [named(name), name] as const)],
    platform: [['*', '任意平台'], ...serviceOptions([...props.platforms.services, ...platformServices])],
    reminder: [
      ['due', '有到期提醒'],
      ['none', '无到期提醒'],
    ],
  }
})
function values(r: Rule): Options {
  const options = choices.value[r.field] ?? presence
  if (!r.value || options.some(([v]) => v === r.value)) return options
  // Preserve an applied condition if an edit removed its last matching option.
  return [...options, [r.value, r.value.slice(1)]]
}
const ready = computed(() => draft.value.groups.every((g) => g.rules.every(complete)))
const canSave = computed(() => ready.value && draft.value.groups.length > 0)
const count = computed(
  () => props.candidates.filter((a) => matches(a, draft.value, props.today, props.platforms)).length,
)
function group(): Group {
  return { mode: 'all', rules: [newRule()] }
}
if (!draft.value.groups.length) draft.value.groups.push(group())
function changeField(g: Group, index: number, name: string) {
  if (g.rules[index].field !== name) g.rules[index] = newRule(name as Field)
}
function changeOperator(r: Rule, op: string) {
  const text = isText(r)
  r.op = op
  if (text !== isText(r)) r.value = ''
  if (op !== 'range') delete r.end
}
async function add(index?: number) {
  if (index === undefined) draft.value.groups.push(group())
  else draft.value.groups[index].rules.push(newRule())
  await nextTick()
  const groups = body.value?.querySelectorAll('.condition-group')
  const target = groups?.[index ?? groups.length - 1]
  target?.querySelector<HTMLElement>('.rule:last-child .choice-trigger')?.focus()
}
function remove(index: number, row?: number) {
  const g = draft.value.groups[index]
  if (row !== undefined && g.rules.length > 1) g.rules.splice(row, 1)
  else draft.value.groups.splice(index, 1)
}
</script>
<template>
  <Modal title="筛选账号" wide @close="emit('close')">
    <form
      class="modal-form conditions"
      @submit.prevent="ready && emit('apply', draft, modified ? undefined : selectedId)"
    >
      <div v-if="saved.length || draft.groups.length > 1" class="row filter-toolbar">
        <template v-if="saved.length">
          <Choice
            class="preset-choice"
            label="筛选方案"
            :model-value="modified ? '' : selectedId"
            :options="options"
            :placeholder="modified ? selected?.name + '（已修改）' : '选择筛选方案'"
            @update:model-value="load"
          >
            <Bookmark />
          </Choice>
          <template v-if="selected && !readOnly">
            <button type="button" class="link" :disabled="!canSave" @click="action = 'update'">
              更新方案
            </button>
            <button
              type="button"
              class="icon danger-text"
              title="删除筛选方案"
              @click="action = 'delete'"
            >
              <Trash2 />
            </button>
          </template>
        </template>
        <div v-if="draft.groups.length > 1" class="row group-mode" :class="{ end: saved.length }">
          <Layers />条件组之间
          <div class="segmented" role="group" aria-label="组间关系">
            <button
              v-for="[mode, text] in modes"
              :key="mode"
              type="button"
              :aria-pressed="draft.mode === mode"
              :class="{ active: draft.mode === mode }"
              @click="draft.mode = mode"
            >
              {{ text }}
            </button>
          </div>
        </div>
      </div>
      <div ref="body" class="scroll filter-fields">
        <section
          v-for="(g, i) in draft.groups"
          :key="i"
          class="condition-group"
          :aria-label="'条件组 ' + (i + 1)"
        >
          <div class="row group-head">
            <h3>条件组 {{ i + 1 }}</h3>
            <div class="segmented" role="group" aria-label="组内关系">
              <button
                v-for="[mode, text] in modes"
                :key="mode"
                type="button"
                :aria-pressed="g.mode === mode"
                :class="{ active: g.mode === mode }"
                @click="g.mode = mode"
              >
                {{ text }}
              </button>
            </div>
            <button type="button" class="link end" @click="add(i)"><Plus />添加条件</button>
            <button type="button" class="icon danger-text" title="删除条件组" @click="remove(i)">
              <Trash2 />
            </button>
          </div>
          <div class="rules">
            <div v-for="(r, j) in g.rules" :key="j" class="rule">
              <Choice
                label="筛选字段"
                :model-value="r.field"
                :options="fieldOptions"
                @update:model-value="changeField(g, j, $event)"
              />
              <Choice
                label="判断方式"
                :model-value="r.op"
                :options="operators(r.field)"
                @update:model-value="changeOperator(r, $event)"
              />
              <div class="rule-value row">
                <template v-if="isDate(r.field)">
                  <DatePicker
                    :label="fields[r.field] + (r.op === 'range' ? '从' : '')"
                    v-model="r.value"
                    :max="r.end"
                  />
                  <template v-if="r.op === 'range'">
                    <span class="muted">至</span>
                    <DatePicker
                      :label="fields[r.field] + '至'"
                      :model-value="r.end ?? ''"
                      @update:model-value="r.end = $event"
                      :min="r.value"
                    />
                  </template>
                </template>
                <input
                  v-else-if="isText(r)"
                  v-model="r.value"
                  :aria-label="fields[r.field]"
                  placeholder="输入关键词"
                  autocomplete="off"
                  required
                />
                <Choice
                  v-else
                  :label="fields[r.field]"
                  v-model="r.value"
                  :options="values(r)"
                  placeholder="请选择"
                />
                <Choice
                  v-if="r.field === 'status'"
                  class="deadline"
                  label="状态期限"
                  :model-value="r.expiry ?? ''"
                  @update:model-value="r.expiry = $event"
                  :options="deadlines"
                />
              </div>
              <button type="button" class="icon" title="删除条件" @click="remove(i, j)"><X /></button>
            </div>
          </div>
        </section>
        <p v-if="!draft.groups.length" class="muted">未设置筛选条件</p>
      </div>
      <footer>
        <button type="button" class="add-group" @click="add()"><Plus />添加条件组</button>
        <button type="button" class="subtle" @click="load('')">重置</button>
        <button
          v-if="!readOnly"
          type="button"
          class="link"
          :disabled="!canSave"
          @click="action = 'create'"
        >
          <BookmarkPlus />{{ selected ? '另存为' : '保存方案' }}
        </button>
        <small class="end" role="status">{{
          ready ? '匹配 ' + count + ' 个账号' : '请补全筛选条件'
        }}</small>
        <button type="button" @click="emit('close')">取消</button>
        <button class="primary" :disabled="!ready">应用筛选</button>
      </footer>
    </form>
  </Modal>
  <FilterDialog
    v-if="action"
    :action="action"
    :item="selected"
    :conditions="draft"
    :saved="saved"
    @close="action = undefined"
    @saved="savedItem"
    @deleted="deletedItem"
  />
</template>
