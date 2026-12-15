<script setup lang="ts">
import Choice from './Choice.vue'
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import {
  Layers,
  Bookmark,
  Download,
  Mail,
  Globe2,
  Bell,
  Dices,
  Settings2,
  LockKeyhole,
  Search,
  SlidersHorizontal,
  Plus,
  ArrowDownWideNarrow,
  X,
  CircleAlert,
  FolderInput,
  BookKey,
  SearchX,
  ChevronRight,
  Sun,
  Moon,
  Monitor,
  Database,
  RefreshCw,
} from '@lucide/vue'
import {
  day,
  blank,
  overdue,
  fixedStatuses,
  type StatusTarget,
  type Section,
  type Listing,
  type Summary,
  type Account,
} from './model'
import {
  emptyConditions,
  matches,
  platformLinks,
  ruleCount,
  sameConditions,
  usableFilter,
  type SavedFilter,
  type Conditions,
} from './conditions'
import { serviceName } from './services'
import { pick, theme, notify, copy, message } from './ui'
import Modal from './Modal.vue'
import Editor from './Editor.vue'
import StatusEditor from './StatusEditor.vue'
import Filters from './Filters.vue'
import ExportDialog from './ExportDialog.vue'
import Detail from './Detail.vue'
import StatusIcon from './StatusIcon.vue'
import Avatar from './Avatar.vue'
import Generator from './Generator.vue'

const props = defineProps<{ initial: Listing; path: string }>()
const emit = defineEmits<{ locked: []; moved: [path: string] }>()
const listing = ref(props.initial)
const items = computed(() => listing.value.items)
const readOnly = computed(() => listing.value.damaged > 0)
const today = ref(day())
const sections = [
  { id: 'all', label: '全部账号', icon: Layers },
  { id: 'email', label: '邮箱账号', icon: Mail },
  { id: 'platform', label: '平台账号', icon: Globe2 },
  { id: 'due', label: '到期提醒', icon: Bell },
] as const
const themes = [
  ['system', '跟随系统', Monitor],
  ['light', '浅色', Sun],
  ['dark', '深色', Moon],
] as const
const section = ref<Section>('all')
const sectionName = computed(() => sections.find((s) => s.id === section.value)!.label)
const groups = computed(() => ({
  all: items.value,
  email: items.value.filter((a) => a.kind === 'email'),
  platform: items.value.filter((a) => a.kind === 'platform'),
  due: items.value.filter((a) => overdue(a, today.value)),
}))
const names = computed(() =>
  Array.from(new Set(items.value.flatMap((a) => a.statuses.map((s) => s.name)))).sort(),
)
const query = ref('')
const search = ref<HTMLInputElement>()
const serviceNames = computed(() => [...new Set(items.value.map(serviceName).filter(Boolean))].sort())
const platforms = computed(() => platformLinks(groups.value.platform))
const criteria = ref(emptyConditions())
const saved = computed(() => listing.value.filters.items.filter(usableFilter))
const filterDamage = computed(
  () => listing.value.filters.damaged || saved.value.length !== listing.value.filters.items.length,
)
const appliedId = ref('')
const activeFilter = computed(() =>
  saved.value.find((f) => f.id === appliedId.value && sameConditions(f.conditions, criteria.value)),
)
function storeFilter(filter: SavedFilter) {
  const list = listing.value.filters.items
  const index = list.findIndex((f) => f.id === filter.id)
  if (index < 0) list.push(filter)
  else list[index] = filter
}
function removeFilter(id: string) {
  listing.value.filters.items = listing.value.filters.items.filter((item) => item.id !== id)
  if (appliedId.value === id) appliedId.value = ''
}
const activeCount = computed(() => ruleCount(criteria.value))
const sort = ref('name')
const candidates = computed(() => {
  const tokens = query.value.trim().toLowerCase().split(/\s+/)
  return groups.value[section.value].filter((a) => {
    const text = [
      a.name,
      a.login,
      serviceName(a),
      a.loginStatus?.name,
      a.distributionStatus?.name,
      ...a.statuses.map((s) => s.name),
    ]
      .join(' ')
      .toLowerCase()
    return tokens.every((k) => text.includes(k))
  })
})
const results = computed(() => {
  const records = candidates.value.filter((a) =>
    matches(a, criteria.value, today.value, platforms.value),
  )
  return records.sort((a, b) =>
    sort.value === 'name'
      ? a.name.localeCompare(b.name, 'zh-CN')
      : sort.value === 'created'
        ? b.created.localeCompare(a.created)
        : b.updated.localeCompare(a.updated),
  )
})
const accountList = ref<HTMLDivElement>()
const selected = ref('')
const detail = ref<Account>()
const linked = computed(() =>
  items.value.filter((a) =>
    detail.value?.kind === 'email' ? a.parent === detail.value.id : a.id === detail.value?.parent,
  ),
)
const modal = ref<
  '' | 'edit' | 'delete' | 'status' | 'filters' | 'settings' | 'generate' | 'recover' | 'export'
