// 方眼紙の地図。入ったマスは鉛筆で壁が描かれ、立ち止まって読んだマスはペンでなぞられて、章の色鉛筆で塗られる。
import { CHAPTERS, DX, DY, GH, GW, HUES } from './maze'
import type { Maze } from './maze'
import { PENCIL, hash, hatch, hexRgb, line } from './sketch'
import type { Cam } from './sketch'

export interface MapState { state: Uint8Array; pen: Float32Array; ink: Float32Array; chap: Float32Array; cam: Cam; goal: number; t: number; rm: boolean }
const INK = '27,40,92', RED = '205,50,42'

export function drawMap(c: CanvasRenderingContext2D, W: number, H: number, maze: Maze, s: MapState, o: { cell: number; ox: number; oy: number; dpr: number; paper?: boolean }) {
  c.setTransform(o.dpr, 0, 0, o.dpr, 0, 0)
  c.clearRect(0, 0, W, H)
  const k = o.cell, X = (x: number) => o.ox + x * k, Y = (y: number) => o.oy + y * k
  if (o.paper) { // 小さい地図は自分で方眼を描く
    c.fillStyle = '#f6f1e3'; c.fillRect(0, 0, W, H)
    c.strokeStyle = 'rgba(92,150,205,.35)'; c.lineWidth = 1; c.beginPath()
    const g = k / 2
    for (let x = ((o.ox % g) + g) % g; x < W; x += g) { c.moveTo(Math.round(x) + 0.5, 0); c.lineTo(Math.round(x) + 0.5, H) }
    for (let y = ((o.oy % g) + g) % g; y < H; y += g) { c.moveTo(0, Math.round(y) + 0.5); c.lineTo(W, Math.round(y) + 0.5) }
    c.stroke()
  }
  const u = k / 48
  // 下絵: 手引きの道筋は、最初から青鉛筆の点線で写してある (脇の小部屋は載っていない)。歩いた所から本物の線に変わる
  const BLUE = '70,128,190'
  c.save(); c.strokeStyle = `rgba(${BLUE},.75)`; c.lineWidth = Math.max(1.2, 1.6 * u); c.lineCap = 'round'; c.setLineDash([Math.max(2, 4 * u), Math.max(3, 6 * u)])
  c.beginPath()
  let prev: { x: number; y: number } | null = null
  for (const cell of maze.cells) {
    if (cell.main < 0) continue
    const cx = X(cell.x + 0.5), cy = Y(cell.y + 0.5)
    if (prev && !(s.state[cell.id] && s.state[cell.id - 1])) { c.moveTo(prev.x, prev.y); c.lineTo(cx, cy) }
    prev = { x: cx, y: cy }
    if (!s.state[cell.id]) c.rect(X(cell.x) + k * 0.2, Y(cell.y) + k * 0.2, k * 0.6, k * 0.6)
  }
  c.stroke(); c.restore()
  for (const cell of maze.cells) {
    const st = s.state[cell.id]
    if (!st) continue
    const x0 = X(cell.x), y0 = Y(cell.y), pen = Math.min(1, s.pen[cell.id]), ink = Math.min(1, s.ink[cell.id])
    if (x0 > W + k || y0 > H + k || x0 < -k * 2 || y0 < -k * 2) continue
    if (ink > 0) hatch(c, [[x0 + 2, y0 + 2], [x0 + 2 + (k - 4) * ink, y0 + 2], [x0 + 2 + (k - 4) * ink, y0 + k - 2], [x0 + 2, y0 + k - 2]], cell.id, 5 * u + 2, 0.5, 1, hexRgb(HUES[cell.chapter]))
    for (let d = 0; d < 4; d++) {
      const ax = x0 + (d === 1 || d === 2 ? k : 0), ay = y0 + (d === 2 || d === 3 ? k : 0), bx = x0 + (d === 0 || d === 1 ? k : 0), by = y0 + (d === 1 || d === 2 ? k : 0)
      const seed = cell.id * 40 + d
      if (!cell.open[d]) {
        line(c, ax, ay, bx, by, seed, { w: 1.5, a: 0.75, amp: 1.2, frac: Math.min(1, pen * 1.6 - d * 0.15) })
        if (ink > 0) line(c, ax, ay, bx, by, seed + 5, { w: 2.3, a: 0.95, amp: 0.6, color: INK, passes: 1, frac: Math.min(1, ink * 1.6 - d * 0.15) })
      } else if (cell.gate[d] && pen > 0.5) {
        // 門: 開口の両側に短い線
        const mx = (ax + bx) / 2, my = (ay + by) / 2, tx = (bx - ax) / k, ty = (by - ay) / k
        const col = hexRgb(HUES[Math.max(cell.chapter, maze.cells[maze.at[(cell.y + DY[d]) * GW + cell.x + DX[d]]].chapter)])
        for (const sg of [-1, 1]) line(c, mx + tx * sg * k * 0.5, my + ty * sg * k * 0.5, mx + tx * sg * k * 0.2, my + ty * sg * k * 0.2, seed + sg, { w: 3, a: 0.95, amp: 0.5, color: col, passes: 1 })
      } else if (cell.open[d]) {
        // まだ入っていない先には、赤鉛筆で「？」
        const n = maze.at[(cell.y + DY[d]) * GW + cell.x + DX[d]]
        if (n >= 0 && !s.state[n] && maze.cells[n].main < 0 && pen > 0.8) { c.font = `900 ${Math.round(k * 0.5)}px 'Noto Sans CJK JP', sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = `rgba(${RED},.85)`; c.fillText('？', x0 + k / 2 + DX[d] * k + (hash(n) - 0.5) * 4, y0 + k / 2 + DY[d] * k) }
      }
    }
    if (pen > 0.7 && k > 20) { // マスの中身の印
      const cx = x0 + k / 2, cy = y0 + k / 2, q = k * 0.16, a = st === 2 ? 0.95 : 0.6, col = st === 2 ? INK : PENCIL
      const L = (x1: number, y1: number, x2: number, y2: number, n: number, color = col) => line(c, cx + x1 * q, cy + y1 * q, cx + x2 * q, cy + y2 * q, cell.id * 9 + n, { w: 1.4, a, amp: 0.6, passes: 1, color })
      if (cell.kind === 'code') { L(-1, -0.6, 1, -0.6, 1); L(1, -0.6, 1, 0.8, 2); L(1, 0.8, -1, 0.8, 3); L(-1, 0.8, -1, -0.6, 4); L(-1, 0, 1, 0, 5) }
      else if (cell.kind === 'note') { L(0, -1, 0, 0.3, 1, RED); L(0, 0.75, 0, 0.9, 2, RED) }
      else if (cell.kind === 'list') { for (let i = -1; i <= 1; i++) L(-0.8, i * 0.6, 0.8, i * 0.6, i + 3) }
      else if (cell.kind === 'title') { L(-0.6, 1, -0.6, -1, 1); L(-0.6, -1, 0.8, -0.5, 2); L(0.8, -0.5, -0.6, 0, 3) }
      else { c.fillStyle = `rgba(${col},${a})`; c.beginPath(); c.arc(cx, cy, Math.max(1.5, k * 0.05), 0, 7); c.fill() }
    }
  }
  // 章の名前: 見つけた章だけ、色鉛筆で書き込まれる
  if (k > 20) CHAPTERS.forEach((name, ci) => {
    const p = s.chap[ci] > 0 ? s.chap[ci] : 1, faint = s.chap[ci] <= 0
    const list = maze.cells.filter((q) => q.chapter === ci && q.kind !== 'title')
    const lx = X(list.reduce((n, q) => n + q.x + 0.5, 0) / list.length), ly = Y(list.reduce((n, q) => n + q.y + 0.5, 0) / list.length) - k * 0.42
    const text = `${ci + 1} ${name}`
    c.save(); c.translate(lx, ly); c.rotate((hash(ci, 4) - 0.5) * 0.12)
    c.font = `900 ${Math.round(k * 0.3)}px 'Noto Sans CJK JP', sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'
    const w = c.measureText(text).width
    c.beginPath(); c.rect(-w / 2 - 4, -k * 0.3, (w + 8) * Math.min(1, p), k * 0.6); c.clip()
    c.lineWidth = 5; c.strokeStyle = 'rgba(246,241,227,.92)'; c.lineJoin = 'round'; c.strokeText(text, 0, 0)
    c.fillStyle = faint ? `rgba(${BLUE},.8)` : `rgb(${hexRgb(HUES[ci])})`; c.fillText(text, 0, 0)
    c.restore()
  })
  if (s.goal >= 0) { const g = maze.cells[s.goal]; c.strokeStyle = `rgba(${RED},.9)`; c.lineWidth = 2; c.setLineDash([4, 4]); c.beginPath(); c.arc(X(g.x + 0.5), Y(g.y + 0.5), k * 0.38, 0, 7); c.stroke(); c.setLineDash([]) }
  // 自分: 赤鉛筆の矢印
  const px = X(s.cam.x), py = Y(s.cam.y), r = k * 0.3
  c.save(); c.translate(px, py); c.rotate(s.cam.yaw)
  c.fillStyle = `rgba(${RED},.95)`; c.strokeStyle = '#fff'; c.lineWidth = 2; c.lineJoin = 'round'
  c.beginPath(); c.moveTo(0, -r * 1.25); c.lineTo(r * 0.85, r * 0.9); c.lineTo(0, r * 0.45); c.lineTo(-r * 0.85, r * 0.9); c.closePath(); c.stroke(); c.fill()
  c.restore()
}

export const cellAt = (maze: Maze, px: number, py: number, o: { cell: number; ox: number; oy: number }) => {
  const x = Math.floor((px - o.ox) / o.cell), y = Math.floor((py - o.oy) / o.cell)
  return x < 0 || y < 0 || x >= GW || y >= GH ? -1 : maze.at[y * GW + x]
}
