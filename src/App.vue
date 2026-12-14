<script setup lang="ts">
import Choice from './Choice.vue'
import { ref, onMounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import {
  ChevronDown,
  Database,
  FolderOpen,
  Plus,
  LockKeyhole,
  ArrowRight,
  Eye,
  EyeOff,
} from '@lucide/vue'
import Workspace from './Workspace.vue'
import { pick, message, theme } from './ui'
import type { Listing } from './model'

const data = ref<Listing | null>(null)
const path = ref(localStorage.getItem('lastPath') || '')
const create = ref(false)
const password = ref('')
const confirm = ref('')
const visible = ref(false)
const error = ref('')
const busy = ref(false)
function select(file: string, fresh: boolean) {
  path.value = file
  create.value = fresh
  error.value = password.value = confirm.value = ''
  visible.value = false
}
async function choose(mode: 'open' | 'new' | 'default') {
  try {
    if (mode === 'default') {
      const [file, exists] = await invoke<[string, boolean]>('default_file')
      select(file, !exists)
    } else {
      const file = await pick(mode === 'new')
      if (file) select(file, mode === 'new')
    }
  } catch (e) {
    error.value = String(e)
  }
}
onMounted(async () => {
  busy.value = true
  try {
    await invoke('lock')
    if (!path.value) await choose('default')
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
})
function remember(file: string) {
  path.value = file
  localStorage.setItem('lastPath', file)
}
async function enter() {
  if (busy.value) return
  visible.value = false
  if (create.value && password.value !== confirm.value) {
    error.value = '两次输入的主密码不一致'
    return
  }
  error.value = ''
  busy.value = true
  try {
    data.value = await invoke<Listing>('enter', {
      path: path.value,
      password: password.value,
      create: create.value,
    })
    select(path.value, false)
    remember(path.value)
  } catch (e) {
    if (!create.value) password.value = ''
    error.value = String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Workspace v-if="data" :initial="data" :path="path" @locked="data = null" @moved="remember" />
  <main v-else class="gate">
    <div class="gate-corner">
      <Choice
        label="主题"
        compact
        v-model="theme"
        :options="[
          ['system', '跟随系统'],
          ['light', '浅色'],
          ['dark', '深色'],
        ]"
      />
    </div>
    <form class="gate-box" @submit.prevent="enter">
      <img src="/mark.svg" width="68" height="68" alt="" />
      <h1>钥簿</h1>
      <p>{{ create ? '为本地账号库设置主密码' : '输入主密码，解锁本地账号库' }}</p>
      <fieldset :disabled="busy">
        <div class="input-wrap">
          <LockKeyhole /><input
            required
            autofocus
            :type="visible ? 'text' : 'password'"
            placeholder="主密码"
            aria-label="主密码"
            autocomplete="off"
            v-model="password"
          />
          <button
            class="icon"
            type="button"
            :title="visible ? '隐藏主密码' : '显示主密码'"
            @click="visible = !visible"
          >
            <EyeOff v-if="visible" /><Eye v-else />
          </button>
        </div>
        <input
          v-if="create"
          required
          :type="visible ? 'text' : 'password'"
          placeholder="确认主密码"
          aria-label="确认主密码"
          autocomplete="off"
          v-model="confirm"
        />
        <small v-if="create">至少 8 个字符。忘记主密码将无法恢复数据。</small>
        <p class="error" role="alert" v-if="error">{{ error }}</p>
        <button class="primary" :disabled="!path || busy">
          {{ busy ? '请稍候…' : create ? '创建账号库' : '解锁' }} <ArrowRight />
        </button>
        <details class="path">
          <summary>
            <Database /><span class="truncate" :title="path">{{
              path.split(/[\\/]/).pop() || '选择账号库'
            }}</span
            ><ChevronDown />
          </summary>
          <div class="path-text">{{ path }}</div>
          <div class="row">
            <button type="button" @click="choose('open')"><FolderOpen />打开</button>
            <button type="button" @click="choose('new')"><Plus />新建</button>
            <button type="button" @click="choose('default')">默认位置</button>
          </div>
        </details>
      </fieldset>
    </form>
  </main>
  <div class="toast" v-if="message" role="status">{{ message }}</div>
</template>