>('')
const draft = ref<Account>()
const statusTarget = ref<StatusTarget>(-1)
const deleteLinkedCount = ref(0)
const error = ref(''),
  loadError = ref('')
const busy = ref(false)
type ListPosition = { index: number; scrollTop: number }
const pendingRefresh = ref<{ id: string; position?: ListPosition; error: string }>()
let request = 0
function close() {
  modal.value = ''
  draft.value = undefined
  error.value = ''
}
function reset() {
  query.value = ''
  criteria.value = emptyConditions()
  appliedId.value = ''
}
function navigate(id: Section) {
  reset()
  section.value = id
  selected.value = ''
}
function go(id: string) {
  if (!results.value.some((a) => a.id === id)) navigate('all')
  selected.value = id
  nextTick(() => document.querySelector('.account.selected')?.scrollIntoView({ block: 'nearest' }))
}
async function read(id: string) {
  const seq = ++request
  detail.value = undefined
  loadError.value = ''
  if (!id) return
  try {
    const data = await invoke<Account>('detail', { id })
    if (seq === request) detail.value = data
  } catch (e) {
    if (seq === request) loadError.value = String(e)
  }
}
watch(
  [results, selected],
  ([records, id]) => {
    if (pendingRefresh.value) return
    const desired = records.find((a) => a.id === id)?.id || records[0]?.id || ''
    if (desired !== id) selected.value = desired
    else if (desired !== detail.value?.id) read(desired)
  },
  { immediate: true },
)
function add(parent?: Summary) {
  if (readOnly.value || pendingRefresh.value) return
  draft.value = blank(parent || section.value === 'platform' ? 'platform' : 'email', parent)
  modal.value = 'edit'
}
function apply(f: Conditions, id = '') {
  appliedId.value = id
  criteria.value = f
  close()
}
async function reload(id: string, position?: ListPosition) {
  if (busy.value) return
  busy.value = true
  pendingRefresh.value = { id, position, error: '' }
  try {
    listing.value = await invoke<Listing>('list')
    pendingRefresh.value = undefined
    if (position === undefined) {
      // New accounts may belong to a different section, e.g. adding a platform from an email.
      if (items.value.some((a) => a.id === id)) go(id)
    } else {
      const rows = results.value
      const next =
        rows.find((a) => a.id === (id || selected.value)) ??
        rows[Math.min(position.index, rows.length - 1)]
      // An edit can move the selected account to the top of the recently updated list.
      selected.value = next?.id ?? ''
      await nextTick()
      if (accountList.value) accountList.value.scrollTop = position.scrollTop
    }
    notify(id ? '已保存' : '账号已删除')
  } catch (e) {
    pendingRefresh.value = { id, position, error: String(e) || '无法读取账号库' }
  } finally {
    busy.value = false
  }
}
async function commit(account?: Account) {
  if (busy.value || readOnly.value || pendingRefresh.value) return
  busy.value = true
  error.value = ''
  let id = ''
  try {
    if (account) id = await invoke<string>('save', { account })
    else {
      if (!draft.value || modal.value !== 'delete') return
      await invoke('remove', {
        id: draft.value.id,
        revision: draft.value.revision,
        linked: deleteLinkedCount.value,
      })
    }
  } catch (e) {
    error.value = String(e)
    return
  } finally {
    busy.value = false
  }
  const position =
    account && !account.id
      ? undefined
      : {
          index: Math.max(
            0,
            results.value.findIndex((a) => a.id === selected.value),
          ),
          scrollTop: accountList.value?.scrollTop ?? 0,
        }
  // The write is final. Invalidate even in-flight detail reads before refreshing the list.
  close()
  ++request
  detail.value = undefined
  loadError.value = ''
  listing.value = { items: [], damaged: 0, filters: listing.value.filters }
  await reload(id, position)
}
async function lock() {
  if (busy.value) return
  busy.value = true
  try {
    await invoke('lock')
    ++request
    emit('locked')
  } catch (e) {
    notify(String(e))
  } finally {
    busy.value = false
  }
}
async function move() {
  const recovering = modal.value === 'recover'
  if (busy.value || recovering !== readOnly.value) return
  busy.value = true
  error.value = ''
  try {
    const path = await pick(true)
    if (!path) return
    if (recovering) {
      listing.value = await invoke<Listing>('recover_as', { path })
      await read(selected.value)
    } else {
      await invoke('save_as', { path })
    }
    emit('moved', path)
    close()
    notify('已切换到新账号库')
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
function shortcut(e: KeyboardEvent) {
  if (!(e.metaKey || e.ctrlKey) || modal.value || busy.value) return
  const k = e.key.toLowerCase()
  if (!['f', 'n', 'l'].includes(k)) return
  e.preventDefault()
  if (k === 'f') search.value?.select()
  if (k === 'n') add()
  if (k === 'l') lock()
}
const updateDay = () => (today.value = day())
let timer: number
onMounted(() => {
  timer = window.setInterval(updateDay, 15000)
  window.addEventListener('focus', updateDay)
  window.addEventListener('keydown', shortcut)
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('focus', updateDay)
  window.removeEventListener('keydown', shortcut)
})
function openAccountModal(action: 'edit' | 'status' | 'delete', target: StatusTarget = -1) {
  const account = detail.value
  if (!account || readOnly.value) return
  // Date-based filters can replace the selected detail while the dialog is open.
  draft.value = account
  statusTarget.value = target
  deleteLinkedCount.value = action === 'delete' && account.kind === 'email' ? linked.value.length : 0
  modal.value = action
}
</script>

<template>
  <main class="app">
    <aside>
      <div class="brand"><img src="/mark.svg" alt="" width="39" /><strong>钥簿</strong></div>
      <nav>
        <button
          v-for="s in sections"
          :key="s.id"
          :class="{ current: section === s.id }"
          :disabled="!!pendingRefresh"
          @click="navigate(s.id)"
        >
          <component :is="s.icon" />{{ s.label }}
          <span
            v-if="!pendingRefresh"
            class="end count"
            :class="{ warning: s.id === 'due' && groups.due.length }"
            >{{ groups[s.id].length }}</span
          >
        </button>
      </nav>
      <section v-if="saved.length || filterDamage" class="saved-filters" aria-label="已保存的筛选">
        <h3>已保存的筛选</h3>
        <div class="scroll">
          <button
            v-for="item in saved"
            :key="item.id"
            :title="item.name"
            :class="{ current: activeFilter?.id === item.id }"
            :aria-pressed="activeFilter?.id === item.id"
            :disabled="!!pendingRefresh"
            @click="apply(item.conditions, item.id)"
          >
            <Bookmark /><span class="truncate">{{ item.name }}</span>
          </button>
          <p v-if="filterDamage" class="error">部分筛选方案无法读取</p>
        </div>
      </section>
      <div class="side-bottom">
        <button @click="modal = 'generate'"><Dices />密码生成器</button>
        <button :disabled="!!pendingRefresh" @click="modal = 'settings'"><Settings2 />设置</button>
        <button class="lock" :disabled="busy" @click="lock"><LockKeyhole />锁定账号库</button>
      </div>
    </aside>
    <section v-if="!pendingRefresh" class="directory">
      <div class="tools stack">
        <div class="row">
          <h1>{{ sectionName }}</h1>
          <button
            class="icon end"
            title="导出当前列表为 KDBX"
            aria-label="导出当前列表为 KDBX"
            :disabled="!results.length || busy"
            @click="modal = 'export'"
          >
            <Download />
          </button>
          <button v-if="!readOnly" class="primary" @click="add()"><Plus />添加账号</button>
        </div>
        <div v-if="readOnly" class="recovery-notice" role="alert">
          <div class="row"><CircleAlert />只读 · {{ listing.damaged }} 条记录无法读取</div>
          <button v-if="items.length" class="link" @click="modal = 'recover'">
            恢复到新库<ChevronRight />
          </button>
        </div>
        <div class="row">
          <div class="input-wrap grow">
            <Search />
            <input
              placeholder="搜索名称、账号、状态"
              aria-label="搜索"
              v-model="query"
              ref="search"
              @keydown.esc="query = ''"
            />
            <button v-if="query" class="icon" title="清空" @click="query = ''"><X /></button>
          </div>
          <button
            class="filter"
            :class="{ chosen: activeCount }"
            title="筛选账号"
            @click="modal = 'filters'"
          >
            <SlidersHorizontal /><span v-if="activeCount">{{ activeCount }}</span>
          </button>
        </div>
        <div class="row result-info">
          <small>{{ results.length }} 个账号</small>
          <button class="link" v-if="activeCount" @click="apply(emptyConditions())">清除筛选</button>
          <Choice
            class="end"
            label="排序"
            compact
            v-model="sort"
            :options="[
              ['updated', '最近更新'],
              ['created', '最近添加'],
              ['name', '名称排序'],
            ]"
          >
            <ArrowDownWideNarrow />
          </Choice>
        </div>
      </div>
      <div class="scroll list" v-if="results.length" ref="accountList">
        <button
          class="account"
          v-for="a in results"
          :key="a.id"
          :class="{ selected: a.id === selected }"
          @click="selected = a.id"
        >
          <Avatar :icon="a.icon" :name="a.name" :kind="a.kind" />
          <span class="grow">
            <span class="row"
              ><strong class="truncate">{{ a.name }}</strong
              ><CircleAlert v-if="overdue(a, today)" class="alert" aria-label="状态已到期"
            /></span>
            <small class="truncate">{{ a.login }}</small>
          </span>
          <span class="account-indicators">
            <StatusIcon v-for="kind in fixedStatuses" :key="kind" :kind="kind" :status="a[kind]" />
          </span>
        </button>
      </div>
      <div class="empty" v-else>
        <SearchX v-if="activeCount || query" /><Bell v-else-if="section === 'due'" /><BookKey v-else />
        <p>
          {{ activeCount || query ? '没有匹配的账号' : section === 'due' ? '暂无到期提醒' : '暂无账号' }}
        </p>
        <button v-if="activeCount || query" class="link" @click="reset">重置搜索与筛选</button>
      </div>
    </section>
    <section v-if="pendingRefresh" class="empty welcome refresh-state">
      <template v-if="pendingRefresh.error">
        <CircleAlert />
        <h2>{{ pendingRefresh.id ? '已保存修改' : '账号已删除' }}，列表刷新失败</h2>
        <p class="error" role="alert">{{ pendingRefresh.error }}</p>
        <button
          class="primary"
          :disabled="busy"
          @click="reload(pendingRefresh.id, pendingRefresh.position)"
        >
          <RefreshCw />重新加载
        </button>
      </template>
      <p v-else role="status">正在刷新账号列表…</p>
    </section>
    <Detail
      v-else-if="detail"
      :key="detail.id + ':' + detail.revision"
      :account="detail"
      :linked="linked"
      :today="today"
      :read-only="readOnly"
      @edit="openAccountModal('edit')"
      @remove="openAccountModal('delete')"
      @status="openAccountModal('status', $event)"
      @go="go"
      @child="add(items.find((a) => a.id === selected))"
    />
    <div v-else class="empty welcome">
      <template v-if="loadError"
        ><p class="error">{{ loadError }}</p>
        <button @click="read(selected)"><RefreshCw />重试</button></template
      >
      <template v-else-if="readOnly && !items.length">
        <CircleAlert />
        <h2>没有可恢复的账号</h2>
        <p>原文件已保留。请锁定后打开其他账号库或备份。</p>
      </template>
      <template v-else-if="!items.length">
        <img src="/mark.svg" alt="" width="72" />
        <h2>添加第一个账号</h2>
        <p>先录入邮箱，或单独保存一个平台账号。</p>
        <button class="primary" @click="add()"><Plus />添加账号</button>
      </template>
      <template v-else
        ><BookKey />
        <p>{{ selected ? '正在读取…' : '选择账号查看详情' }}</p></template
      >
    </div>
  </main>

  <Editor
    v-if="modal === 'edit' && draft"
    :account="draft"
    :emails="groups.email"
    :services="serviceNames"
    :busy="busy"
    :error="error"
    @close="close"
    @submit="commit"
  />
  <StatusEditor
    v-if="modal === 'status' && draft"
    :account="draft"
    :target="statusTarget"
    :names="names"
    :busy="busy"
    :error="error"
    @close="close"
    @submit="commit"
  />
  <ExportDialog v-if="modal === 'export'" :read-only="readOnly" :accounts="results" @close="close" />
  <Filters
    v-if="modal === 'filters'"
    :model="criteria"
    :saved="saved"
    :selected-id="activeFilter?.id"
    :read-only="readOnly"
    @saved="storeFilter"
    @deleted="removeFilter"
    :candidates="candidates"
    :today="today"
    :services="serviceNames"
    :platforms="platforms"
    :names="names"
    @close="close"
    @apply="apply"
  />
  <Modal v-if="modal === 'delete' && draft" title="删除账号" small :busy="busy" @close="close">
    <div class="scroll stack">
      <p>确定永久删除「{{ draft.name }}」和对应的账号信息吗？此操作无法撤销。</p>
      <strong>{{ draft.login }}</strong>
      <p v-if="deleteLinkedCount">将解除与 {{ deleteLinkedCount }} 个平台账号的关联，平台账号会保留。</p>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
    <footer>
      <button class="end" :disabled="busy" @click="close">取消</button
      ><button class="danger" :disabled="busy" @click="commit()">确认删除</button>
    </footer>
  </Modal>
  <Modal v-if="modal === 'generate'" title="密码生成器" small @close="close">
    <div class="scroll"><Generator standalone /></div>
  </Modal>
  <Modal v-if="modal === 'recover'" title="恢复到新库" small :busy="busy" @close="close">
    <div class="scroll stack">
      <p>将 {{ items.length }} 个可读账号保存到新库并切换，继续使用原主密码。原文件保持不变。</p>
      <p class="muted">
        {{ listing.damaged }}
        条无法读取的记录不会写入新库。如果关联邮箱无法读取，平台账号会保留并解除关联。
      </p>
      <p class="error" v-if="error" role="alert">{{ error }}</p>
    </div>
    <footer>
      <button class="end" :disabled="busy" @click="close">取消</button>
      <button class="primary" :disabled="busy" @click="move"><FolderInput />选择新位置</button>
    </footer>
  </Modal>
  <Modal v-if="modal === 'settings'" title="设置" :busy="busy" @close="close">
    <div class="scroll stack">
      <h3>外观</h3>
      <div class="segmented">
        <button
          v-for="[id, label, icon] in themes"
          :key="id"
          :class="{ active: theme === id }"
          @click="theme = id"
        >
          <component :is="icon" />{{ label }}
        </button>
      </div>
      <h3 class="row"><Database />本地账号库</h3>
      <button class="path-text" title="复制路径" @click="copy(path, '路径')">{{ path }}</button>
      <small v-if="message">{{ message }}</small>
      <p v-if="readOnly" class="muted">当前账号库为只读，{{ listing.damaged }} 条记录无法读取。</p>
      <p v-else class="muted">
        另存后将使用新位置，原文件保留。要打开其他账号库，请先锁定，再点击解锁页的文件名。
      </p>
      <p class="error" v-if="error">{{ error }}</p>
      <div class="row">
        <button v-if="readOnly && items.length" :disabled="busy" @click="modal = 'recover'">
          <FolderInput />恢复到新库
        </button>
        <button v-if="!readOnly" :disabled="busy" @click="move"><FolderInput />另存并切换</button
        ><button class="end" :disabled="busy" @click="lock"><LockKeyhole />立即锁定</button>
      </div>
    </div>
  </Modal>
</template>
