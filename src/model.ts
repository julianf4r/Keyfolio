export type Kind = 'email' | 'platform'
export type Section = 'all' | Kind | 'due'
export const fixedStatuses = ['loginStatus', 'distributionStatus'] as const
export type FixedStatus = (typeof fixedStatuses)[number]
export type StatusTarget = number | FixedStatus
export const statusConfig = {
  loginStatus: {
    label: '登录状态',
    noteField: 'loginStatusNote',
    values: ['正常登录', '无法登录', '已注销'],
  },
  distributionStatus: {
    label: '分发状态',
    noteField: 'distributionStatusNote',
    values: ['可分发', '自用', '不可用', '等待处理', '放弃', '已转交'],
  },
} as const
export function statusOptions(kind: FixedStatus) {
  return statusConfig[kind].values.map((name) => [name, name] as const)
}
type StatusInfo = { name: string; changed: string; expires: string }
export type Status = StatusInfo & { note: string }
export type StatusSummary = StatusInfo & { hasNote: boolean }
interface Base {
  id: string
  name: string
  login: string
  kind: Kind
  icon: string
  parent: string
  statuses: StatusSummary[]
  loginStatus: StatusSummary | null
  distributionStatus: StatusSummary | null
  created: string
  updated: string
}
export interface Summary extends Base {
  hasTotp: boolean
  hasCodes: boolean
  hasPhone: boolean
  hasRecovery: boolean
}
export interface Listing {
  items: Summary[]
  damaged: number
}
export type EditableField = 'password' | 'totp' | 'codes' | 'phone' | 'recovery' | 'notes'
export type PrivateField =
  | EditableField
  | { code: number }
  | { statusNote: number }
  | (typeof statusConfig)[FixedStatus]['noteField']
export function statusNoteField(target: StatusTarget): PrivateField {
  return typeof target === 'number' ? { statusNote: target } : statusConfig[target].noteField
}
export interface Account extends Summary, Partial<Record<EditableField, string>> {
  hasPassword: boolean
  hasNotes: boolean
  statusChange?: { target?: FixedStatus; index: number | null; value: Status | null }
  revision: number
}
export function blank(kind: Kind, parent?: Summary): Account {
  return {
    id: '',
    name: '',
    kind,
    login: parent?.login ?? '',
    parent: parent?.id ?? '',
    icon: '',
    hasPassword: false,
    hasTotp: false,
    hasCodes: false,
    hasPhone: false,
    hasRecovery: false,
    hasNotes: false,
    created: '',
    updated: '',
    revision: 0,
    statuses: [],
    loginStatus: null,
    distributionStatus: null,
  }
}
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function day(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
export function dateTime(value: string) {
  const d = new Date(value)
  return day(d) + ' ' + d.toTimeString().slice(0, 5)
}
export const due = (s: StatusInfo, today: string) => !!s.expires && s.expires <= today
export const overdue = (a: Base, today: string) =>
  (a.distributionStatus?.name === '等待处理' && due(a.distributionStatus, today)) ||
  a.statuses.some((s) => due(s, today))
export function filters() {
  return {
    loginStatus: '',
    distributionStatus: '',
    status: '',
    parent: '',
    otp: '',
    recovery: '',
    codes: '',
    since: '',
    until: '',
    expires: '',
  }
}
export function matches(a: Summary, f: ReturnType<typeof filters>, today: string) {
  for (const kind of fixedStatuses) {
    if (f[kind] && f[kind] !== (a[kind]?.name ?? '-')) return false
  }
  if (f.parent && (a.kind !== 'platform' || (f.parent === 'none' ? a.parent : a.parent !== f.parent)))
    return false
  if (f.status === '-' && a.statuses.length) return false
  if ((f.status && f.status !== '-') || f.expires) {
    if (
      !a.statuses.some(
        (s) =>
          (!f.status || f.status === '+' + s.name) &&
          (!f.expires ||
            (f.expires === 'due'
              ? due(s, today)
              : f.expires === 'future'
                ? s.expires > today
                : !s.expires)),
      )
    )
      return false
  }
  if (f.otp && (f.otp === 'yes') !== a.hasTotp) return false
  if (f.codes && (f.codes === 'yes') !== a.hasCodes) return false
  if (
    (f.recovery === 'phone' && !a.hasPhone) ||
    (f.recovery === 'mail' && !a.hasRecovery) ||
    (f.recovery === 'none' && (a.hasPhone || a.hasRecovery))
  )
    return false
  const created = day(new Date(a.created))
  return (!f.since || created >= f.since) && (!f.until || created <= f.until)
}

export const minPasswordLength = 8
export const maxPasswordLength = 128
export const classes = [
  ['大写字母', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
  ['小写字母', 'abcdefghijklmnopqrstuvwxyz'],
  ['数字', '0123456789'],
  ['符号', '!@#$%^&*()-_=+[]{}:,.?/~'],
] as const
function randomIndex(size: number) {
  const values = new Uint32Array(1)
  const limit = Math.floor(2 ** 32 / size) * size
  do {
    crypto.getRandomValues(values)
  } while (values[0] >= limit)
  return values[0] % size
}
export function generate(length: number, enabled: boolean[], clear: boolean) {
  const groups = classes
    .filter((_, i) => enabled[i])
    .map(([, chars]) => (clear ? chars.replace(/[Il1O0o]/g, '') : chars))
  if (
    !groups.length ||
    !Number.isInteger(length) ||
    length < minPasswordLength ||
    length > maxPasswordLength
  )
    return ''
  const pick = (group: string) => group[randomIndex(group.length)]
  const out = groups.map(pick)
  const all = groups.join('')
  while (out.length < length) out.push(pick(all))
  for (let i = length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.join('')
}
