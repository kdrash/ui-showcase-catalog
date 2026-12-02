// ダイヤルの中央にある丸い画面。帯域ぜんたいを 1 周に巻いた地図で、
// 受信の円錐 (いま聞こえている幅) がダイヤルに合わせて回る。通り過ぎた未知の局は残像になって消える。
import { BAND_MAX, BAND_MIN, STATIONS } from './data'

const SPAN = (Math.PI * 2 * 296) / 360
export const bandAngle = (f: number) => -Math.PI / 2 - SPAN / 2 + ((f - BAND_MIN) / (BAND_MAX - BAND_MIN)) * SPAN
const hash = (a: number) => { const s = Math.sin(a * 91.7) * 43758.5453; return s - Math.floor(s) }

export class Radar {
  private c: CanvasRenderingContext2D
  private glow = document.createElement('canvas')
  private g: CanvasRenderingContext2D
  private size = 0
  private lastA = 0
  constructor(private canvas: HTMLCanvasElement) { this.c = canvas.getContext('2d')!; this.g = this.glow.getContext('2d')! }

  draw(f: number, t: number, dt: number, s: { known: boolean[]; marked: boolean[]; audible: boolean[]; locked: number; rm: boolean }) {
    const css = this.canvas.clientWidth
    if (!css) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2), size = Math.round(css * dpr)
    if (size !== this.size) { this.size = size; this.canvas.width = this.canvas.height = size; this.glow.width = this.glow.height = size }
    const c = this.c, g = this.g, R = size / 2, r0 = R * 0.9
    const a = bandAngle(f), half = 0.2
    // 残像: 少しずつ消える
    g.globalCompositeOperation = 'destination-out'
    g.fillStyle = `rgba(0,0,0,${Math.min(1, dt * (s.rm ? 6 : 1.1))})`; g.fillRect(0, 0, size, size)
    g.globalCompositeOperation = 'lighter'
    // 円錐が通った跡
    const sweep = Math.abs(a - this.lastA)
    if (sweep > 0.0005 && !s.rm) {
      g.fillStyle = `rgba(90,255,140,${Math.min(0.5, 0.12 + sweep * 3)})`
      g.beginPath(); g.moveTo(R, R); g.arc(R, R, r0, Math.min(a, this.lastA) - 0.02, Math.max(a, this.lastA) + 0.02); g.fill()
    }
    this.lastA = a
    STATIONS.forEach((S, i) => {
      if (!s.audible[i] || s.known[i]) return
      const sa = bandAngle(S.freq)
      if (Math.abs(sa - a) > half) return
      const rr = r0 * (0.45 + 0.42 * hash(i + 3))
      g.fillStyle = 'rgba(160,255,190,0.9)'
      g.beginPath(); g.arc(R + Math.cos(sa) * rr, R + Math.sin(sa) * rr, size * 0.03, 0, Math.PI * 2); g.fill()
    })

    c.clearRect(0, 0, size, size)
    const bg = c.createRadialGradient(R, R, 0, R, R, R)
    bg.addColorStop(0, '#0d2a17'); bg.addColorStop(0.75, '#06140b'); bg.addColorStop(1, '#020604')
    c.fillStyle = bg; c.beginPath(); c.arc(R, R, R, 0, Math.PI * 2); c.fill()
    c.strokeStyle = 'rgba(90,255,140,.28)'; c.lineWidth = Math.max(1, dpr)
    for (const k of [0.33, 0.66, 1]) { c.beginPath(); c.arc(R, R, r0 * k, 0, Math.PI * 2); c.stroke() }
    // 帯域の目盛り (1 MHz ごと) と、帯域の外
    c.fillStyle = 'rgba(255,170,60,.9)'; c.font = `700 ${Math.round(size * 0.085)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'
    for (let m = BAND_MIN; m <= BAND_MAX; m++) {
      const ma = bandAngle(m)
      c.strokeStyle = 'rgba(255,170,60,.7)'; c.beginPath(); c.moveTo(R + Math.cos(ma) * r0 * 0.9, R + Math.sin(ma) * r0 * 0.9); c.lineTo(R + Math.cos(ma) * r0, R + Math.sin(ma) * r0); c.stroke()
      c.fillText(String(m), R + Math.cos(ma) * r0 * 0.77, R + Math.sin(ma) * r0 * 0.77)
    }
    c.fillStyle = 'rgba(255,90,60,.25)'; c.beginPath(); c.moveTo(R, R); c.arc(R, R, r0, bandAngle(BAND_MAX), bandAngle(BAND_MIN) + Math.PI * 2); c.fill()
    c.drawImage(this.glow, 0, 0)
    // 受信の円錐
    const cone = c.createRadialGradient(R, R, 0, R, R, r0)
    cone.addColorStop(0, 'rgba(120,255,160,.55)'); cone.addColorStop(1, 'rgba(120,255,160,.12)')
    c.fillStyle = cone; c.beginPath(); c.moveTo(R, R); c.arc(R, R, r0, a - half, a + half); c.fill()
    c.strokeStyle = 'rgba(170,255,200,.9)'; c.lineWidth = Math.max(1, dpr * 1.2)
    c.beginPath(); c.moveTo(R + Math.cos(a - half) * r0, R + Math.sin(a - half) * r0); c.lineTo(R, R); c.lineTo(R + Math.cos(a + half) * r0, R + Math.sin(a + half) * r0); c.stroke()
    // 局の印
    STATIONS.forEach((S, i) => {
      const sa = bandAngle(S.freq), rr = r0 * (0.45 + 0.42 * hash(i + 3))
      const x = R + Math.cos(sa) * rr, y = R + Math.sin(sa) * rr, u = size * 0.028
      if (s.known[i]) {
        c.fillStyle = i === s.locked ? '#e9ffe9' : '#5dff8a'
        c.fillRect(x - u, y - u, u * 2, u * 2)
        if (i === s.locked) { c.strokeStyle = 'rgba(200,255,210,.8)'; c.beginPath(); c.arc(x, y, u * (2.2 + (s.rm ? 0 : Math.sin(t * 6) * 0.5)), 0, Math.PI * 2); c.stroke() }
      } else if (s.marked[i]) {
        if (!s.rm && Math.floor(t * 3) & 1) return
        c.fillStyle = '#ffb347'; c.beginPath(); c.moveTo(x, y - u * 1.6); c.lineTo(x + u * 1.6, y); c.lineTo(x, y + u * 1.6); c.lineTo(x - u * 1.6, y); c.fill()
      }
    })
    c.fillStyle = '#ffb347'; c.beginPath(); c.arc(R, R, size * 0.025, 0, Math.PI * 2); c.fill()
  }
}
