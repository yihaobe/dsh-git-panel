import assert from 'node:assert/strict'
import test from 'node:test'
import { formatCommitTime, readCommitTimeFormat } from '../../lib/testkit.mjs'

test('提交时间：旧配置与非法值回退到相对时间', () => {
  for (const value of [undefined, null, 'relative', 'other', true]) {
    assert.equal(readCommitTimeFormat(value), 'relative')
  }
  assert.equal(readCommitTimeFormat('absolute'), 'absolute')
  assert.equal(formatCommitTime(0, 60000, (key, { n }) => `${key}:${n}`, 'relative'), 'time.minutesAgo:1')
})

test('提交时间：本地日期补零、跨时区同一时刻、无效时间', () => {
  const date = new Date(2026, 0, 2, 3, 4, 59)
  const t = () => assert.fail('不应调用翻译')
  assert.equal(formatCommitTime(date.toISOString(), 0, t, 'absolute'), '2026-01-02 03:04')
  assert.equal(formatCommitTime('2026-01-01T01:00:00+08:00', 0, t, 'absolute'),
    formatCommitTime('2025-12-31T17:00:00Z', 0, t, 'absolute'))
  for (const mode of ['relative', 'absolute']) {
    for (const value of [null, 'invalid', NaN]) assert.equal(formatCommitTime(value, 0, t, mode), '')
  }
})
