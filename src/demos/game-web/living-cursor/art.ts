// 動画のサムネイルと再生画面。画像は使わず、すべて Canvas 2D で描く。時刻 t を進めると動く。
import { mulberry32 } from '../_shared/util'

export type ArtStyle = 'waves' | 'city' | 'orbit' | 'hills' | 'rain' | 'tiles'
type G = CanvasRenderingContext2D
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`

function sky(g: G, w: number, h: number, top: string, bottom: string) {
  const gr = g.createLinearGradient(0, 0, 0, h)
  gr.addColorStop(0, top); gr.addColorStop(1, bottom)
  g.fillStyle = gr
  g.fillRect(0, 0, w, h)
}

function waves(g: G, w: number, h: number, seed: number, t: number) {
  const hue = 170 + (seed * 37) % 120
  sky(g, w, h, hsl(hue + 40, 55, 20), hsl(hue - 170 + (seed % 3) * 25, 80, 62))
  const sx = w * (0.3 + ((seed * 13) % 40) / 100), sy = h * 0.42
  const sun = g.createRadialGradient(sx, sy, 0, sx, sy, h * 0.5)
  sun.addColorStop(0, 'rgba(255,240,200,1)'); sun.addColorStop(0.18, 'rgba(255,220,150,.95)'); sun.addColorStop(0.2, 'rgba(255,200,120,.35)'); sun.addColorStop(1, 'rgba(255,200,120,0)')
  g.fillStyle = sun
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 6; i++) {
    const y0 = h * (0.52 + i * 0.085), amp = h * (0.012 + i * 0.008)
    g.fillStyle = hsl(hue + i * 4, 52 - i * 3, 34 - i * 5)
    g.beginPath()
    g.moveTo(0, h)
    for (let x = 0; x <= w; x += w / 40) g.lineTo(x, y0 + Math.sin(x / w * (5 + i * 1.7) + t * (0.5 + i * 0.22) + seed + i) * amp + Math.sin(x / w * 13 + t * 1.1 + i) * amp * 0.3)
    g.lineTo(w, h)
    g.fill()
    // 光の道
    g.fillStyle = `rgba(255,225,170,${0.5 - i * 0.07})`
    for (let k = 0; k < 4; k++) {
      const ww = w * (0.05 + 0.03 * Math.sin(t * 1.7 + i * 2 + k * 3)) * (1 + i * 0.4)
      g.fillRect(sx - ww / 2 + Math.sin(t + k + i) * w * 0.012, y0 + h * 0.018 * (k + 1), ww, Math.max(1, h * 0.008))
    }
  }
}

function city(g: G, w: number, h: number, seed: number, t: number) {
  const hue = 190 + (seed * 53) % 150
  sky(g, w, h, hsl(hue, 60, 9), hsl(hue + 60, 55, 30))
  const rnd = mulberry32(seed * 7 + 1)
  g.fillStyle = 'rgba(255,255,255,.7)'
  for (let i = 0; i < 40; i++) g.fillRect(rnd() * w, rnd() * h * 0.5, 1.2, 1.2)
  for (let layer = 0; layer < 2; layer++) {
    let x = -w * 0.02
    while (x < w) {
      const bw = w * (0.05 + rnd() * 0.07), bh = h * (0.2 + rnd() * (layer ? 0.3 : 0.42))
      const by = h * 0.86 - bh
      g.fillStyle = hsl(hue + 10, 40, layer ? 9 : 16)
      g.fillRect(x, by, bw, bh)
      const cols = Math.max(2, Math.floor(bw / (w * 0.016))), rows = Math.floor(bh / (h * 0.045))
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const id = rnd()
        const on = Math.sin(t * (0.2 + id) + id * 90) > 0.2 - id * 0.8
        if (id > 0.45 && on) {
          g.fillStyle = hsl(40 + id * 20, 95, 62 + id * 14, layer ? 1 : 0.6)
          g.fillRect(x + (c + 0.25) * (bw / cols), by + (r + 0.3) * (h * 0.045), bw / cols * 0.5, h * 0.022)
        }
      }
      x += bw + w * 0.006
    }
  }
  g.fillStyle = hsl(hue, 40, 5)
  g.fillRect(0, h * 0.86, w, h * 0.14)
  // 車の灯り
  for (let i = 0; i < 5; i++) {
    const sp = 0.09 + rnd() * 0.12, dir = i % 2 ? 1 : -1
    const x = (((rnd() + t * sp * dir) % 1) + 1) % 1 * (w * 1.3) - w * 0.15
    const y = h * (0.9 + (i % 2) * 0.045)
    const gr = g.createLinearGradient(x - dir * w * 0.12, 0, x, 0)
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, dir > 0 ? 'rgba(255,90,70,.95)' : 'rgba(255,245,210,.95)')
    g.fillStyle = gr
    g.fillRect(Math.min(x, x - dir * w * 0.12), y, w * 0.12, Math.max(1.5, h * 0.012))
  }
}

function orbit(g: G, w: number, h: number, seed: number, t: number) {
  const hue = 180 + (seed * 71) % 180
  const bg = g.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.7)
  bg.addColorStop(0, hsl(hue, 60, 22)); bg.addColorStop(1, hsl(hue + 30, 70, 5))
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  const rnd = mulberry32(seed * 3 + 2)
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,255,255,${0.25 + 0.6 * Math.abs(Math.sin(t * rnd() * 2 + i))})`; g.fillRect(rnd() * w, rnd() * h, 1.3, 1.3) }
  const cx = w * 0.5, cy = h * 0.52
  g.save()
  g.translate(cx, cy)
  g.rotate(-0.3 + (seed % 5) * 0.12)
  for (let i = 0; i < 4; i++) {
    const rx = h * (0.34 + i * 0.2), ry = rx * 0.32
    g.strokeStyle = `rgba(255,255,255,${0.32 - i * 0.05})`
    g.lineWidth = Math.max(1, h * 0.006)
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke()
    const a = t * (0.9 - i * 0.17) + i * 2.1 + seed
    g.fillStyle = hsl(hue + 120 + i * 50, 90, 70)
    g.beginPath(); g.arc(Math.cos(a) * rx, Math.sin(a) * ry, h * (0.028 + (i % 2) * 0.012), 0, Math.PI * 2); g.fill()
  }
  g.restore()
  const pl = g.createRadialGradient(cx - h * 0.06, cy - h * 0.07, 0, cx, cy, h * 0.2)
  pl.addColorStop(0, hsl(hue + 170, 90, 78)); pl.addColorStop(1, hsl(hue + 200, 80, 30))
  g.fillStyle = pl
  g.beginPath(); g.arc(cx, cy, h * 0.19, 0, Math.PI * 2); g.fill()
}

