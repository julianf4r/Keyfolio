<script setup lang="ts">
import Choice from './Choice.vue'
import { computed, ref } from 'vue'
import { Dices, Upload, ChevronDown, Link2 } from '@lucide/vue'
import Modal from './Modal.vue'
import Generator from './Generator.vue'
import PrivateInput from './PrivateInput.vue'
import Avatar from './Avatar.vue'
import { clone, type Account, type Summary } from './model'
import { emailServices, platformServices, serviceIcon, serviceName } from './services'
const props = defineProps<{
  account: Account
  emails: Summary[]
  services: string[]
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; submit: [value: Account] }>()
const parents = computed(
  () =>
    [
      ['', '不关联'],
      ...props.emails.map((email) => [email.id, email.name + ' · ' + email.login] as const),
    ] as const,
)
const form = ref(clone(props.account))
const originalService = serviceName(props.account)
if (form.value.id) form.value.service = originalService
const service = computed({
  get: () => serviceName(form.value),
  set: (value: string) => {
    form.value.service = value
  },
})
function submit() {
  if (!props.busy && !uploading.value) emit('submit', { ...form.value, service: service.value.trim() })
}
const editable = [
  'kind',
  'icon',
  'name',
  'login',
  'parent',
  'password',
  'totp',
  'codes',
  'phone',
  'recovery',
  'notes',
] as const
const dirty = computed(
  () =>
    service.value.trim() !== originalService ||
    editable.some((key) => form.value[key] !== props.account[key]),
)
const securityOpen = ref(false)
const auxiliaryOpen = ref(false)
let loginEdited = !!props.account.id
function associate(parent: string) {
  form.value.parent = parent
  if (!loginEdited) form.value.login = props.emails.find((a) => a.id === parent)?.login ?? ''
}
function present(value: string | undefined, saved: boolean) {
  return value === undefined ? saved : !!value
}
const generator = ref(false)
const icons = ref(false)
const imageError = ref('')
const uploading = ref(false)
const group = computed(() => (form.value.kind === 'email' ? emailServices : platformServices))
const serviceOptions = computed(() =>
  Array.from(new Set([...group.value, ...props.services]), (s) => [s, s] as const),
)
function selectIcon(name: string) {
  if (group.value.includes(name) && !form.value.name.trim()) form.value.name = name
  form.value.icon = name
  icons.value = false
  imageError.value = ''
}
async function upload(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    imageError.value = '请选择不超过 5 MB 的 PNG、JPEG 或 WebP 图片'
    return
  }
  const url = URL.createObjectURL(file)
  uploading.value = true
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const scale = 128 / Math.max(image.width, image.height)
    const w = image.width * scale,
      h = image.height * scale
    canvas.getContext('2d')!.drawImage(image, (128 - w) / 2, (128 - h) / 2, w, h)
    selectIcon(canvas.toDataURL('image/png'))
  } catch {
    imageError.value = '图片无法读取，请换一张图片'
  } finally {
    URL.revokeObjectURL(url)
    uploading.value = false
  }
}
function selectEmail() {
  form.value.kind = 'email'
  associate('')
}
function applyPassword(password: string) {
  form.value.password = password
  generator.value = false
}
</script>
<template>
  <Modal
    v-slot="{ requestClose }"
    :dirty="dirty"
    :title="form.id ? '编辑账号' : '添加账号'"
    :busy="busy"
    @close="$emit('close')"
  >
    <form class="modal-form" autocomplete="off" @submit.prevent="submit">
      <div class="scroll">
        <fieldset class="stack" :disabled="busy">
          <div v-if="!form.id" class="segmented">
            <button type="button" :class="{ active: form.kind === 'email' }" @click="selectEmail">
              邮箱账号
            </button>
            <button
              type="button"
              :class="{ active: form.kind === 'platform' }"
              @click="form.kind = 'platform'"
            >
              平台账号
            </button>
          </div>
          <div class="row">
            <button type="button" class="pick-icon" title="选择图标" @click="icons = !icons">
              <Avatar :icon="form.icon" :name="form.name" :kind="form.kind" /><ChevronDown />
            </button>
            <label class="grow"
              >名称<input
                required
                maxlength="100"
                autofocus
                v-model="form.name"
                :placeholder="form.kind === 'email' ? '如 Gmail' : '如 Instagram'"
            /></label>
            <label class="grow"
              >服务类型
              <Choice
                editable
                optional
                label="服务类型"
                placeholder="未设置"
                v-model="service"
                :options="serviceOptions"
              />
            </label>
          </div>
          <div v-if="icons" class="panel stack">
            <div class="choices">
              <button
                type="button"
                v-for="s in group"
                :key="s"
                class="icon-choice"
                :class="{ chosen: (form.icon || serviceIcon(form.name)) === s }"
                :title="s"
                @click="selectIcon(s)"
              >
                <Avatar :icon="s" :name="s" />
              </button>
            </div>
            <div class="row">
              <label class="btn"
                ><Upload />导入图片<input
                  class="file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  @change="upload"
              /></label>
              <button type="button" @click="selectIcon('')">自动匹配</button>
            </div>
            <small class="error" v-if="imageError">{{ imageError }}</small>
          </div>
          <label v-if="form.kind === 'platform'">
            <span class="row"><Link2 />关联邮箱</span>
            <Choice
              label="关联邮箱"
              :model-value="form.parent"
              @update:model-value="associate"
              :options="parents"
            />
          </label>
          <label
            >{{ form.kind === 'email' ? '邮箱地址' : '账号名' }}
            <input
              required
              :type="form.kind === 'email' ? 'email' : 'text'"
              spellcheck="false"
              v-model="form.login"
              @input="loginEdited = true"
              :placeholder="form.kind === 'email' ? 'name@example.com' : '用户名或邮箱地址'"
            />
          </label>
          <div class="stack compact">
            <div class="row">
              <label for="password">密码</label>
              <button class="link end" type="button" @click="generator = !generator">
                <Dices />生成密码
              </button>
            </div>
            <PrivateInput
              field="password"
              label="密码"
              :account="account"
              :saved="account.hasPassword"
              v-model="form.password"
            />
          </div>
          <Generator v-if="generator" @use="applyPassword" />
          <details @toggle="securityOpen = ($event.target as HTMLDetailsElement).open">
            <summary>
              <ChevronDown />双重验证与备用码<span
                v-if="present(form.totp, account.hasTotp) || present(form.codes, account.hasCodes)"
                class="badge"
                >已填写</span
              >
            </summary>
            <div v-if="securityOpen" class="stack inset">
              <label for="totp">TOTP 密钥</label>
              <PrivateInput
                field="totp"
                label="TOTP 密钥"
                :account="account"
                :saved="account.hasTotp"
                v-model="form.totp"
              />
              <label for="codes">备用码</label>
              <PrivateInput
                field="codes"
                label="备用码"
                :account="account"
                :saved="account.hasCodes"
                v-model="form.codes"
              />
            </div>
          </details>
          <details @toggle="auxiliaryOpen = ($event.target as HTMLDetailsElement).open">
            <summary>
              <ChevronDown />辅助信息与备注<span
                v-if="
                  present(form.phone, account.hasPhone) ||
                  present(form.recovery, account.hasRecovery) ||
                  present(form.notes, account.hasNotes)
                "
                class="badge"
                >已填写</span
              >
            </summary>
            <div class="stack inset">
              <div class="two">
                <label
                  >辅助电话<PrivateInput
                    v-if="auxiliaryOpen"
                    field="phone"
                    label="辅助电话"
                    :account="account"
                    :saved="account.hasPhone"
                    v-model="form.phone"
                /></label>
                <label
                  >辅助邮箱<PrivateInput
                    v-if="auxiliaryOpen || form.recovery !== undefined"
                    field="recovery"
                    label="辅助邮箱"
                    :account="account"
                    :saved="account.hasRecovery"
                    v-model="form.recovery"
                /></label>
              </div>
              <label
                >备注<PrivateInput
                  v-if="auxiliaryOpen"
                  field="notes"
                  label="备注"
                  :account="account"
                  :saved="account.hasNotes"
                  v-model="form.notes"
              /></label>
            </div>
          </details>
        </fieldset>
      </div>
      <footer>
        <span class="error" v-if="error" role="alert">{{ error }}</span>
        <button type="button" class="end" :disabled="busy" @click="requestClose">取消</button>
        <button class="primary" :disabled="busy || uploading">
          {{ busy ? '保存中…' : '保存账号' }}
        </button>
      </footer>
    </form>
  </Modal>
</template>
