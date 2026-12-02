// カードの中身と絵。絵は Codex の木版画 (./assets) をそのまま読み込む。
// assets に画像が増えれば、手を入れなくても枚数が増える。
import * as THREE from 'three'
import { mulberry32 } from '../_shared/util'

export interface CardData { file: string; url: string; title: string; category: string; minutes: number; summary: string; body: string[] }
interface Raw { file: string; title?: string; category?: string; minutes?: number; summary?: string; body?: string | string[] }

const urls = import.meta.glob<string>('./assets/*.{webp,png,jpg}', { eager: true, import: 'default' })
const jsons = import.meta.glob<Raw[]>('./assets/cards.json', { eager: true, import: 'default' })

const byFile = new Map<string, string>()
for (const [path, url] of Object.entries(urls)) byFile.set(path.split('/').pop()!, url)
const find = (re: RegExp) => [...byFile.entries()].find(([f]) => re.test(f))?.[1] ?? null

/** カードの裏面と卓の絵 (無ければコードで描く) */
export const BACK_URL = find(/back|ura|裏/i)
export const TABLE_URL = find(/table|desk|surface|felt|卓/i)

// cards.json が無い・足りないときの控え
const FALLBACK: Record<string, Omit<Raw, 'file'>> = {
  'bakery.webp': { title: '夜明け前のパン屋', category: '食', minutes: 4, summary: '午前三時、パン職人は生地に触れてその日の水温を決める。' },
  'ferry.webp': { title: '島へ渡る最終便', category: '旅', minutes: 7, summary: '夜の最終便には、夕食帰りの人も勤務明けの人も乗る。' },
  'radio.webp': { title: '午前二時の選曲', category: '音', minutes: 5, summary: '深夜番組の選曲表には、針を落とす場所まで記されている。' },
  'garden.webp': { title: '温室を照らす月', category: '暮らし', minutes: 6, summary: '夕方に開く花の匂いをたどって、夜の温室を歩く。' },
}

function build(): CardData[] {
  const listed = Object.values(jsons)[0]
  const raws: Raw[] = Array.isArray(listed) ? listed.slice() : []
  for (const f of byFile.keys()) {
    if (/back|ura|裏|table|desk|surface|felt|卓/i.test(f)) continue
    if (!raws.some((r) => r.file === f)) raws.push({ file: f, ...FALLBACK[f] })
  }
  return raws.filter((r) => byFile.has(r.file)).map((r) => ({
    file: r.file, url: byFile.get(r.file)!,
    title: r.title ?? r.file.replace(/\.\w+$/, ''), category: r.category ?? '記事', minutes: Math.max(1, Math.round(r.minutes ?? 5)),
    summary: r.summary ?? '', body: Array.isArray(r.body) ? r.body : r.body ? r.body.split(/\n+/) : [],
  }))
}
export const CARDS = build()

// ---------- 色と書体 (木版画に合わせる) ----------
export const INK = '#171b46', IVORY = '#efe1b6', AMBER = '#f0902a', PAPER = '#f3e8c6'
export const SERIF = "'Noto Serif CJK JP','Hiragino Mincho ProN','Yu Mincho',serif"
export const CARD_W = 1, CARD_H = 1.4
const TW = 600, TH = 840

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}
function grain(g: CanvasRenderingContext2D, seed: number, n: number, color: string) {
  const rnd = mulberry32(seed)
  g.fillStyle = color
  for (let i = 0; i < n; i++) g.fillRect(rnd() * TW, rnd() * TH, 1 + rnd() * 1.6, 1 + rnd() * 1.6)
}
function wrap(g: CanvasRenderingContext2D, text: string, maxW: number) {
  const lines: string[] = []
  let line = ''
  for (const ch of text) {
    if (g.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch } else line += ch
  }
  if (line) lines.push(line)
  return lines
}

export type Stamp = null | 'read' | 'skip'

