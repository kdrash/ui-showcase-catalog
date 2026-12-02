import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** フレームレートに依らない指数的な追従 */
export const damp = (cur: number, target: number, lambda: number, dt: number) => lerp(cur, target, 1 - Math.exp(-lambda * dt))
export const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

/** 減衰ばね。値が目標を行き過ぎて戻る「生きた」動きの元 */
export class Spring {
  v = 0
  constructor(public x = 0, public target = x, public stiffness = 220, public damping = 20) {}
  step(dt: number) {
    // 大きな dt でも発散しないよう細かく刻む
    let rest = Math.min(dt, 0.064)
    while (rest > 0) {
      const h = Math.min(rest, 0.008)
      const a = -this.stiffness * (this.x - this.target) - this.damping * this.v
      this.v += a * h
      this.x += this.v * h
      rest -= h
    }
    return this.x
  }
  snap(x: number) { this.x = x; this.target = x; this.v = 0 }
}

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 毎フレーム呼ぶ。dt は秒 (最大 0.05)。アンマウントで止まる */
export function useRaf(cb: (dt: number, t: number) => void) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    let id = 0
    let last = performance.now()
    const start = last
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ref.current(dt, (now - start) / 1000)
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [])
}

/** 要素の大きさを追う */
export function useSize<T extends HTMLElement>(ref: RefObject<T | null>) {
  const [size, setSize] = useState({ w: 1280, h: 800 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

/** 入力欄に文字を打っている最中かどうか (ショートカットを奪わないため) */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  if (!t) return false
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
}

// ---- 入力の種類 ----
// 案内 (「Enter で決定」など) を、いま使われている入力に合わせて出し分けるためのもの。
// タッチ端末でキーボードの案内を出さないために使う。
export type InputKind = 'mouse' | 'touch' | 'key' | 'pad'
let inputKind: InputKind = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse'
const inputSubs = new Set<() => void>()
let inputBound = false
/** デモの側から知らせる (ゲームパッドは DOM のイベントが来ないので、読み取った所で呼ぶ) */
export function setInputKind(k: InputKind) {
  if (inputKind === k) return
  inputKind = k
  inputSubs.forEach((f) => f())
}
export const getInputKind = () => inputKind
function bindInput() {
  if (inputBound || typeof window === 'undefined') return
  inputBound = true
  const ptr = (e: PointerEvent) => setInputKind(e.pointerType === 'mouse' ? 'mouse' : 'touch')
  window.addEventListener('pointerdown', ptr, true)
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && inputKind !== 'mouse' && (e.movementX || e.movementY)) setInputKind('mouse') }, true)
  window.addEventListener('keydown', (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) setInputKind('key') }, true)
}
/** 最後に使われた入力の種類 */
export function useInputKind(): InputKind {
  useEffect(bindInput, [])
  return useSyncExternalStore((f) => { inputSubs.add(f); return () => { inputSubs.delete(f) } }, () => inputKind, () => 'mouse' as InputKind)
}
/** 指で触った手応え (対応している端末だけ。iOS の Safari では何も起きない) */
export function buzz(pattern: number | number[]) {
  // ブラウザは、一度でもたたく (指を離す) までは振動を許さない。それより前に呼ぶとコンソールにエラーが出るので待つ
  const ua = typeof navigator !== 'undefined' ? (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation : undefined
  if (!ua?.hasBeenActive) return
  try { if ('vibrate' in navigator && inputKind === 'touch') navigator.vibrate(pattern) } catch { /* 使えない端末 */ }
}
