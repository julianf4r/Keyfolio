import { expect, test } from 'vitest'
import { builtins, fieldGroups, previewTemplate } from '../src/noteTemplate'

test('备注模板预览保留空值的标签、换行和重复字段', () => {
  expect(previewTemplate('平台：{{关联平台}}\n{{ 名称 }} / {{名称}}').preview).toBe(
    '平台：\nFacebook 工作号 / Facebook 工作号',
  )
  expect(previewTemplate(builtins[0].text).preview).toContain('\n')
  expect(previewTemplate(builtins[1].text).preview).toBe('')
  expect(previewTemplate('固定文字').preview).toBe('固定文字')
})

test('所有可插入字段都有示例，敏感字段有明确提示', () => {
  for (const name of fieldGroups.flatMap((group) => group.names)) {
    const sample = previewTemplate('{{' + name + '}}')
    expect(sample.error).toBe('')
    expect(sample.sensitive).toBe(['密码', 'TOTP密钥'].includes(name))
  }
  for (const text of ['{{}}', '{{ 未知 }}', '{{名称', '名称}}', '{{构造{{账号名}}', '{{__proto__}}']) {
    expect(previewTemplate(text).error).not.toBe('')
  }
})