/** カードの表を描く。stamp があれば判子を重ねる */
export function drawFace(canvas: HTMLCanvasElement, c: CardData, img: HTMLImageElement | null, stamp: Stamp) {
  canvas.width = TW; canvas.height = TH
  const g = canvas.getContext('2d')!
  g.clearRect(0, 0, TW, TH)
  roundRect(g, 0, 0, TW, TH, 30)
  g.save()
  g.clip()
  g.fillStyle = IVORY
  g.fillRect(0, 0, TW, TH)
  grain(g, c.title.length * 7 + 3, 900, 'rgba(120,96,40,.10)')
  // 絵
  const m = 30, s = TW - m * 2
  g.fillStyle = INK
  g.fillRect(m, m, s, s)
  if (img) g.drawImage(img, m, m, s, s)
  g.strokeStyle = INK
  g.lineWidth = 5
  g.strokeRect(m, m, s, s)
  // 分類と題
  g.fillStyle = '#8a5a1c'
  g.font = `700 30px ${SERIF}`
  g.textBaseline = 'alphabetic'
  g.fillText(c.category, m + 4, m + s + 56)
  g.fillStyle = INK
  let size = 64
  g.font = `900 ${size}px ${SERIF}`
  let lines = wrap(g, c.title, s - 8)
  while (lines.length > 2 && size > 40) { size -= 4; g.font = `900 ${size}px ${SERIF}`; lines = wrap(g, c.title, s - 8) }
  lines.slice(0, 2).forEach((l, i) => g.fillText(l, m + 2, m + s + 56 + (i + 1) * (size + 12) + 6))
  // 読むのにかかる分 = このカードの「重さ」
  const cx = m + 12, cy = m + 12 // 手札は右の札が上に重なるので、見える側 (左上) に置く
  g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.fillStyle = IVORY; g.fill()
  g.beginPath(); g.arc(cx, cy, 53, 0, Math.PI * 2); g.fillStyle = AMBER; g.fill()
  g.lineWidth = 4; g.strokeStyle = INK; g.stroke()
  g.fillStyle = INK
  g.textAlign = 'center'
  g.font = `900 62px ${SERIF}`
  g.fillText(String(c.minutes), cx - 8, cy + 22)
  g.font = `700 24px ${SERIF}`
  g.fillText('分', cx + 28, cy + 24)
  g.textAlign = 'left'
  if (stamp) {
    g.save()
    g.translate(TW / 2, m + s * 0.5)
    g.rotate(stamp === 'read' ? -0.2 : 0.16)
    const col = stamp === 'read' ? '#d6392a' : '#3a4270'
    g.strokeStyle = col; g.fillStyle = col
    g.globalAlpha = 0.9
    g.lineWidth = 12
    roundRect(g, -170, -84, 340, 168, 18); g.stroke()
    g.lineWidth = 4
    roundRect(g, -152, -66, 304, 132, 10); g.stroke()
    g.font = `900 104px ${SERIF}`
    g.textAlign = 'center'
    g.fillText(stamp === 'read' ? '読了' : '見送', 0, 38)
    g.restore()
    if (stamp === 'skip') { g.fillStyle = 'rgba(23,27,70,.34)'; g.fillRect(0, 0, TW, TH) }
  }
  g.restore()
}

/** カードの裏。Codex の裏面の絵があれば使い、無ければ描く */
export function drawBack(canvas: HTMLCanvasElement, img: HTMLImageElement | null) {
  canvas.width = TW; canvas.height = TH
  const g = canvas.getContext('2d')!
  g.clearRect(0, 0, TW, TH)
  roundRect(g, 0, 0, TW, TH, 30)
  g.save()
  g.clip()
  g.fillStyle = IVORY
  g.fillRect(0, 0, TW, TH)
  const m = 22
  g.fillStyle = INK
  roundRect(g, m, m, TW - m * 2, TH - m * 2, 14); g.fill()
  if (img) {
    // 正方形の絵を、縦長のカードの中央に置き、上下は同じ絵の帯で埋める
    const s = TW - m * 2
    g.save()
    roundRect(g, m, m, s, TH - m * 2, 14); g.clip()
    const sw = img.naturalWidth, sh = img.naturalHeight
    g.drawImage(img, 0, 0, sw, sh, m, TH / 2 - s / 2, s, s)
    const band = (TH - m * 2 - s) / 2
    g.drawImage(img, sw * 0.08, sh * 0.02, sw * 0.84, sh * 0.16, m, m, s, band + 2)
    g.drawImage(img, sw * 0.08, sh * 0.82, sw * 0.84, sh * 0.16, m, TH - m - band - 2, s, band + 2)
    g.restore()
  } else {
    g.strokeStyle = IVORY
    g.lineWidth = 3
    for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(TW / 2, TH / 2, 40 + i * 30, 0, Math.PI * 2); g.globalAlpha = 0.9 - i * 0.08; g.stroke() }
    g.globalAlpha = 1
    g.fillStyle = AMBER
    g.fillRect(TW / 2 - 22, TH / 2 - 22, 44, 44)
  }
  g.strokeStyle = IVORY
  g.lineWidth = 3
  roundRect(g, m + 12, m + 12, TW - (m + 12) * 2, TH - (m + 12) * 2, 8); g.stroke()
  g.restore()
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url })
}

export function makeTexture(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer) {
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  t.generateMipmaps = true
  return t
}
