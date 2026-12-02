// 鉛筆の線と、一人称の迷宮の絵。壁は 1 枚ずつ画面へ投影し、奥から手前へ、紙の色で塗ってから鉛筆でふちを取る。
import { DX, DY, GH, GW, HUES } from './maze'
import type { Cell, Maze } from './maze'

export const hash = (a: number, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }
export const PENCIL = '52,54,66'

/** 手で引いた線。少し揺れて、端が少しはみ出し、二度なぞってある。frac < 1 なら途中まで */
export function line(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, seed: number, o: { w?: number; a?: number; amp?: number; frac?: number; color?: string; passes?: number } = {}) {
  const frac = o.frac ?? 1
  if (frac <= 0) return
  const len = Math.hypot(x2 - x1, y2 - y1)
  const amp = o.amp ?? 1.3
  if (len < amp * 0.35) return
  const n = Math.max(2, Math.round(len / (amp * 20))), nx = -(y2 - y1) / len, ny = (x2 - x1) / len
  const over = Math.min(4, len * 0.05) * (amp / 1.3)
  c.strokeStyle = `rgba(${o.color ?? PENCIL},${o.a ?? 0.8})`; c.lineWidth = o.w ?? 1.5; c.lineCap = 'round'; c.lineJoin = 'round'
  for (let p = 0; p < (o.passes ?? 2); p++) {
    c.beginPath()
    const m = Math.max(1, Math.round(n * frac))
    for (let i = 0; i <= m; i++) {
      const t = (i / n) * (1 + (2 * over) / len) - over / len
      const j = (hash(seed + i * 1.7, p * 9.1 + 3) - 0.5) * 2 * amp * (i === 0 || i === n ? 0.5 : 1)
      const x = x1 + (x2 - x1) * t + nx * j, y = y1 + (y2 - y1) * t + ny * j
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y)
    }
    c.stroke()
  }
}

/** 多角形の中を斜めの線で塗る (鉛筆の陰) */
export function hatch(c: CanvasRenderingContext2D, pts: number[][], seed: number, gap: number, a: number, slope = 1, color = PENCIL) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]) }
  if (x1 - x0 < 3 || y1 - y0 < 3) return
  c.save(); c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.clip()
  const h = y1 - y0
  c.strokeStyle = `rgba(${color},${a})`; c.lineWidth = 1.1; c.lineCap = 'round'
  c.beginPath()
  for (let x = x0 - h; x < x1 + h; x += gap) {
    const j = (hash(seed, x) - 0.5) * gap * 0.5
    c.moveTo(x + j, slope > 0 ? y1 : y0); c.lineTo(x + j + h * 0.9, slope > 0 ? y0 : y1)
  }
  c.stroke(); c.restore()
}

export interface Cam { x: number; y: number; yaw: number; bob: number }
export interface ViewState { read: Uint8Array; boil: number; rm: boolean; here: number }

type Item = { z: number; draw: () => void }

