import { createContext, useEffect, useState } from 'react'
import type { ClientCtx } from './rpc.js'
import { readConfigValue, watchConfigValue } from './settings-mirror.js'
import { readCommitTimeFormat, type CommitTimeFormat } from './time.js'

export const CommitTimeContext = createContext<CommitTimeFormat>('relative')

/** 面板统一订阅展示偏好，不让提交行各自监听设置或触发 Git 查询。 */
export function useCommitTimePreference(ctx: ClientCtx): CommitTimeFormat {
  const [format, setFormat] = useState(() => readCommitTimeFormat(readConfigValue(ctx)?.commitTimeFormat))
  useEffect(() => watchConfigValue(ctx, (value) => {
    setFormat(readCommitTimeFormat(value?.commitTimeFormat))
  }), [ctx])
  return format
}
