// カタログでは複数のデモが同じページに並ぶ。キーボードとゲームパッドは window 全体に届くので、
// 「いま触っているデモ」だけが受け取るようにする。
// 触っている = ポインターが乗っている、または中にフォーカスがある。単体表示 (?solo=) では常に受け取る。
import { useEffect } from 'react'
import type { RefObject } from 'react'

/** デモを 1 つだけ画面いっぱいに出す単体表示か */
export const isSolo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('solo')
let active: Element | null = null
/** 乗ってからクリックされたデモ (ホイールを受け取ってよい) */
let engaged: Element | null = null

/** デモの一番外側の要素を登録する */
export function useDemoActive(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const on = () => { active = el }
    const engage = () => { engaged = el }
    const off = () => { if (engaged === el) engaged = null; if (active === el && !el.contains(document.activeElement)) active = null }
    const focusOut = (e: FocusEvent) => { if (active === el && !el.contains(e.relatedTarget as Node | null) && !el.matches(':hover')) active = null }
    el.addEventListener('pointerenter', on)
    el.addEventListener('pointerdown', on)
    el.addEventListener('focusin', on)
    el.addEventListener('pointerdown', engage)
    el.addEventListener('pointerleave', off)
    el.addEventListener('focusout', focusOut)
    return () => {
      if (active === el) active = null
      if (engaged === el) engaged = null
      el.removeEventListener('pointerenter', on)
      el.removeEventListener('pointerdown', on)
      el.removeEventListener('focusin', on)
      el.removeEventListener('pointerdown', engage)
      el.removeEventListener('pointerleave', off)
      el.removeEventListener('focusout', focusOut)
    }
  }, [ref])
}

/** このデモがキーボード・ゲームパッドを受け取ってよいか */
export function isDemoActive(el: Element | null) {
  if (!el) return false
  return active === el || isSolo
}

/**
 * このデモがホイールを受け取ってよいか。
 * 一覧ではページのスクロールを奪わないよう、一度クリックされるまでは受け取らない。
 * 単体表示や詳細のモーダル (ページがスクロールしない状態) では、乗せるだけで受け取る。
 */
export function canTakeWheel(el: Element | null) {
  if (!el) return false
  if (engaged === el || isSolo) return true
  const doc = document.documentElement
  return document.body.style.overflow === 'hidden' || doc.scrollHeight <= doc.clientHeight + 1
}