/** 一人称の絵を描く */
export function drawView(c: CanvasRenderingContext2D, W: number, H: number, maze: Maze, cam: Cam, st: ViewState) {
  const F = Math.max(W / 2 / Math.tan(0.72), H / 2 / Math.tan(0.6)), u = W / 620
  const fx = Math.sin(cam.yaw), fy = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), ry = Math.sin(cam.yaw)
  const eye = 0.52 + cam.bob, NEAR = 0.07
  const toCam = (x: number, y: number, h: number) => { const dx = x - cam.x, dy = y - cam.y; return [dx * rx + dy * ry, h - eye, dx * fx + dy * fy] }
  const proj = (p: number[]) => [W / 2 + (p[0] / p[2]) * F, H / 2 - (p[1] / p[2]) * F]
  /** 手前の面で切ってから投影する */
  const poly = (world: number[][]) => {
    const cs = world.map((p) => toCam(p[0], p[1], p[2])), out: number[][] = []
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i], b = cs[(i + 1) % cs.length], ia = a[2] >= NEAR, ib = b[2] >= NEAR
      if (ia) out.push(a)
      if (ia !== ib) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]) }
    }
    return out.length < 3 ? null : out.map(proj)
  }
  const shade = (z: number) => { const t = Math.min(1, Math.max(0, (z - 0.4) / 5.2)); return `rgb(${Math.round(246 - 150 * t)},${Math.round(241 - 150 * t)},${Math.round(228 - 132 * t)})` }
  const fillPoly = (pts: number[][], col: string) => { c.fillStyle = col; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.fill() }
  const outline = (pts: number[][], seed: number, w: number, a: number) => { for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; line(c, p[0], p[1], q[0], q[1], seed + i * 13 + st.boil, { w, a, amp: 1.3 * u }) } }

  // 奥の暗がり: 鉛筆でぐりぐり塗ってある
  c.fillStyle = '#5d5b63'; c.fillRect(0, 0, W, H)
  c.strokeStyle = 'rgba(30,30,40,.5)'; c.lineWidth = 1.2 * u
  c.beginPath()
  for (let i = 0; i < 60; i++) { const y = H * 0.25 + hash(i, 5) * H * 0.5; c.moveTo(W * 0.2 + hash(i, 1) * W * 0.2, y); c.lineTo(W * 0.6 + hash(i, 2) * W * 0.2, y + (hash(i, 3) - 0.5) * 30) }
  c.stroke()

  const cx = Math.floor(cam.x), cy = Math.floor(cam.y)
  const floors: Item[] = [], things: Item[] = []
  for (let y = Math.max(0, cy - 6); y <= Math.min(GH - 1, cy + 6); y++) for (let x = Math.max(0, cx - 6); x <= Math.min(GW - 1, cx + 6); x++) {
    const id = maze.at[y * GW + x]
    if (id < 0) continue
    const cell = maze.cells[id]
    const zc = (x + 0.5 - cam.x) * fx + (y + 0.5 - cam.y) * fy
    if (zc < -1.2 || Math.abs(x - cx) + Math.abs(y - cy) > 7) continue
    floors.push({ z: zc, draw: () => {
      const fl = poly([[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]])
      if (fl) { fillPoly(fl, shade(zc + 0.5)); if (st.read[id] === 2) hatch(c, fl, id, 9 * u, 0.3, 1, hexRgb(HUES[cell.chapter])); outline(fl, id * 31, 1 * u, 0.4) }
      const ce = poly([[x, y, 1], [x + 1, y, 1], [x + 1, y + 1, 1], [x, y + 1, 1]])
      if (ce) { fillPoly(ce, shade(zc + 1.6)); outline(ce, id * 37 + 5, 0.9 * u, 0.28) }
    } })
    for (let d = 0; d < 4; d++) {
      // その辺の両端 (北・東・南・西)
      const ax = x + (d === 1 || d === 2 ? 1 : 0), ay = y + (d === 2 || d === 3 ? 1 : 0), bx = x + (d === 0 || d === 1 ? 1 : 0), by = y + (d === 1 || d === 2 ? 1 : 0)
      const mx = (ax + bx) / 2, my = (ay + by) / 2, z = (mx - cam.x) * fx + (my - cam.y) * fy
      const seed = id * 50 + d * 7
      if (!cell.open[d]) {
        things.push({ z, draw: () => {
          const w = poly([[ax, ay, 0], [bx, by, 0], [bx, by, 1], [ax, ay, 1]])
          if (!w) return
          fillPoly(w, shade(z))
          hatch(c, w, seed, (d % 2 ? 13 : 7) * u, d % 2 ? 0.2 : 0.34, d < 2 ? 1 : -1)
          if (z > 2.4) hatch(c, w, seed + 3, 8 * u, 0.25, d < 2 ? -1 : 1)
          // 石の目地
          const m1 = poly([[ax, ay, 0.34], [bx, by, 0.34], [bx, by, 0.345], [ax, ay, 0.345]]), m2 = poly([[ax, ay, 0.67], [bx, by, 0.67], [bx, by, 0.675], [ax, ay, 0.675]])
          for (const m of [m1, m2]) if (m && z < 4.5) line(c, m[0][0], m[0][1], m[1][0], m[1][1], seed + 90, { w: 0.9 * u, a: 0.32, amp: 1.2 * u, passes: 1 })
          outline(w, seed + st.boil, 1.7 * u, 0.85)
        } })
      } else if (cell.gate[d] && (d === 1 || d === 2)) {
        // 章の門: 柱 2 本と、番号の入った梁
        const next = maze.cells[maze.at[(y + DY[d]) * GW + x + DX[d]]], ch = Math.max(cell.chapter, next.chapter)
        const at = (t: number) => [ax + (bx - ax) * t, ay + (by - ay) * t]
        things.push({ z, draw: () => {
          const parts = [[at(0), at(0.2), 0, 1], [at(0.8), at(1), 0, 1], [at(0.2), at(0.8), 0.76, 1]] as const
          parts.forEach(([p, q, h0, h1], i) => {
            const w = poly([[p[0], p[1], h0], [q[0], q[1], h0], [q[0], q[1], h1], [p[0], p[1], h1]])
            if (!w) return
            fillPoly(w, shade(z * 0.8)); hatch(c, w, seed + i, 6 * u, 0.3, 1, hexRgb(HUES[ch])); outline(w, seed + i * 5 + st.boil, 1.9 * u, 0.9)
          })
          const a0 = toCam(mx, my, 0.88)
          if (a0[2] > 0.3) { const p = proj(a0), s = F / a0[2]; c.font = `900 ${Math.max(6, s * 0.17)}px 'Noto Sans CJK JP', sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = `rgba(${PENCIL},.9)`; c.fillText(`第 ${ch + 1} 章`, p[0], p[1]) }
        } })
      }
    }
    if (id !== st.here) things.push({ z: zc, draw: () => {
      const b = toCam(x + 0.5, y + 0.5, 0)
      if (b[2] < 0.35) return
      const p = proj(b), s = F / b[2]
      c.save(); c.translate(p[0], p[1]); c.scale(s, -s)
      thing(c, cell, st.read[id], id * 17 + st.boil, 1 / s * u)
      c.restore()
    } })
  }
  floors.sort((a, b) => b.z - a.z).forEach((f) => f.draw())
  things.sort((a, b) => b.z - a.z).forEach((f) => f.draw())
}

export const hexRgb = (h: string) => `${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)}`

/** マスに落ちている物。巻物 = 段落、宝箱 = コード、立て札 = 注意、板 = 箇条書き。単位はマス (y は上向き) */
function thing(c: CanvasRenderingContext2D, cell: Cell, read: number, seed: number, px: number) {
  const a = read === 2 ? 0.4 : 0.95, w = (read === 2 ? 1.2 : 1.9) * px
  const L = (x1: number, y1: number, x2: number, y2: number, k: number, color?: string) => line(c, x1, y1, x2, y2, seed + k, { w, a, amp: 1.2 * px, color })
  const box = (x: number, y: number, bw: number, bh: number, k: number, fill = '#f6f1e4') => { c.fillStyle = fill; c.fillRect(x, y, bw, bh); L(x, y, x + bw, y, k); L(x + bw, y, x + bw, y + bh, k + 1); L(x + bw, y + bh, x, y + bh, k + 2); L(x, y + bh, x, y, k + 3) }
  const red = '200,52,44'
  if (cell.kind === 'code') {
    box(-0.2, 0, 0.4, 0.2, 1, read === 2 ? '#efe6cf' : '#f2d98a')
    if (read === 2) { L(-0.2, 0.2, -0.16, 0.38, 6); L(-0.16, 0.38, 0.24, 0.38, 7); L(0.24, 0.38, 0.2, 0.2, 8) } // 開いたふた
    else { box(-0.2, 0.2, 0.4, 0.1, 6, '#e9c765'); box(-0.035, 0.14, 0.07, 0.09, 12, '#fff') }
    L(-0.1, 0, -0.1, 0.2, 16); L(0.1, 0, 0.1, 0.2, 17)
  } else if (cell.kind === 'note') {
    L(0, 0, 0, 0.3, 1)
    c.fillStyle = '#fff3c9'; c.beginPath(); c.moveTo(0, 0.62); c.lineTo(0.19, 0.28); c.lineTo(-0.19, 0.28); c.closePath(); c.fill()
    L(0, 0.62, 0.19, 0.28, 2, red); L(0.19, 0.28, -0.19, 0.28, 3, red); L(-0.19, 0.28, 0, 0.62, 4, red)
    L(0, 0.53, 0, 0.39, 5, red); L(0, 0.34, 0, 0.325, 6, red)
  } else if (cell.kind === 'list') {
    L(-0.13, 0, -0.13, 0.22, 1); L(0.13, 0, 0.13, 0.22, 2)
    box(-0.2, 0.2, 0.4, 0.3, 3)
    for (let i = 0; i < 3; i++) { L(-0.15, 0.43 - i * 0.08, -0.11, 0.43 - i * 0.08, 10 + i); L(-0.07, 0.43 - i * 0.08, 0.14, 0.43 - i * 0.08, 14 + i) }
  } else {
    box(-0.15, 0.06, 0.3, 0.3, 1)
    for (let i = 0; i < 4; i++) L(-0.1, 0.3 - i * 0.06, 0.1 - (i === 3 ? 0.08 : 0), 0.3 - i * 0.06, 8 + i)
    L(-0.17, 0.06, 0.17, 0.06, 20); L(-0.17, 0.36, 0.17, 0.36, 21)
  }
  if (read === 2) { L(-0.06, 0.52, 0, 0.46, 30, '46,125,70'); L(0, 0.46, 0.12, 0.62, 31, '46,125,70') }
}
