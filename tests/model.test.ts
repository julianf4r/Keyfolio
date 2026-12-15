import { expect, test } from 'vitest'
import { blank, day, generate, overdue, type Summary } from '../src/model'
import {
  complete,
  matches,
  platformLinks,
  ruleCount,
  sameConditions,
  usableFilter,
  emptyConditions,
  named,
  type Field,
  type Rule,
  type Conditions,
} from '../src/conditions'
import { exportGroups, serviceName } from '../src/services'

const account: Summary = {
  ...blank('platform'),
  name: 'Example',
  hasTotp: true,
  hasPhone: false,
  hasCodes: false,
  hasRecovery: true,
  parent: 'mail',
  created: new Date(2024, 2, 1, 0, 1).toISOString(),
  statuses: [
    { name: '待验证', changed: '2024-02-20', expires: '2024-03-01', hasNote: false },
    { name: '停用', changed: '2024-03-02', expires: '2024-04-03', hasNote: true },
  ],
}
const today = '2024-03-01'
test('KDBX 按服务分组并按名称排序，只传账号标识与版本，不改变当前列表', () => {
  const rows = [
    { ...account, id: 'z', name: 'Z', service: 'facebook', revision: 3 },
    { ...account, id: 'unknown', name: 'X', service: '' },
    { ...account, id: 'a', name: 'A', icon: 'Facebook' },
    { ...account, id: 'a2', name: 'A', service: 'Facebook' },
    { ...account, id: 'custom', name: 'Example', service: '自建服务' },
    { ...blank('email'), id: 'mail', name: 'Gmail 备用' },
  ]
  const groups = exportGroups(rows)
  expect(groups).toHaveLength(4)
  const byName = (name: string) => groups.find((g) => g.name === name)?.accounts
  expect(byName('Facebook')).toEqual([
    { id: 'a', revision: 0 },
    { id: 'a2', revision: 0 },
    { id: 'z', revision: 3 },
  ])
  expect(byName('未设置')).toEqual([{ id: 'unknown', revision: 0 }])
  expect(byName('自建服务')).toEqual([{ id: 'custom', revision: 0 }])
  expect(byName('Gmail')).toEqual([{ id: 'mail', revision: 0 }])
  expect(rows[0].id).toBe('z')
  expect(exportGroups([])).toEqual([])
})
test('按本地日期和到期日判断提醒', () => {
  expect(day(new Date(2024, 2, 1, 0, 1))).toBe(today)
  expect(overdue(account, '2024-02-29')).toBe(false)
  expect(overdue(account, today)).toBe(true)
  expect(overdue({ ...account, statuses: [] }, today)).toBe(false)
})
function all(...rules: Rule[]): Conditions {
  return { mode: 'all', groups: [{ mode: 'all', rules }] }
}
function rule(field: Field, value: string, op = 'is'): Rule {
  return { field, value, op }
}
test('已保存的方案按内容比较，跳过不完整或不支持的条件组', () => {
  const r = rule('status', named('待处理'), 'has')
  const original = all({ ...r, expiry: 'due' })
  const saved = { id: 'saved', revision: 1, name: '提醒', conditions: original }
  expect(usableFilter(saved)).toBe(true)
  expect(sameConditions(original, all({ expiry: 'due', ...r }))).toBe(true)
  expect(sameConditions(original, all({ ...r, expiry: 'future' }))).toBe(false)
  expect(sameConditions(original, { ...original, mode: 'any' })).toBe(false)
  for (const conditions of [
    emptyConditions(),
    all(),
    all(rule('service', '')),
    all(rule('status', '*', 'unknown')),
    all(rule('unknown' as Field, 'yes')),
    all(rule('created', '2025-02-29')),
    all({ ...r, expiry: 'unknown' }),
  ]) {
    expect(usableFilter({ ...saved, conditions })).toBe(false)
  }
})
test('完整状态名和期限匹配同一条记录，排除条件对整组状态取反', () => {
  const status = { ...rule('status', named('停用'), 'has'), expiry: 'due' }
  expect(matches(account, all(status), today)).toBe(false)
  expect(matches(account, all({ ...status, value: named('待验证') }), today)).toBe(true)
  expect(matches(account, all(rule('status', named('待验证'), 'lacks')), today)).toBe(false)
  expect(matches(account, all(rule('status', named('验证'), 'has')), today)).toBe(false)
  expect(matches(account, all(rule('status', '验证', 'keyword')), today)).toBe(true)
  expect(matches(account, all(rule('status', '验证', 'notKeyword')), today)).toBe(false)
  expect(matches(blank('email'), all(rule('status', '*', 'lacks')), today)).toBe(true)
  expect(
    matches(
      account,
      all(rule('status', named('停用'), 'has'), rule('status', named('待验证'), 'has')),
      today,
    ),
  ).toBe(true)
})
test('关联平台按邮箱汇总服务类型，排除条件检查所有关联账号', () => {
  const mail = { ...blank('email'), id: 'mail' }
  const other = { ...mail, id: 'other' }
  const empty = { ...mail, id: 'empty' }
  const links = platformLinks([
    { ...account, icon: 'Facebook' },
    { ...account, service: 'facebook' },
    { ...account, name: 'Instagram', service: 'Forum' },
    { ...account, parent: 'other', service: '', icon: 'Facebook' },
    { ...account, parent: '', service: 'X' },
  ])
  const has = rule('platform', named('Facebook'), 'has')
  const lacks = { ...has, op: 'lacks' }
  const filter = (...rules: Rule[]) =>
    [mail, other, empty, account].filter((a) => matches(a, all(...rules), today, links)).map((a) => a.id)
  expect(filter(has)).toEqual(['mail'])
  expect(filter(lacks)).toEqual(['other', 'empty'])
  expect(filter(has, rule('platform', named('forum'), 'has'))).toEqual(['mail'])
  expect(filter(rule('platform', named('Instagram'), 'has'))).toEqual([])
  expect(filter(rule('platform', named(''), 'has'))).toEqual(['other'])
  expect(filter(rule('platform', '*', 'has'))).toEqual(['mail', 'other'])
  expect(filter(rule('platform', '*', 'lacks'))).toEqual(['empty'])
  expect(links.services).toContain('Forum')
})
test('辅助信息和日期范围可以同时限制，边界包含当天', () => {
  const range = { ...rule('created', today, 'range'), end: today }
  const set = [
    rule('hasTotp', 'yes'),
    rule('hasCodes', 'no'),
    rule('hasRecovery', 'yes'),
    rule('hasPhone', 'no'),
    range,
  ]
  expect(matches(account, all(...set), today)).toBe(true)
  for (const mismatch of [
    rule('hasTotp', 'no'),
    rule('hasCodes', 'yes'),
    rule('hasPhone', 'yes'),
    rule('hasRecovery', 'no'),
    rule('created', '2024-03-02', 'from'),
    rule('created', '2024-02-29', 'until'),
  ]) {
    expect(matches(account, all(...set, mismatch), today)).toBe(false)
  }
  expect(complete(range)).toBe(true)
  expect(complete({ ...range, end: '2024-02-29' })).toBe(false)
  expect(complete({ ...range, end: '2024-02-30' })).toBe(false)
  expect(complete({ ...range, end: '' })).toBe(false)
})
test('明确指定或清空服务类型后不再从图标和名称推断', () => {
  const old = { ...account, icon: 'Outlook', name: 'Gmail 备用' }
  expect(serviceName(old)).toBe('Outlook')
  expect(serviceName({ ...old, icon: 'data:image/png;base64,abc' })).toBe('Gmail')
  expect(serviceName({ ...old, icon: '', name: 'Twitter' })).toBe('X')
  expect(serviceName({ ...old, service: '工作邮箱' })).toBe('工作邮箱')
  expect(serviceName({ ...old, service: '' })).toBe('')
  expect(matches({ ...old, service: '' }, all(rule('service', named(''))), today)).toBe(true)
  expect(matches(old, all(rule('service', named('Gmail'), 'not')), today)).toBe(true)
})
test('组内与组间独立组合，支持重复字段、未设置和排除值', () => {
  const status = { changed: '2024-02-20', expires: '', hasNote: false }
  const a = {
    ...account,
    service: 'Gmail',
    loginStatus: { ...status, name: '正常登录' },
    distributionStatus: { ...status, name: '自用' },
  }
  const f: Conditions = {
    mode: 'all',
    groups: [
      { mode: 'any', rules: [rule('service', named('Gmail')), rule('service', named('Outlook'))] },
      {
        mode: 'all',
        rules: [rule('loginStatus', '正常登录'), rule('distributionStatus', '不可用', 'not')],
      },
    ],
  }
  expect(ruleCount(f)).toBe(4)
  expect(matches(a, f, today)).toBe(true)
  expect(matches({ ...a, service: 'Facebook' }, f, today)).toBe(false)
  expect(matches({ ...a, loginStatus: null }, f, today)).toBe(false)
  expect(matches({ ...a, distributionStatus: { ...status, name: '不可用' } }, f, today)).toBe(false)
  expect(matches({ ...a, service: 'Facebook' }, { ...f, mode: 'any' }, today)).toBe(true)
  expect(matches(account, all(rule('loginStatus', '-'), rule('distributionStatus', '-')), today)).toBe(
    true,
  )
  expect(matches(a, all(rule('distributionStatus', '-')), today)).toBe(false)
  expect(matches(a, all(rule('status', named('自用'), 'has')), today)).toBe(false)
  expect(matches(a, emptyConditions(), today)).toBe(true)
})
test('密码生成器保证所有选定类别，排除混淆字符并拒绝无效长度', () => {
  for (let n = 8; n <= 128; n++) {
    const s = generate(n, [true, true, true, true], true)
    expect(s.length).toBe(n)
    for (const group of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^a-zA-Z0-9]/]) expect(s).toMatch(group)
    expect(s).not.toMatch(/[Il1O0o]/)
  }
  expect(generate(20, [false, false, true, false], false)).toMatch(/^\d{20}$/)
  expect(generate(20, [], false)).toBe('')
  expect(generate(129, [true], false)).toBe('')
})

test('等待处理从到期当天计入提醒，与原有多状态独立', () => {
  const waiting = { name: '等待处理', changed: '2024-02-20', expires: today, hasNote: true }
  const a = { ...blank('platform'), distributionStatus: waiting }
  expect(overdue(a, '2024-02-29')).toBe(false)
  expect(overdue(a, today)).toBe(true)
  expect(overdue(a, '2024-03-02')).toBe(true)
  expect(overdue({ ...a, distributionStatus: { ...waiting, expires: '' } }, today)).toBe(false)
  expect(overdue({ ...a, distributionStatus: { ...waiting, name: '已转交' } }, today)).toBe(false)
  expect(overdue({ ...account, distributionStatus: null }, today)).toBe(true)
})
