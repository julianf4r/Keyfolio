<script setup lang="ts">
import { ref } from 'vue'
import Modal from './Modal.vue'
import { filters, type Summary } from './model'
const props = defineProps<{ model: ReturnType<typeof filters>; names: string[]; emails: Summary[] }>()
defineEmits<{ close: []; apply: [value: ReturnType<typeof filters>] }>()
const f = ref({ ...props.model })
</script>
<template>
  <Modal title="筛选账号" @close="$emit('close')">
    <form class="modal-form" @submit.prevent="$emit('apply', f)">
      <div class="scroll stack">
        <div class="two">
          <label
            >当前状态
            <select v-model="f.status" @change="f.status === '-' && (f.expires = '')">
              <option value="">所有状态</option>
              <option value="-">无状态</option>
              <option v-for="name in names" :key="name" :value="'+' + name">{{ name }}</option>
            </select>
          </label>
          <label
            >状态期限
            <select v-model="f.expires" :disabled="f.status === '-'">
              <option value="">不限</option>
              <option value="due">已到期</option>
              <option value="future">未到期</option>
              <option value="none">无期限</option>
            </select>
          </label>
        </div>
        <label
          >平台账号的关联邮箱
          <select v-model="f.parent">
            <option value="">不限</option>
            <option value="none">未关联邮箱</option>
            <option v-for="a in emails" :key="a.id" :value="a.id">{{ a.name }} · {{ a.login }}</option>
          </select>
        </label>
        <div class="two">
          <label v-for="k in ['otp', 'codes'] as const" :key="k"
            >{{ k === 'otp' ? 'TOTP' : '备用码' }}
            <select v-model="f[k]">
              <option value="">不限</option>
              <option value="yes">已设置</option>
              <option value="no">未设置</option>
            </select>
          </label>
        </div>
        <label
          >辅助信息
          <select v-model="f.recovery">
            <option value="">不限</option>
            <option value="phone">有辅助电话</option>
            <option value="mail">有辅助邮箱</option>
            <option value="none">均未设置</option>
          </select>
        </label>
        <div class="two">
          <label>添加日期从<input type="date" v-model="f.since" :max="f.until" /></label>
          <label>至<input type="date" v-model="f.until" :min="f.since" /></label>
        </div>
      </div>
      <footer>
        <button type="button" @click="f = filters()">重置</button>
        <button class="primary end">应用筛选</button>
      </footer>
    </form>
  </Modal>
</template>