function hills(g: G, w: number, h: number, seed: number, t: number) {
  const hue = (seed * 83) % 360
  sky(g, w, h, hsl(hue + 200, 45, 30), hsl(hue, 85, 72))
  g.fillStyle = 'rgba(255,250,230,.9)'
  g.beginPath(); g.arc(w * (0.2 + (seed % 6) * 0.11), h * 0.3, h * 0.085, 0, Math.PI * 2); g.fill()
  for (let i = 0; i < 5; i++) {
    const base = h * (0.46 + i * 0.11), sp = t * (0.02 + i * 0.03)
    g.fillStyle = hsl(hue + 190 - i * 8, 32 + i * 4, 52 - i * 9)
    g.beginPath()
    g.moveTo(0, h)
    for (let x = 0; x <= w; x += w / 60) {
      const u = x / w + sp
      g.lineTo(x, base - (Math.sin(u * (3 + i) + seed + i * 1.3) * 0.5 + Math.sin(u * (7.3 + i * 2) + i) * 0.22 + Math.sin(u * 17 + seed) * 0.06) * h * (0.16 - i * 0.02))
    }
    g.lineTo(w, h)
    g.fill()
    // 霧
    const fx = ((t * (0.03 + i * 0.012) + i * 0.37) % 1.6) - 0.3
    const fog = g.createLinearGradient(0, base - h * 0.02, 0, base + h * 0.12)
    fog.addColorStop(0, 'rgba(255,255,255,0)'); fog.addColorStop(0.5, 'rgba(255,255,255,.2)'); fog.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = fog
    g.fillRect(fx * w - w * 0.3, base - h * 0.02, w * 0.8, h * 0.14)
  }
}

