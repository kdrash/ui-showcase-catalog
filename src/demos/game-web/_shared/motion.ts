import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export const EASE = {
  enter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  exit: 'cubic-bezier(0.55, 0, 1, 0.45)',
  pan: 'cubic-bezier(0.65, 0, 0.35, 1)',
  overshoot: 'cubic-bezier(0.34, 1.48, 0.64, 1)',
  snappy: 'cubic-bezier(0.16, 1, 0.3, 1)',
} as const

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export function easeOutBack(t: number, s = 1.5): number {
  const x = t - 1
  return 1 + (s + 1) * x * x * x + s * x * x
}

export function easeInCubic(t: number): number {
  return t * t * t
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * OS の prefers-reduced-motion を追従しつつ、デモ内の確認ボタンからも切り替え可能にするフック。
 */
export function useReducedMotion() {
  const [osReduced, setOsReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [override, setOverride] = useState<boolean | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e: MediaQueryListEvent) => setOsReduced(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const reduced = override ?? osReduced
  const toggleReduced = useCallback(() => {
    setOverride((prev) => !(prev ?? osReduced))
  }, [osReduced])

  return { reduced, osReduced, toggleReduced }
}

/**
 * setTimeout / requestAnimationFrame をまとめて管理し、再再生やアンマウント時に確実に掃除する。
 */
export function useScheduler() {
  const timeoutsRef = useRef<Set<number>>(new Set())
  const rafsRef = useRef<Set<number>>(new Set())

  const clearAll = useCallback(() => {
    for (const id of timeoutsRef.current) window.clearTimeout(id)
    timeoutsRef.current.clear()
    for (const id of rafsRef.current) window.cancelAnimationFrame(id)
    rafsRef.current.clear()
  }, [])

  const after = useCallback((ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current.delete(id)
      fn()
    }, Math.max(0, ms))
    timeoutsRef.current.add(id)
    return id
  }, [])

  const tween = useCallback(
    (
      durationMs: number,
      onFrame: (progress: number) => void,
      onDone?: () => void,
    ) => {
      if (durationMs <= 0) {
        onFrame(1)
        onDone?.()
        return -1
      }
      const start = performance.now()
      let currentId = 0
      const step = (now: number) => {
        rafsRef.current.delete(currentId)
        const p = clamp((now - start) / durationMs, 0, 1)
        onFrame(p)
        if (p < 1) {
          currentId = window.requestAnimationFrame(step)
          rafsRef.current.add(currentId)
        } else {
          onDone?.()
        }
      }
      currentId = window.requestAnimationFrame(step)
      rafsRef.current.add(currentId)
      return currentId
    },
    [],
  )

  useEffect(() => clearAll, [clearAll])

  return useMemo(() => ({ after, tween, clearAll }), [after, tween, clearAll])
}
