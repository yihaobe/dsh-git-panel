/**
 * 提交历史时间列根据格式和语言测量宽度。
 *
 * Measures the longest label the active locale can print with the font the date
 * cell inherits, once per label set. The canvas is deliberate: it reports
 * unzoomed CSS pixels, exactly what the grid track is written in, while a DOM
 * probe would report the panel's zoomed pixels and need the font zoom divided
 * back out. `time-column.ts` holds the policy.
 */
import { useLayoutEffect, useState } from 'react'
import type { GitKey } from './locales.js'
import type { CommitTimeFormat } from './time.js'
import { fitTimeColumnWidth, TIME_FONT_PX, timeColumnLabels, timeColumnMax } from './time-column.js'

type T = (key: GitKey, params?: Record<string, string | number>) => string

/**
 * @param t - the panel's translate function
 * @param listEl - the history scroller, or null while it is unmounted. Its
 *   computed font is the date cell's inherited font; depending on the element
 *   itself (not a ref) is what re-measures after it comes back from a compact
 *   pane swap, when the locale may have changed in the meantime.
 * @param format - 提交时间展示格式。
 */
export function useTimeColumnWidth(t: T, listEl: HTMLElement | null, format: CommitTimeFormat): number {
  const [width, setWidth] = useState(() => timeColumnMax(format))
  // `locale.bind` hands back one stable function that reads the active language
  // when it is called, so a language switch cannot be seen in `t`'s identity.
  // The rendered labels are the signal instead; they travel through the effect
  // key as one string because a fresh array per render never compares equal.
  const labels = timeColumnLabels(t, format)
  const signature = labels.join('\u0000')
  useLayoutEffect(() => {
    // 切换格式或重新挂载后若无法测量，不能沿用上次的列宽。
    const fallback = timeColumnMax(format)
    if (listEl === null) return setWidth(fallback)
    const context = document.createElement('canvas').getContext('2d')
    if (context === null) return setWidth(fallback)
    const family = getComputedStyle(listEl).fontFamily
    if (family === '') return setWidth(fallback)
    // A font string the canvas cannot parse is dropped silently, leaving its
    // default 10px sans-serif: the column would then be sized from the wrong
    // face for every label. Detect the rejection and keep the fallback width.
    const requested = `${TIME_FONT_PX}px ${family}`
    context.font = requested
    if (context.font === '' || context.font === '10px sans-serif') return setWidth(fallback)
    setWidth(fitTimeColumnWidth(signature === '' ? [] : signature.split('\u0000'), (text) => context.measureText(text).width, format))
  }, [signature, listEl, format])
  return width
}
