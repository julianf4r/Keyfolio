import { day, due, overdue, type Summary } from './model'
import { serviceName } from './services'
import { parseDate } from './calendar'

export const fields = {
  service: '账号类型',
  loginStatus: '登录状态',
  distributionStatus: '分发状态',
  status: '自定义状态',
  kind: '账号类别',
  name: '名称',
  login: '账号名',
  platform: '关联平台',
  reminder: '到期提醒',
  hasTotp: 'TOTP',
  hasCodes: '备用码',
  hasPhone: '辅助电话',
  hasRecovery: '辅助邮箱',
  created: '添加日期',
  updated: '更新日期',
} as const

export type Field = keyof typeof fields
export type Mode = 'all' | 'any'
export type Rule = {
  field: Field
  op: string
  value: string
  end?: string
  expiry?: string
}
export type Group = { mode: Mode; rules: Rule[] }
export type Conditions = { mode: Mode; groups: Group[] }
export type SavedFilter = { id: string; revision: number; name: string; conditions: Conditions }

// Object key order can change after a round trip through SQLite and Tauri.
export function sameConditions(a: Conditions, b: Conditions) {
  const keys = ['mode', 'groups', 'rules', 'field', 'op', 'value', 'expiry', 'end']
  return JSON.stringify(a, keys) === JSON.stringify(b, keys)
}

export function usableFilter({ conditions }: SavedFilter) {
  const mode = (m: Mode) => m === 'all' || m === 'any'
  return (
    mode(conditions?.mode) &&
    Array.isArray(conditions.groups) &&
    conditions.groups.length > 0 &&
    conditions.groups.every(
      (g) =>
        mode(g?.mode) &&
        Array.isArray(g.rules) &&
        g.rules.length > 0 &&
        g.rules.every(
          (r) =>
            typeof r?.field === 'string' &&
            Object.hasOwn(fields, r.field) &&
            operators(r.field).some(([op]) => op === r.op) &&
            typeof r.value === 'string' &&
            (r.end === undefined || typeof r.end === 'string') &&
            (r.expiry === undefined || ['', 'due', 'future', 'none'].includes(r.expiry)) &&
            complete(r),
        ),
    )
  )
}
export const emptyConditions = (): Conditions => ({ mode: 'all', groups: [] })
export const ruleCount = (f: Conditions) => f.groups.reduce((n, g) => n + g.rules.length, 0)
export const isDate = (field: Field) => field === 'created' || field === 'updated'
export const isText = (r: Rule) => r.field === 'name' || r.field === 'login' || isTextKeyword(r.op)
const equality = [
  ['is', '是'],
  ['not', '不是'],
] as const

const membership = [
  ['has', '包含'],
  ['lacks', '不包含'],
] as const

export function operators(field: Field) {
  if (isDate(field))
    return [
      ['range', '介于'],
      ['is', '是'],
      ['not', '不是'],
      ['from', '不早于'],
      ['until', '不晚于'],
    ] as const
  if (field === 'platform') return membership
  if (field === 'status')
    return [...membership, ['keyword', '含关键词'], ['notKeyword', '不含关键词']] as const
  if (field === 'name' || field === 'login')
    return [['keyword', '包含'], ['notKeyword', '不包含'], ...equality] as const
  return equality
}

export function newRule(field: Field = 'service'): Rule {
  return { field, op: operators(field)[0][0], value: '' }
}

export function complete(r: Rule) {
  if (!r.value.trim()) return false
  if (!isDate(r.field)) return true
  return (
    !!parseDate(r.value) && (r.op !== 'range' || (!!r.end && !!parseDate(r.end) && r.value <= r.end))
  )
}

// Select values for user-defined names are prefixed to keep them distinct from special options.
export const named = (name: string) => '+' + name

export function platformLinks(platforms: Summary[]) {
  const byEmail = new Map<string, Set<string>>()
  const services = new Set<string>()
  for (const account of platforms) {
    const name = serviceName(account)
    if (name) services.add(name)
    if (!account.parent) continue
    const linked = byEmail.get(account.parent) ?? new Set<string>()
    linked.add(named(name).toLowerCase())
    byEmail.set(account.parent, linked)
  }
  return { byEmail, services: [...services].sort() }
}
export type PlatformLinks = ReturnType<typeof platformLinks>

function matchesRule(a: Summary, r: Rule, today: string, platforms?: PlatformLinks): boolean {
  const { field, op, value } = r
  const test = (equal: boolean) =>
    op === 'not' || op === 'lacks' || op === 'notKeyword' ? !equal : equal
  switch (field) {
    case 'service':
      return test(named(serviceName(a)).toLowerCase() === value.toLowerCase())
    case 'kind':
      return test(a.kind === value)
    case 'loginStatus':
    case 'distributionStatus':
      return test((a[field]?.name ?? '-') === value)
    case 'name':
    case 'login': {
      const text = a[field].toLowerCase()
      const target = value.trim().toLowerCase()
      return test(isTextKeyword(op) ? text.includes(target) : text === target)
    }
    case 'platform': {
      if (a.kind !== 'email') return false
      const linked = platforms?.byEmail.get(a.id)
      return test(value === '*' ? !!linked?.size : !!linked?.has(value.toLowerCase()))
    }
    case 'reminder':
      return test(overdue(a, today) === (value === 'due'))
    case 'status':
      // Name and expiry apply to one status. Negate the entire membership test.
      return test(
        a.statuses.some((s) => {
          const found = isTextKeyword(op)
            ? s.name.toLowerCase().includes(value.trim().toLowerCase())
            : value === '*' || named(s.name) === value
          if (!found) return false
          if (r.expiry === 'due') return due(s, today)
          if (r.expiry === 'future') return s.expires > today
          if (r.expiry === 'none') return !s.expires
          return true
        }),
      )
    case 'created':
    case 'updated': {
      const date = day(new Date(a[field]))
      if (op === 'range') return date >= value && !!r.end && date <= r.end
      if (op === 'from') return date >= value
      if (op === 'until') return date <= value
      return test(date === value)
    }
    default:
      return test(a[field] === (value === 'yes'))
  }
}

function isTextKeyword(op: string) {
  return op === 'keyword' || op === 'notKeyword'
}
function combine<T>(mode: Mode, values: T[], predicate: (value: T) => boolean) {
  return mode === 'all' ? values.every(predicate) : values.some(predicate)
}
export function matches(a: Summary, f: Conditions, today: string, platforms?: PlatformLinks) {
  return (
    !f.groups.length ||
    combine(f.mode, f.groups, (group) =>
      combine(group.mode, group.rules, (rule) => matchesRule(a, rule, today, platforms)),
    )
  )
}
