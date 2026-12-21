import type { Context } from '@deepseek-ai/cordis'
import { readBool, resolveSessionCwd, resolveWorkspace, type SnapshotDeps } from './core.js'
import type { GitRepoPickRequest, GitRepoPickResult } from './types.js'

// 存储服务可选，旧版 Host 缺少 JSON 后端时不阻止其他 Git 接口启动。
interface PickUnit {
  loadAll(): Promise<{ global: unknown }>
  setGlobal(value: unknown): Promise<void>
  close(): Promise<void>
}

interface StorageHub {
  backend: { get(name: string): { kv?: { open(spec: typeof descriptor): Promise<PickUnit> } } }
}

const descriptor = { name: 'db_git_panel_picks', version: 1, tables: [], hasGlobal: true, layout: 'single' } as const
const limit = 500
const unavailable = { enabled: false } as const

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 256 && !id.includes('\0')
}

function validSelector(repo: unknown): repo is string {
  return typeof repo === 'string' && repo.length <= 4096 && !repo.includes('\0')
}

/** 按手动选择顺序保存，更新与淘汰通过一次原子写入生效。 */
function decode(value: unknown): Map<string, string> {
  const picks = new Map<string, string>()
  if (!Array.isArray(value)) return picks
  for (const item of value.slice(-limit)) {
    if (Array.isArray(item) && validId(item[0]) && validSelector(item[1])) picks.set(item[0], item[1])
  }
  return picks
}

export function createRepoPicks(ctx: Context, config: unknown, deps: SnapshotDeps, workspace: () => string): (request: GitRepoPickRequest) => Promise<GitRepoPickResult> {
  const host = ctx as unknown as {
    get(name: 'storage'): StorageHub | undefined
    on(event: 'settings/document-updated' | 'app-boot/config-reload', listener: () => void): void
  }
  const enabled = (): boolean => readBool((config as { rememberSessionRepo?: unknown } | undefined)?.rememberSessionRepo, true)
  let unit: PickUnit | undefined
  let pendingClear = false
  let cleared = false
  let closed = false
  let queue = Promise.resolve()

  // JSON KV 不提供并发写入顺序。配置关闭、条件删除和跨窗口读写共用一条队列。
  function enqueue(request?: GitRepoPickRequest): Promise<GitRepoPickResult> {
    if (closed) return Promise.resolve(unavailable)
    const work = queue.then(async (): Promise<GitRepoPickResult> => {
      const clear = !enabled() || request === undefined
      if (clear && cleared) return unavailable
      if (clear) pendingClear = true
      unit ??= await host.get('storage')?.backend.get('json').kv?.open(descriptor)
      if (unit === undefined) return unavailable
      if (pendingClear) {
        await unit.setGlobal([])
        pendingClear = false
        cleared = true
      }
      if (request === undefined || !enabled()) return unavailable
      const { sessionId, repo, expectedRepo } = request
      if (!validId(sessionId) || (repo !== undefined && repo !== null && !validSelector(repo))) return unavailable
      // 只保存合法检出的选择器。读取不把记录视为授权；后续 Git 操作仍由原端点解析路径。
      const scope = typeof repo === 'string' && repo !== ''
        ? await resolveWorkspace(deps, sessionId, repo, workspace())
        : await resolveSessionCwd(deps, sessionId)
      if (!scope.ok || !enabled()) return unavailable
      const picks = decode((await unit.loadAll()).global)
      const current = picks.get(sessionId)
      if (repo === undefined || (repo === null && expectedRepo !== undefined && current !== expectedRepo)) {
        return current === undefined ? { enabled: true } : { enabled: true, repo: current }
      }
      picks.delete(sessionId)
      if (repo !== null) picks.set(sessionId, repo)
      await unit.setGlobal([...picks].slice(-limit))
      cleared = picks.size === 0
      return repo === null ? { enabled: true } : { enabled: true, repo }
    }).catch(() => unavailable)
    queue = work.then(() => {})
    return work
  }

  const onConfig = (): void => { if (!enabled()) void enqueue() }
  host.on('settings/document-updated', onConfig)
  host.on('app-boot/config-reload', onConfig)
  onConfig()
  ctx.effect(() => async () => {
    closed = true
    await queue
    await unit?.close()
  })
  return enqueue
}
