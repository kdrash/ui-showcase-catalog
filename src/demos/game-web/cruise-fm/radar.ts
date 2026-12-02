// 丸いレーダー。進む向きがいつも上で、地図の方が回る。道順は局の色の線、曲の境目は黄色い印。
import { P } from './world'
import type { Route } from './world'

export function drawRadar(c: CanvasRenderingContext2D, size: number, o: { route: Route; s: number; x: number; z: number; yaw: number; marks: number[]; color: string; t: number; frac: number; rm: boolean }) {
  const R = size / 2, range = 175, k = (R - 4) / range, sn = Math.sin(o.yaw), cs = Math.cos(o.yaw)
  const X = (wx: number, wz: number) => R - ((wx - o.x) * cs - (wz - o.z) * sn) * k
  const Y = (wx: number, wz: number) => R - ((wx - o.x) * sn + (wz - o.z) * cs) * k
  c.clearRect(0, 0, size, size)
  c.save(); c.beginPath(); c.arc(R, R, R, 0, Math.PI * 2); c.clip()
  c.fillStyle = 'rgba(16,20,28,.86)'; c.fillRect(0, 0, size, size)
  // 碁盤の目の道
  c.strokeStyle = 'rgba(255,255,255,.2)'; c.lineWidth = Math.max(2, 14 * k); c.lineCap = 'butt'
  const i0 = Math.floor((o.x - range * 1.5) / P), i1 = Math.ceil((o.x + range * 1.5) / P), j0 = Math.floor((o.z - range * 1.5) / P), j1 = Math.ceil((o.z + range * 1.5) / P)
  c.beginPath()
  for (let i = i0; i <= i1; i++) { c.moveTo(X(i * P, j0 * P), Y(i * P, j0 * P)); c.lineTo(X(i * P, j1 * P), Y(i * P, j1 * P)) }
  for (let j = j0; j <= j1; j++) { c.moveTo(X(i0 * P, j * P), Y(i0 * P, j * P)); c.lineTo(X(i1 * P, j * P), Y(i1 * P, j * P)) }
  c.stroke()
  // 道順: 走ってきた分は薄く、これから走る分は局の色
  const p = { x: 0, z: 0 }
  const line = (a: number, b: number, w: number, col: string) => {
    c.beginPath()
    for (let s = a; s <= b; s += 5) { o.route.at(s, p); if (s === a) c.moveTo(X(p.x, p.z), Y(p.x, p.z)); else c.lineTo(X(p.x, p.z), Y(p.x, p.z)) }
    c.lineWidth = w; c.strokeStyle = col; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke()
  }
  const from = Math.max(o.route.base, o.s - 200)
  line(from, o.s, size * 0.035, 'rgba(255,255,255,.3)')
  line(o.s, o.s + range * 2.4, size * 0.085, '#000'); line(o.s, o.s + range * 2.4, size * 0.05, o.color)
  c.restore()
  // 曲の境目: 範囲の外なら縁に張り付く
  o.marks.forEach((m, i) => {
    o.route.at(m, p)
    let x = X(p.x, p.z) - R, y = Y(p.x, p.z) - R
    const d = Math.hypot(x, y), lim = R - size * 0.07
    if (d > lim) { x *= lim / d; y *= lim / d }
    const u = size * (i === 0 ? 0.062 : 0.045) * (i === 0 && !o.rm ? 1 + 0.18 * Math.sin(o.t * 7) : 1)
    c.fillStyle = '#000'; c.fillRect(R + x - u - 2.5, R + y - u - 2.5, u * 2 + 5, u * 2 + 5)
    c.fillStyle = i === 0 ? '#ffe21f' : '#fff'; c.fillRect(R + x - u, R + y - u, u * 2, u * 2)
  })
  // 北
  const nx = -(0 * cs - -1 * sn), ny = -(0 * sn + -1 * cs), nr = R - size * 0.075
  c.fillStyle = '#000'; c.beginPath(); c.arc(R + nx * nr, R + ny * nr, size * 0.062, 0, Math.PI * 2); c.fill()
  c.fillStyle = '#fff'; c.font = `900 ${Math.round(size * 0.085)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', R + nx * nr, R + ny * nr + 1)
  // 車
  const a = size * 0.075
  c.beginPath(); c.moveTo(R, R - a * 1.3); c.lineTo(R + a, R + a); c.lineTo(R, R + a * 0.5); c.lineTo(R - a, R + a); c.closePath()
  c.lineWidth = size * 0.03; c.strokeStyle = '#000'; c.lineJoin = 'round'; c.stroke(); c.fillStyle = '#fff'; c.fill()
  // 縁: いまの曲の進み具合
  c.lineWidth = size * 0.035; c.strokeStyle = o.color; c.lineCap = 'butt'
  c.beginPath(); c.arc(R, R, R - size * 0.018, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * o.frac); c.stroke()
}
