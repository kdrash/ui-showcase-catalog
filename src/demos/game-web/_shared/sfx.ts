import { isSolo } from './active'
// 素材を使わない効果音 (WebAudio の発振器だけ)。操作があるまで AudioContext を作らない。

let ctx: AudioContext | null = null
let master: GainNode | null = null
// 一覧では音を切っておき、単体表示 (?solo=) のときだけ最初から入れる。どちらもスピーカーのボタンで切り替えられる
let enabled = isSolo
const listeners = new Set<() => void>()

function ensure(): AudioContext | null {
  if (!enabled) return null
  if (typeof window === 'undefined') return null
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
  if (ua && !ua.hasBeenActive) return null // まだ操作されていない → 鳴らさない
  if (!ctx) {
    try {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0.16
      master.connect(ctx.destination)
    } catch { return null }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

interface Tone { f: number; f2?: number; dur?: number; type?: OscillatorType; vol?: number; delay?: number }

function tone({ f, f2, dur = 0.08, type = 'sine', vol = 1, delay = 0 }: Tone) {
  const c = ensure()
  if (!c || !master) return
  const t0 = c.currentTime + delay
  const o = c.createOscillator(), g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(f, t0)
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g).connect(master)
  o.start(t0)
  o.stop(t0 + dur + 0.02)
}

export const sfx = {
  get enabled() { return enabled },
  setEnabled(v: boolean) { enabled = v; if (!v && ctx) { ctx.close().catch(() => {}); ctx = null; master = null } listeners.forEach((l) => l()) },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
  /** フォーカスが動いた */
  move(pitch = 0) { tone({ f: 620 + pitch * 40, f2: 760 + pitch * 40, dur: 0.05, type: 'triangle', vol: 0.5 }) },
  /** 端にぶつかった・無効 */
  bump() { tone({ f: 150, f2: 90, dur: 0.09, type: 'square', vol: 0.35 }) },
  /** 決定 */
  confirm() { tone({ f: 660, dur: 0.07, type: 'triangle', vol: 0.6 }); tone({ f: 990, dur: 0.12, type: 'triangle', vol: 0.6, delay: 0.06 }) },
  /** 戻る */
  cancel() { tone({ f: 520, f2: 330, dur: 0.11, type: 'triangle', vol: 0.5 }) },
  /** 開く */
  open() { tone({ f: 300, f2: 620, dur: 0.12, type: 'sine', vol: 0.5 }) },
  /** 小さな刻み (ゲージの目盛り、照合など) */
  tick(pitch = 0) { tone({ f: 880 * Math.pow(2, pitch / 12), dur: 0.03, type: 'square', vol: 0.18 }) },
  /** 大きな確定 */
  success() { [523, 659, 784, 1047].forEach((f, i) => tone({ f, dur: 0.18, type: 'triangle', vol: 0.55, delay: i * 0.07 })) },
  /** 警告 */
  warn() { tone({ f: 220, dur: 0.12, type: 'sawtooth', vol: 0.3 }); tone({ f: 196, dur: 0.16, type: 'sawtooth', vol: 0.3, delay: 0.13 }) },
  /** 後始末 (デモのアンマウントで呼ぶ) */
  dispose() { if (ctx) { ctx.close().catch(() => {}); ctx = null; master = null } },
}
