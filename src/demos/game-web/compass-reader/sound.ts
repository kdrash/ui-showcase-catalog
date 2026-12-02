// 鉛筆・足音・紙の音。素材なしで、雑音と発振器だけ。入切は共有の sfx に従い、操作があるまで鳴らさない。
import { sfx } from '../_shared/sfx'

export class PaperSound {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private buf: AudioBuffer | null = null
  private unsub = sfx.subscribe(() => { if (!sfx.enabled) this.close() })
  private ensure() {
    if (!sfx.enabled || typeof window === 'undefined') return null
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return null
    if (!this.ctx) {
      try {
        const c = new AudioContext(), out = c.createGain()
        out.gain.value = 0.2; out.connect(c.destination)
        const buf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0)
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
        this.ctx = c; this.out = out; this.buf = buf
      } catch { return null }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }
  private noise(dur: number, vol: number, freq: number, q = 1, delay = 0, type: BiquadFilterType = 'bandpass') {
    const c = this.ensure()
    if (!c || !this.out || !this.buf) return
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t0 = c.currentTime + delay
    s.buffer = this.buf; f.type = type; f.frequency.value = freq; f.Q.value = q
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + dur * 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    s.connect(f).connect(g).connect(this.out); s.start(t0, Math.random() * 0.5, dur + 0.02)
  }
  private tone(f: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, f2?: number) {
    const c = this.ensure()
    if (!c || !this.out) return
    const o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + delay
    o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g).connect(this.out); o.start(t0); o.stop(t0 + dur + 0.02)
  }
  /** 足音 */
  step(fast: boolean) { this.tone(95, 0.08, fast ? 0.35 : 0.6, 'sine', 0, 55); this.noise(0.05, 0.12, 900, 0.7) }
  bump() { this.tone(70, 0.16, 0.9, 'sine', 0, 40); this.noise(0.08, 0.3, 300, 0.6) }
  /** 鉛筆で線を引く */
  pencil() { for (let i = 0; i < 3; i++) this.noise(0.09, 0.22, 3200 + i * 500, 2.2, i * 0.1) }
  /** ペンでなぞる */
  ink() { this.noise(0.4, 0.14, 5200, 3) ; this.tone(1320, 0.07, 0.12, 'triangle', 0.36) }
  page() { this.noise(0.3, 0.3, 1400, 0.5, 0, 'highpass') }
  chest() { this.tone(520, 0.08, 0.3, 'triangle'); this.tone(780, 0.14, 0.3, 'triangle', 0.08) }
  found() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.16, 0.28, 'triangle', i * 0.09)) }
  stamp() { this.tone(60, 0.25, 1, 'sine', 0, 35); this.noise(0.12, 0.4, 500, 0.5) }
  private close() { this.ctx?.close().catch(() => {}); this.ctx = null; this.out = null; this.buf = null }
  dispose() { this.unsub(); this.close() }
}
