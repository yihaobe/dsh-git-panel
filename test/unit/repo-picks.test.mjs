import assert from 'node:assert/strict'
import test from 'node:test'
import { GitPanelService } from '../../lib/host/index.js'
import { createRepoPicks } from '../../lib/host/repo-picks.js'

function fixture(disk = { global: null }, enabled = true) {
  const events = new Map()
  let close
  const kv = {
    async open(spec) {
      disk.spec = spec
      return {
        loadAll: async () => disk,
        setGlobal: async (value) => {
          if (disk.fail) throw new Error('storage unavailable')
          disk.global = value
        },
        close: async () => { disk.closed = true },
      }
    },
  }
  const ctx = {
    get: (key) => key === 'storage' && !disk.offline ? { backend: { get: (name) => name === 'json' ? { kv } : undefined } } : undefined,
    on: (key, listener) => events.set(key, listener),
    effect: (fn) => { close = fn() },
  }
  const deps = {
    sessions: { liveCwd: (id) => id === 'missing' ? undefined : '/root', persistedMeta: async () => undefined },
    rootCache: new Map(['a', 'b'].map((repo) => [`/root\0${repo}`, `/root/${repo}`])),
    rootNegCache: new Map([['/root\0bad', Date.now() + 60000]]),
    fs: { realpath: async (path) => path },
  }
  const config = { rememberSessionRepo: { get: () => enabled } }
  const pick = createRepoPicks(ctx, config, deps, () => 'off')
  return { pick, close, disk, setEnabled(value) { enabled = value; events.get('settings/document-updated')() } }
}

test('每会话记住手动选择和显式根，重启恢复，旧窗口只能清除匹配的记录', async () => {
  const field = GitPanelService.Config.dict.rememberSessionRepo
  assert.equal(field.meta.default, true)
  assert.equal(field.meta.volatile, true)
  const first = fixture()
  await Promise.all([first.pick({ sessionId: '1', repo: 'a' }), first.pick({ sessionId: '2', repo: '' }), first.pick({ sessionId: '1', repo: 'b' })])
  await first.close()
  assert.equal(first.disk.closed, true)
  assert.equal(first.disk.spec.hasGlobal, true)
  assert.match(first.disk.spec.name, /^[a-z][a-z0-9_]*$/)
  const second = fixture(first.disk)
  assert.deepEqual(await second.pick({ sessionId: '1' }), { enabled: true, repo: 'b' })
  assert.deepEqual(await second.pick({ sessionId: '2' }), { enabled: true, repo: '' })
  assert.deepEqual(await second.pick({ sessionId: '1', repo: null, expectedRepo: 'a' }), { enabled: true, repo: 'b' })
  await second.pick({ sessionId: '1', repo: null, expectedRepo: 'b' })
  assert.deepEqual(await second.pick({ sessionId: '1' }), { enabled: true })
  await second.close()
})

test('关闭时主动清空；清理暂时失败时，重开也不能恢复旧值', async () => {
  const f = fixture({ global: [['1', 'a']], fail: true })
  f.setEnabled(false)
  assert.deepEqual(await f.pick({ sessionId: '1' }), { enabled: false })
  f.setEnabled(true)
  f.disk.fail = false
  assert.deepEqual(await f.pick({ sessionId: '1' }), { enabled: true })
  await f.pick({ sessionId: '1', repo: 'a' })
  f.setEnabled(false)
  f.setEnabled(true)
  await f.close()
  assert.deepEqual(f.disk.global, [])
})

test('不保存无效仓库或无效会话；缺失存储时降级，容量按最后选择顺序淘汰', async () => {
  const f = fixture({ global: [null, ['x', 1], ['bad', '\0']], offline: true })
  assert.deepEqual(await f.pick({ sessionId: '1' }), { enabled: false })
  f.disk.offline = false
  assert.deepEqual(await f.pick({ sessionId: 'x' }), { enabled: true })
  assert.deepEqual(await f.pick({ sessionId: 'missing', repo: '' }), { enabled: false })
  assert.deepEqual(await f.pick({ sessionId: '1', repo: 'bad' }), { enabled: false })
  assert.deepEqual(await f.pick({ sessionId: '1', repo: '\0' }), { enabled: false })
  for (let i = 0; i < 500; i++) await f.pick({ sessionId: String(i), repo: '' })
  await f.pick({ sessionId: '0', repo: 'a' })
  await f.pick({ sessionId: '500', repo: 'b' })
  assert.equal(f.disk.global.length, 500)
  assert.deepEqual(await f.pick({ sessionId: '1' }), { enabled: true })
  assert.deepEqual(await f.pick({ sessionId: '0' }), { enabled: true, repo: 'a' })
  await f.close()
})
