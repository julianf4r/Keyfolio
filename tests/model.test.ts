import { expect, test } from 'vitest'
import { blank, day, filters, generate, matches, overdue, type Summary } from '../src/model'

const account: Summary = {
  ...blank('platform'),
  name: 'Example',
  hasTotp: true,
  hasPhone: false,
  hasCodes: false,
  hasRecovery: true,
  parent: 'mail',
  created: new Date(2024, 0, 1, 0, 1).toISOString(),
  statuses: [
    { name: '待验证', changed: '2024-02-20', expires: '2024-03-01', hasNote: false },
    { name: '停用', changed: '2024-03-02', expires: '2024-04-03', hasNote: true },
  ],
}
const today = '2024-03-01'
test('按本地日期和到期日判断提醒', () => {
  expect(day(new Date(2024, 2, 1, 0, 1))).toBe(today)
  expect(overdue(account, '2024-02-29')).toBe(false)
  expect(overdue(account, today)).toBe(true)
  expect(overdue({ ...account, statuses: [] }, today)).toBe(false)
})
test('状态名和期限必须在同一条状态上匹配', () => {
  const f = { ...filters(), status: '+停用', expires: 'due' }
  expect(matches(account, f, today)).toBe(false)
  expect(matches(account, { ...f, status: '+待验证' }, today)).toBe(true)
  expect(matches(account, { ...f, status: '-' }, today)).toBe(false)
})
test('组合筛选按关联、辅助信息及日期边界生效', () => {
  const f = {
    ...filters(),
    otp: 'yes',
    codes: 'no',
    recovery: 'mail',
    parent: 'mail',
    since: '2024-01-01',
    until: '2024-01-01',
  }
  expect(matches(account, f, today)).toBe(true)
  for (const option of [
    { parent: 'none' },
    { otp: 'no' },
    { codes: 'yes' },
    { recovery: 'phone' },
    { since: '2024-01-02' },
  ]) {
    expect(matches(account, { ...f, ...option }, today)).toBe(false)
  }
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

test('登录和分发状态可分别筛选未设置，也可与原有状态一起筛选', () => {
  const f = filters()
  const unset = blank('email')
  expect(matches(unset, { ...f, loginStatus: '-', distributionStatus: '-' }, today)).toBe(true)
  const status = { changed: '2024-02-20', expires: '', hasNote: false }
  const a = {
    ...account,
    loginStatus: { ...status, name: '无法登录' },
    distributionStatus: { ...status, name: '自用' },
  }
  expect(matches(a, { ...f, loginStatus: '无法登录' }, today)).toBe(true)
  expect(matches(a, { ...f, distributionStatus: '自用' }, today)).toBe(true)
  expect(matches(a, { ...f, loginStatus: '正常登录' }, today)).toBe(false)
  expect(matches(a, { ...f, distributionStatus: '-' }, today)).toBe(false)
  expect(
    matches(a, { ...f, loginStatus: '无法登录', distributionStatus: '自用', status: '+待验证' }, today),
  ).toBe(true)
  expect(matches(a, { ...f, status: '+自用' }, today)).toBe(false)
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