function rain(g: G, w: number, h: number, seed: number, t: number) {
  const hue = (seed * 43) % 360
  g.fillStyle = hsl(hue, 45, 8)
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 3; i++) {
    const x = w * (0.2 + i * 0.3 + Math.sin(t * 0.3 + i * 2 + seed) * 0.06), y = h * (0.35 + (i % 2) * 0.2)
    const gr = g.createRadialGradient(x, y, 0, x, y, h * 0.55)
    gr.addColorStop(0, hsl(hue + i * 70 + 40, 95, 60, 0.75)); gr.addColorStop(1, hsl(hue + i * 70, 95, 50, 0))
    g.fillStyle = gr
    g.fillRect(0, 0, w, h)
  }
  const rnd = mulberry32(seed * 11 + 3)
  g.strokeStyle = 'rgba(235,240,255,.5)'
  g.lineWidth = Math.max(1, h * 0.006)
  g.beginPath()
  for (let i = 0; i < 70; i++) {
    const sp = 0.9 + rnd() * 0.9, x0 = rnd() * 1.3, y = ((rnd() + t * sp) % 1.2) - 0.1, len = h * (0.05 + rnd() * 0.07)
    const x = (x0 - y * 0.25) * w
    g.moveTo(x, y * h); g.lineTo(x - len * 0.25, y * h + len)
  }
  g.stroke()
  g.strokeStyle = 'rgba(255,255,255,.55)'
  for (let i = 0; i < 6; i++) {
    const ph = (t * 0.6 + rnd()) % 1
    g.globalAlpha = 1 - ph
    g.beginPath(); g.ellipse(rnd() * w, h * (0.84 + rnd() * 0.13), w * 0.07 * ph, h * 0.025 * ph, 0, 0, Math.PI * 2); g.stroke()
  }
  g.globalAlpha = 1
}

function tiles(g: G, w: number, h: number, seed: number, t: number) {
  const hue = (seed * 67) % 360
  g.fillStyle = hsl(hue, 55, 86)
  g.fillRect(0, 0, w, h)
  const rnd = mulberry32(seed * 5 + 4)
  const n = 8, s = w / n, rows = Math.ceil(h / s)
  g.lineCap = 'butt'
  for (let r = 0; r < rows; r++) for (let c = 0; c < n; c++) {
    const id = rnd()
    const turn = Math.floor(id * 4 + t * 0.35 + id * 4 * Math.sin(t * 0.2 + id * 6) * 0.2) % 2
    const ease = Math.min(1, ((id * 4 + t * 0.35) % 1) * 4)
    g.save()
    g.translate(c * s + s / 2, r * s + s / 2)
    g.rotate((turn + (turn ? ease - 1 : 0)) * Math.PI / 2 + Math.floor(id * 4) * Math.PI / 2)
    g.fillStyle = (r + c) % 2 ? hsl(hue + 180, 60, 34) : hsl(hue + 30, 85, 60)
    g.fillRect(-s / 2, -s / 2, s, s)
    g.strokeStyle = hsl(hue, 55, 90)
    g.lineWidth = s * 0.22
    g.beginPath(); g.arc(-s / 2, -s / 2, s / 2, 0, Math.PI / 2); g.stroke()
    g.beginPath(); g.arc(s / 2, s / 2, s / 2, Math.PI, Math.PI * 1.5); g.stroke()
    g.restore()
  }
}

const DRAW: Record<ArtStyle, (g: G, w: number, h: number, seed: number, t: number) => void> = { waves, city, orbit, hills, rain, tiles }

export function drawArt(canvas: HTMLCanvasElement, style: ArtStyle, seed: number, t: number) {
  const g = canvas.getContext('2d')
  if (!g) return
  g.save()
  g.globalAlpha = 1
  DRAW[style](g, canvas.width, canvas.height, seed, t)
  g.restore()
}
