// 音は素材なし (WebAudio の発振器と雑音だけ)。拍は時計ではなく、車が進んだ距離で進む。
// だから止まれば止まり、速く走れば速く鳴り、バックすれば逆向きに鳴る。
import { sfx } from '../_shared/sfx'
import type { Station } from './data'

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

export class Music {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private buf: AudioBuffer | null = null
  private engine: OscillatorNode | null = null
  private engineGain: GainNode | null = null
  private hiss: GainNode | null = null
  private loops: AudioScheduledSourceNode[] = []
  private unsub = sfx.subscribe(() => { if (!sfx.enabled) this.close() })

  private ensure(): AudioContext | null {
    if (!sfx.enabled || typeof window === 'undefined') return null
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return null
    if (!this.ctx) {
      try {
        const c = new AudioContext()
        const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5
        const out = c.createGain(); out.gain.value = 0.2
        out.connect(comp).connect(c.destination)
        const buf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0)
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
        const engine = c.createOscillator(); engine.type = 'sawtooth'; engine.frequency.value = 40
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260
        const eg = c.createGain(); eg.gain.value = 0
        engine.connect(lp).connect(eg).connect(out); engine.start()
        const ns = c.createBufferSource(); ns.buffer = buf; ns.loop = true
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.6
        const hiss = c.createGain(); hiss.gain.value = 0
        ns.connect(bp).connect(hiss).connect(out); ns.start()
        this.ctx = c; this.out = out; this.buf = buf; this.engine = engine; this.engineGain = eg; this.hiss = hiss; this.loops = [engine, ns]
      } catch { return null }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  private tone(f: number, dur: number, type: OscillatorType, vol: number, delay = 0, f2?: number) {
    const c = this.ensure()
    if (!c || !this.out) return
    const t0 = c.currentTime + delay
    const o = c.createOscillator(), g = c.createGain()
    o.type = type; o.frequency.setValueAtTime(f, t0)
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g).connect(this.out); o.start(t0); o.stop(t0 + dur + 0.03)
  }
  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType) {
    const c = this.ensure()
    if (!c || !this.out || !this.buf) return
    const s = c.createBufferSource(); s.buffer = this.buf
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq
    const g = c.createGain(), t0 = c.currentTime
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    s.connect(f).connect(g).connect(this.out); s.start(t0, Math.random() * 0.5, dur + 0.02)
  }

  /** 16 分音符 1 つぶん。step は曲の頭からの通し番号 */
  step(st: Station, track: number, step: number, vol: number) {
    if (!this.ensure()) return
    const i = ((step % 16) + 16) % 16, bar = Math.floor(step / 16)
    const key = st.root + st.shift[track % st.shift.length]
    const v = st.voice
    if (st.kick[i] === 'x') this.tone(130, 0.16, 'sine', 0.9 * vol, 0, 42)
    if (st.snare[i] === 'x') this.noise(0.13, 0.5 * vol, 1900, 'bandpass')
    if (st.hat[i] === 'x') this.noise(0.035, 0.16 * vol, 7000, 'highpass')
    const b = st.bass[i]
    if (b != null) this.tone(hz(key + b), 0.24, v.bass, (v.bass === 'sine' ? 0.7 : 0.34) * vol)
    const l = st.lead[(i + (bar % 2) * (track % 2 ? 4 : 0)) % 16]
    if (l != null && (bar % 4 !== 3 || i < 8)) this.tone(hz(key + l + v.leadOct * 12), 0.2, v.lead, (v.lead === 'sine' ? 0.3 : 0.11) * vol)
    const ch = st.chord[i]
    if (ch) for (const n of ch) this.tone(hz(key + 12 + n), 0.26, v.chord, (v.chord === 'triangle' ? 0.16 : 0.06) * vol)
  }

  /** 毎フレーム: エンジンの音は速さで決まる。hiss は局を変えている間の雑音 */
  update(speed: number, hiss: number) {
    const c = this.ensure()
    if (!c || !this.engine || !this.engineGain || !this.hiss) return
    const a = Math.abs(speed)
    this.engine.frequency.setTargetAtTime(38 + a * 2.4, c.currentTime, 0.08)
    this.engineGain.gain.setTargetAtTime(0.1 + Math.min(0.28, a * 0.006), c.currentTime, 0.1)
    this.hiss.gain.setTargetAtTime(hiss * 0.5, c.currentTime, 0.03)
  }
  /** 曲が変わった */
  cut() { this.noise(0.18, 0.5, 3200, 'bandpass'); this.tone(300, 0.12, 'square', 0.2, 0, 900) }
  /** 一周走り切った */
  fanfare(root: number) { [0, 4, 7, 12, 16].forEach((n, i) => { this.tone(hz(root + 24 + n), i === 4 ? 0.7 : 0.16, 'sawtooth', 0.2, i * 0.11); this.tone(hz(root + 12 + n), i === 4 ? 0.7 : 0.16, 'square', 0.12, i * 0.11) }) }
  star(n: number) { this.tone(700 + n * 130, 0.07, 'square', 0.25) }
  bump() { this.tone(90, 0.14, 'square', 0.5, 0, 50) }
  brake() { this.noise(0.25, 0.25, 1200, 'bandpass') }

  private close() {
    for (const n of this.loops) { try { n.stop() } catch { /* 止まっている */ } }
    this.ctx?.close().catch(() => {})
    this.ctx = null; this.out = null; this.buf = null; this.engine = null; this.engineGain = null; this.hiss = null; this.loops = []
  }
  dispose() { this.unsub(); this.close() }
}
