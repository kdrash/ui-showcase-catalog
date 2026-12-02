// ドキュメントを迷宮に組む。段落 1 つが通路の 1 マス、注意書きは脇の小部屋 (寄らずに通り過ぎられる)、章の境目は門。
import { DOC_LEAD, DOC_TITLE, SECTIONS } from './data'
import { mulberry32 } from '../_shared/util'

export type Kind = 'title' | 'p' | 'code' | 'note' | 'list'
export interface Cell {
  id: number; x: number; y: number; kind: Kind; text: string; items: string[]
  chapter: number
  /** 本筋の何マス目か (小部屋は -1) */
  main: number
  /** 小部屋がつながっている本筋のマス */
  host: number
  /** 北・東・南・西が開いているか */
  open: boolean[]
  /** その辺が章の門か */
  gate: boolean[]
  /** 章の中で何枚目の紙片か */
  nth: number; of: number
}
export const GW = 9, GH = 11
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]
export const CHAPTERS = SECTIONS.map((s) => s.title)
/** 章ごとの色鉛筆 */
export const HUES = ['#d9534f', '#e08a2c', '#c9a31a', '#6aa84f', '#2f9e8f', '#3d85c6', '#5b5fc7', '#9a5bc0', '#c7568b']

interface Blk { kind: Kind; text: string; items: string[]; chapter: number }

export function buildMaze() {
  const main: Blk[] = [{ kind: 'title', text: DOC_LEAD, items: [DOC_TITLE], chapter: 0 }]
  const notes: { blk: Blk; host: number }[] = []
  SECTIONS.forEach((s, ci) => {
    for (const b of s.blocks) {
      const last = main[main.length - 1]
      if (b.t === 'note') notes.push({ blk: { kind: 'note', text: b.text, items: [], chapter: ci }, host: main.length - 1 })
      else if (b.t === 'list' && last.kind === 'list' && last.chapter === ci) last.items.push(b.text)
      else main.push({ kind: b.t === 'list' ? 'list' : b.t, text: b.t === 'list' ? '' : b.text, items: b.t === 'list' ? [b.text] : [], chapter: ci })
    }
  })
  // 自分を踏まない一筆書きを、まっすぐ気味に探す。行き詰まったら戻る。種を変えて、小部屋の置き場まで揃うものを採る
  const N = main.length
  let path: number[] = [], rooms: number[] = []
  for (let seed = 3; seed < 400 && !rooms.length; seed++) {
    const rnd = mulberry32(seed), used = new Int16Array(GW * GH).fill(-1)
    const p: number[] = []
    let budget = 30000
    const go = (x: number, y: number, d: number): boolean => {
      if (--budget < 0) return false
      const k = y * GW + x
      used[k] = p.length; p.push(k)
      if (p.length === N) return true
      const order = rnd() < 0.62 ? [d, (d + 1) % 4, (d + 3) % 4] : rnd() < 0.5 ? [(d + 1) % 4, (d + 3) % 4, d] : [(d + 3) % 4, (d + 1) % 4, d]
      for (const nd of order) {
        const nx = x + DX[nd], ny = y + DY[nd]
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || used[ny * GW + nx] >= 0) continue
        if (go(nx, ny, nd)) return true
      }
      used[k] = -1; p.pop()
      return false
    }
    if (!go(0, GH - 1, 0)) continue
    const taken = new Set(p), r: number[] = []
    for (const n of notes) {
      const k = p[n.host], x = k % GW, y = Math.floor(k / GW)
      const free = [0, 1, 2, 3].map((d) => ({ x: x + DX[d], y: y + DY[d] })).filter((q) => q.x >= 0 && q.y >= 0 && q.x < GW && q.y < GH && !taken.has(q.y * GW + q.x))
      if (!free.length) break
      const q = free[Math.floor(rnd() * free.length)]
      taken.add(q.y * GW + q.x); r.push(q.y * GW + q.x)
    }
    if (r.length === notes.length) { path = p; rooms = r }
  }
  const cells: Cell[] = []
  const mk = (k: number, b: Blk, mainIdx: number, host: number): Cell => ({ id: cells.length, x: k % GW, y: Math.floor(k / GW), kind: b.kind, text: b.text, items: b.items, chapter: b.chapter, main: mainIdx, host, open: [false, false, false, false], gate: [false, false, false, false], nth: 0, of: 0 })
  path.forEach((k, i) => cells.push(mk(k, main[i], i, -1)))
  rooms.forEach((k, i) => cells.push(mk(k, notes[i].blk, -1, notes[i].host)))
  const link = (a: Cell, b: Cell, gate: boolean) => {
    const d = [0, 1, 2, 3].find((q) => a.x + DX[q] === b.x && a.y + DY[q] === b.y)!
    a.open[d] = true; b.open[(d + 2) % 4] = true
    if (gate) { a.gate[d] = true; b.gate[(d + 2) % 4] = true }
  }
  for (let i = 1; i < N; i++) link(cells[i - 1], cells[i], cells[i - 1].chapter !== cells[i].chapter && cells[i - 1].kind !== 'title')
  for (let i = N; i < cells.length; i++) link(cells[cells[i].host], cells[i], false)
  CHAPTERS.forEach((_, ci) => { const list = cells.filter((c) => c.chapter === ci && c.kind !== 'title').sort((a, b) => (a.main < 0 ? a.host + 0.5 : a.main) - (b.main < 0 ? b.host + 0.5 : b.main)); list.forEach((c, i) => { c.nth = i + 1; c.of = list.length }) })
  const at = new Int16Array(GW * GH).fill(-1)
  cells.forEach((c) => { at[c.y * GW + c.x] = c.id })
  const neighbor = (c: Cell, d: number) => (c.open[d] ? at[(c.y + DY[d]) * GW + c.x + DX[d]] : -1)
  /** from から to までのマスの列 (from は含まない) */
  const route = (from: number, to: number, ok: (id: number) => boolean = () => true) => {
    const prev = new Int16Array(cells.length).fill(-2), q = [from]
    prev[from] = -1
    for (let h = 0; h < q.length; h++) {
      const c = cells[q[h]]
      if (c.id === to) break
      for (let d = 0; d < 4; d++) { const n = neighbor(c, d); if (n >= 0 && prev[n] === -2 && ok(n)) { prev[n] = c.id; q.push(n) } }
    }
    if (prev[to] === -2) return null
    const out: number[] = []
    for (let k = to; k !== from; k = prev[k]) out.unshift(k)
    return out
  }
  const firstOf = CHAPTERS.map((_, ci) => cells.find((c) => c.chapter === ci && c.kind !== 'title' && c.main >= 0)!.id)
  return { cells, at, neighbor, route, mainCount: N, firstOf }
}
export type Maze = ReturnType<typeof buildMaze>
