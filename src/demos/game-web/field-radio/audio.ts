// 無線機の音。雑音 (局から離れるほど大きい)、同調のうなり (近づくほど低くなって消える)、声の代わりの短い音。
// 入切は共有の sfx に従う。操作があるまで AudioContext を作らない。
import { sfx } from '../_shared/sfx'

export class RadioAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: GainNode | null = null
  private whistle: OscillatorNode | null = null
  private whistleGain: GainNode | null = null
  private src: AudioBufferSourceNode | null = null
  private lastTick = 0
  private unsub = sfx.subscribe(() => { if (!sfx.enabled) this.close() })

  private ensure(): AudioContext | null {
    if (!sfx.enabled || typeof window === 'undefined') return null
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return null
    if (!this.ctx) {
      try {
        const c = new AudioContext()
        const master = c.createGain(); master.gain.value = 0.13; master.connect(c.destination)
        const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0)
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
        const src = c.createBufferSource(); src.buffer = buf; src.loop = true
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.5
        const noise = c.createGain(); noise.gain.value = 0
        src.connect(bp).connect(noise).connect(master); src.start()
        const whistle = c.createOscillator(); whistle.type = 'sine'; whistle.frequency.value = 600
        const wg = c.createGain(); wg.gain.value = 0
        whistle.connect(wg).connect(master); whistle.start()
        this.ctx = c; this.master = master; this.noise = noise; this.whistle = whistle; this.whistleGain = wg; this.src = src
      } catch { return null }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  /** 毎フレーム。clarity = 像の合い具合、delta = いちばん近い局との差 (MHz)、無ければ 9 */
  update(clarity: number, delta: number) {
    const c = this.ensure()
    if (!c || !this.noise || !this.whistle || !this.whistleGain) return
    const t = c.currentTime, a = Math.abs(delta)
    this.noise.gain.setTargetAtTime(0.03 + 0.42 * Math.pow(1 - clarity, 1.4), t, 0.04)
    this.whistle.frequency.setTargetAtTime(Math.min(2600, 60 + a * 9000), t, 0.02)
    const near = a < 0.24 ? Math.min(1, (0.24 - a) / 0.1) * Math.min(1, Math.max(0, (a - 0.006) / 0.03)) : 0
    this.whistleGain.gain.setTargetAtTime(near * 0.1, t, 0.03)
  }

  private tone(f: number, dur: number, type: OscillatorType, vol: number, delay = 0, f2?: number) {
    const c = this.ensure()
    if (!c || !this.master) return
    const t0 = c.currentTime + delay
    const o = c.createOscillator(), g = c.createGain()
    o.type = type; o.frequency.setValueAtTime(f, t0)
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + dur + 0.02)
  }
  /** ダイヤルの刻み */
  tick() { const now = performance.now(); if (now - this.lastTick < 28) return; this.lastTick = now; this.tone(1500, 0.012, 'square', 0.22) }
  /** 文字送り (声の代わり) */
  blip(pitch: number) { this.tone(430 * Math.pow(2, pitch / 12), 0.04, 'square', 0.3) }
  /** 着信 */
  ring() { this.tone(1180, 0.07, 'square', 0.5); this.tone(1180, 0.07, 'square', 0.5, 0.11); this.tone(1570, 0.16, 'square', 0.5, 0.22) }
  /** 交信が切れた */
  cut() { this.tone(520, 0.2, 'sawtooth', 0.4, 0, 110) }
  /** 記憶キーに入った */
  memo() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.11, 'triangle', 0.7, 0.3 + i * 0.08)) }
  /** キーを押した */
  key() { this.tone(240, 0.05, 'square', 0.4); this.tone(120, 0.07, 'sine', 0.8) }
  /** 端に当たった */
  bump() { this.tone(110, 0.12, 'square', 0.5, 0, 60) }

  private close() {
    try { this.src?.stop(); this.whistle?.stop() } catch { /* すでに止まっている */ }
    this.ctx?.close().catch(() => {})
    this.ctx = null; this.master = null; this.noise = null; this.whistle = null; this.whistleGain = null; this.src = null
  }
  dispose() { this.unsub(); this.close() }
}
