// ブラウン管の中身。赤チャンネル = 琥珀 (自分の機械・自分の声)、緑チャンネル = 緑 (受信したもの)。
import { BAND_MAX, BAND_MIN, GARBLE, STATIONS, YOU_FACE } from './data'
import { FH, FW, faceCanvas } from './face'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const G = (v: number) => `rgb(0,${Math.round(clamp(v, 0, 1) * 255)},0)`
const A = (v: number) => `rgb(${Math.round(clamp(v, 0, 1) * 255)},0,0)`
const ink = (chan: 'g' | 'r', v: number) => (chan === 'g' ? G(v) : A(v))
const FONT = '"Noto Sans CJK JP","Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif'
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }
export const fmt = (f: number) => f.toFixed(2)

export interface View {
  t: number
  f: number
  portrait: boolean
  rm: boolean
  /** いちばん近い局 (聞こえる範囲に無ければ -1) と、その像の合い具合 0..1 */
  near: number
  clarity: number
  /** 針が指している生の感度 0..1 */
  raw: number
  status: string
  statusHot: boolean
  line: null | { who: 'op' | 'you' | 'sys'; text: string; shown: number; done: boolean }
  asking: boolean
  inCall: boolean
  callName: string
  opMouth: 0 | 1 | 2
  youMouth: 0 | 1 | 2
  opBlink: boolean
  youBlink: boolean
  known: boolean[]
  marked: boolean[]
  audible: boolean[]
  lockFlash: number
  memo: null | { st: number; t: number }
  spun: boolean
}

let tiles: HTMLCanvasElement[] | null = null
function noiseTiles() {
  if (tiles) return tiles
  tiles = []
  for (let k = 0; k < 5; k++) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 96
    const x = c.getContext('2d')!, im = x.createImageData(128, 96)
    for (let i = 0; i < im.data.length; i += 4) { const r = Math.random(); im.data[i + 1] = r < 0.42 ? 60 + Math.random() * 195 : 0; im.data[i + 3] = r < 0.42 ? 255 : 0 }
    x.putImageData(im, 0, 0)
    tiles.push(c)
  }
  return tiles
}
function staticOn(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha: number, t: number) {
  if (alpha <= 0.01) return
  const ts = noiseTiles(), k = Math.floor(t * 24)
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip()
  c.globalAlpha = Math.min(1, alpha)
  const tile = ts[k % ts.length], ox = Math.floor(hash(k, 1) * 64), oy = Math.floor(hash(k, 2) * 48)
  for (let yy = y - oy; yy < y + h; yy += 96) for (let xx = x - ox; xx < x + w; xx += 128) c.drawImage(tile, xx, yy)
  c.restore()
}

const SEG = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']
function digit(c: CanvasRenderingContext2D, n: number, x: number, y: number, w: number, h: number, t: number, v: number) {
  const on = SEG[n]
  const seg = (k: string, rx: number, ry: number, rw: number, rh: number) => { c.fillStyle = A(on.includes(k) ? v : 0.1); c.fillRect(Math.round(rx), Math.round(ry), Math.round(rw), Math.round(rh)) }
  const hh = h / 2
  seg('a', x + t * 0.6, y, w - t * 1.2, t); seg('g', x + t * 0.6, y + hh - t / 2, w - t * 1.2, t); seg('d', x + t * 0.6, y + h - t, w - t * 1.2, t)
  seg('f', x, y + t * 0.6, t, hh - t * 0.9); seg('b', x + w - t, y + t * 0.6, t, hh - t * 0.9)
  seg('e', x, y + hh + t * 0.3, t, hh - t * 0.9); seg('c', x + w - t, y + hh + t * 0.3, t, hh - t * 0.9)
}
/** 周波数の大きな数字。返り値は幅 */
function bigFreq(c: CanvasRenderingContext2D, f: number, cx: number, y: number, h: number, v: number) {
  const s = fmt(f), w = Math.round(h * 0.52), t = Math.max(2, Math.round(h * 0.13)), gap = Math.round(h * 0.16), dot = t + 1
  const total = w * 4 + gap * 3 + dot + gap
  let x = Math.round(cx - total / 2)
  for (const ch of s) {
    if (ch === '.') { c.fillStyle = A(v); c.fillRect(x, y + h - dot, dot, dot); x += dot + gap; continue }
    digit(c, Number(ch), x, y, w, h, t, v); x += w + gap
  }
  return total
}

const widths = new Map<string, number>()
function cw(c: CanvasRenderingContext2D, ch: string, px: number) {
  const k = `${px}|${ch}`
  let w = widths.get(k)
  if (w == null) { w = c.measureText(ch).width; widths.set(k, w) }
  return w
}
const NO_HEAD = '、。」）！？…ー'
/** 文章を 1 文字ずつ置く。受信が悪いほど文字が化ける。周波数の数字は琥珀で光る */
function typeText(c: CanvasRenderingContext2D, text: string, shown: number, x0: number, y0: number, w: number, lineH: number, px: number, chan: 'g' | 'r', garble: number, t: number, maxLines: number) {
  c.font = `700 ${px}px ${FONT}`
  c.textBaseline = 'top'
  const hot = new Uint8Array(text.length)
  for (const m of text.matchAll(/\d\d\.\d\d/g)) for (let i = 0; i < m[0].length; i++) hot[m.index + i] = 1
  // 行に割る
  const lines: number[][] = [[]]
  let x = 0
  for (let i = 0; i < text.length; i++) {
    const wch = cw(c, text[i], px)
    if (x + wch > w && !NO_HEAD.includes(text[i])) { lines.push([]); x = 0 }
    lines[lines.length - 1].push(i); x += wch
  }
  // 入りきらないときは、いま打っている行が見えるように上へ送る
  let lastShownLine = 0
  lines.forEach((l, li) => { if (l.length && l[0] < shown) lastShownLine = li })
  const first = Math.max(0, lastShownLine - maxLines + 1)
  const k = Math.floor(t * 14)
  let ex = x0, ey = y0
  for (let li = first; li < Math.min(lines.length, first + maxLines); li++) {
    let xx = x0
    const yy = y0 + (li - first) * lineH
    for (const i of lines[li]) {
      const wch = cw(c, text[i], px)
      if (i < shown) {
        const bad = garble > 0 && text[i] !== ' ' && hash(i * 3.1 + 7, k + i) < garble
        const ch = bad ? GARBLE[Math.floor(hash(i, k * 1.7) * GARBLE.length)] : text[i]
        c.fillStyle = bad ? ink(chan, 0.5) : hot[i] ? A(1) : ink(chan, 0.95)
        c.fillText(ch, Math.round(xx + (bad ? (wch - cw(c, ch, px)) / 2 : 0)), yy)
        if (hot[i] && !bad) c.fillRect(Math.round(xx), yy + px + 1, Math.ceil(wch), 1)
        ex = xx + wch; ey = yy
      }
      xx += wch
    }
  }
  return { ex, ey }
}

function plate(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, chan: 'g' | 'r', solid: boolean, px: number) {
  c.fillStyle = ink(chan, solid ? 0.9 : 0.16); c.fillRect(x, y, w, h)
  c.font = `700 ${px}px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'center'
  c.fillStyle = solid ? '#000' : ink(chan, 0.85)
  c.fillText(text, x + w / 2, y + h / 2 + 0.5, w - 4)
  c.textAlign = 'left'
}

function frame(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, chan: 'g' | 'r', v: number) {
  c.fillStyle = ink(chan, v)
  c.fillRect(x - 2, y - 2, w + 4, 1); c.fillRect(x - 2, y + h + 1, w + 4, 1); c.fillRect(x - 2, y - 2, 1, h + 4); c.fillRect(x + w + 1, y - 2, 1, h + 4)
  const k = 7
  for (const [cx2, cy2, sx, sy] of [[x - 4, y - 4, 1, 1], [x + w + 3, y - 4, -1, 1], [x - 4, y + h + 3, 1, -1], [x + w + 3, y + h + 3, -1, -1]] as const) {
    c.fillRect(sx > 0 ? cx2 : cx2 - k + 1, cy2 - (sy > 0 ? 0 : 1), k, 2); c.fillRect(cx2 - (sx > 0 ? 0 : 1), sy > 0 ? cy2 : cy2 - k + 1, 2, k)
  }
}

/** 顔を 1 行ずつ置く。受信が悪いと行が横にずれ、縦に流れ、砂嵐がかぶる */
function face(c: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, s: number, clarity: number, t: number, mirror: boolean, rm: boolean) {
  const bad = 1 - clarity
  if (bad < 0.015 || rm) {
    c.save(); c.globalAlpha = rm ? 0.2 + 0.8 * clarity : 1
    if (mirror) { c.translate(x + FW * s, y); c.scale(-1, 1); c.drawImage(img, 0, 0, FW * s, FH * s) } else c.drawImage(img, x, y, FW * s, FH * s)
    c.restore()
    return
  }
  const k = Math.floor(t * 30)
  const roll = Math.round(bad * bad * (26 * Math.sin(t * 2.3) + 40 * Math.sin(t * 0.9 + 1)))
  c.save(); c.beginPath(); c.rect(x, y, FW * s, FH * s); c.clip()
  c.globalAlpha = 0.25 + 0.75 * clarity
  const tear = Math.floor(hash(k, 9) * FH)
  for (let r = 0; r < FH; r++) {
    const src = ((r + roll) % FH + FH) % FH
    let dx = (hash(r, k) - 0.5) * bad * bad * 44
    if (Math.abs(r - tear) < 4 * bad + 1) dx += (hash(k, 4) - 0.5) * 30 * bad
    if (hash(r * 1.3, k * 0.7) < bad * 0.35) continue
    c.drawImage(img, 0, src, FW, 1, x + Math.round(dx) * (s / 2), y + r * s, FW * s, s)
  }
  c.restore()
}

export function drawScreen(c: CanvasRenderingContext2D, W: number, H: number, v: View) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H)
  c.imageSmoothingEnabled = false
  const P = v.portrait
  const s = 2, fw = FW * s, fh = FH * s
  const pad = P ? 5 : 9
  const px = P ? 14 : 16, lineH = px + (P ? 4 : 6)
  const plateH = P ? 14 : 15, rulerH = P ? 40 : 46
  const digitsRow = P ? 30 : 0
  const need = fh + plateH + 3 * lineH + rulerH + digitsRow + 26
  const slack = Math.max(0, H - need)
  const faceY = pad + Math.min(P ? 6 : 14, Math.round(slack * 0.3))
  const lx = pad, rx = W - pad - fw
  const plateY = faceY + fh + 4
  const rulerY = H - rulerH
  const textY = plateY + plateH + (P ? 7 : 9) + Math.min(8, Math.round(slack * 0.2))
  const textBottom = rulerY - digitsRow - 4
  const maxLines = Math.max(2, Math.floor((textBottom - textY) / lineH))
  const t = v.t
  const st = v.near >= 0 ? STATIONS[v.near] : null

  // ---- 相手の顔 (緑) ----
  const hot = v.lockFlash
  frame(c, lx, faceY, fw, fh, 'g', 0.35 + 0.5 * v.clarity + hot * 0.4)
  if (st && v.clarity > 0.02) {
    face(c, faceCanvas(`s${v.near}`, st.face, v.opMouth, v.opBlink, 'g'), lx, faceY, s, v.clarity, t, false, v.rm)
    staticOn(c, lx, faceY, fw, fh, (1 - v.clarity) * 0.95, t)
  } else staticOn(c, lx, faceY, fw, fh, v.rm ? 0.25 : 0.5, v.rm ? 0 : t)
  const knownNear = v.near >= 0 && v.known[v.near]
  const opName = v.inCall ? v.callName : st && v.clarity > 0.25 ? (knownNear ? `${st.unit} ${st.call}` : st.topic) : '無信号'
  plate(c, lx - 2, plateY, fw + 4, plateH, opName, 'g', v.inCall, P ? 11 : 12)

  // ---- 自分の顔 (琥珀) ----
  frame(c, rx, faceY, fw, fh, 'r', 0.5 + (v.youMouth ? 0.4 : 0))
  face(c, faceCanvas('you', YOU_FACE, v.youMouth, v.youBlink, 'r'), rx, faceY, s, 1, t, true, v.rm)
  plate(c, rx - 2, plateY, fw + 4, plateH, 'あなた', 'r', v.youMouth > 0 || (v.line?.who === 'you'), P ? 11 : 12)

  // ---- 真ん中: 状態・周波数・感度 ----
  const mx0 = lx + fw + 6, mx1 = rx - 6, mcx = (mx0 + mx1) / 2, mw = mx1 - mx0
  const bars = 12, lit = Math.round(v.raw * bars)
  if (!P) {
    plate(c, mx0 + 4, faceY + 2, mw - 8, 17, v.status, v.statusHot ? 'g' : 'r', v.statusHot, 12)
    const dh = Math.min(40, Math.floor((mw - 12) / 2.9))
    bigFreq(c, v.f, mcx, faceY + 34, dh, 1)
    c.font = `700 10px ${FONT}`; c.textBaseline = 'top'; c.textAlign = 'center'
    c.fillStyle = A(0.7); c.fillText('MHz', mcx, faceY + 38 + dh)
    c.fillStyle = G(0.7); c.fillText('感度', mcx, faceY + fh - 44)
    c.textAlign = 'left'
    const bw = Math.floor((mw - 10) / bars)
    for (let i = 0; i < bars; i++) {
      const bh = 6 + i * 1.6
      c.fillStyle = G(i < lit ? 0.95 : 0.13)
      c.fillRect(Math.round(mcx - (bars * bw) / 2 + i * bw), Math.round(faceY + fh - 4 - bh), bw - 2, Math.round(bh))
    }
  } else {
    const bh = Math.floor((fh - 8) / bars)
    for (let i = 0; i < bars; i++) {
      const w2 = Math.min(mw - 2, 8 + i * 1.4)
      c.fillStyle = G(i < lit ? 0.95 : 0.13)
      c.fillRect(Math.round(mcx - w2 / 2), faceY + fh - 4 - (i + 1) * bh, Math.round(w2), bh - 2)
    }
  }

  // ---- 文章 ----
  const tx = pad + 2, tw = W - pad * 2 - 4
  if (v.line) {
    const L = v.line
    const chan = L.who === 'op' ? 'g' : 'r'
    const garble = L.who === 'op' ? Math.pow(1 - v.clarity, 1.2) * 1.1 : 0
    const text = L.who === 'sys' ? `＊ ${L.text}` : L.text
    const e = typeText(c, text, L.who === 'sys' ? L.shown + 2 : L.shown, tx, textY, tw, lineH, px, chan, garble, t, maxLines)
    if (L.done && !v.asking && (Math.floor(t * 2.5) & 1)) { c.fillStyle = ink(chan, 0.9); c.beginPath(); c.moveTo(e.ex + 4, e.ey + 4); c.lineTo(e.ex + 4 + px * 0.7, e.ey + 4); c.lineTo(e.ex + 4 + px * 0.35, e.ey + px - 2); c.fill() }
    if (v.asking) {
      c.font = `700 ${px - 2}px ${FONT}`; c.textBaseline = 'top'; c.textAlign = 'right'
      c.fillStyle = A(v.rm ? 1 : 0.55 + 0.45 * Math.sin(t * 5)); c.fillText('▼ 下のキーで質問を送れ', W - pad - 2, textBottom - px)
      c.textAlign = 'left'
    }
  } else if (st && v.clarity > 0.03) {
    // 傍受: 近くの局の言葉が雑音に混じって流れる
    const words = `…${st.words.join('…')}`
    const n = Math.floor(tw / px) - 1
    const off = v.rm ? 0 : Math.floor(t * 5)
    let str = ''
    for (let i = 0; i < n; i++) str += words[(off + i) % words.length]
    plate(c, tx, textY, px * 3 + 2, px + 3, '傍受', 'g', true, px - 3)
    typeText(c, str, str.length, tx, textY + lineH + 1, tw, lineH, px, 'g', clamp(1.08 - v.clarity * 1.25, 0, 1), t, 1)
    c.font = `700 ${px - 3}px ${FONT}`; c.textBaseline = 'top'; c.fillStyle = A(0.8)
    const d = st.freq - v.f
    c.fillText(`「${st.topic}」 ${Math.abs(d) < 0.013 ? '合った。そのまま待て' : d > 0 ? 'もう少し上 ▶' : '◀ もう少し下'}`, tx + px * 3 + 10, textY + 2)
  } else {
    // どの局からも遠い: いちばん近い用件と、どちらへ回せばよいかを出す
    let ni = -1, nd = 99
    STATIONS.forEach((S, i) => { if (v.audible[i] && Math.abs(S.freq - v.f) < Math.abs(nd)) { nd = S.freq - v.f; ni = i } })
    c.font = `700 ${px}px ${FONT}`; c.textBaseline = 'top'
    c.fillStyle = A(0.75); c.fillText('どの窓口にも合っていない', tx, textY)
    if (ni >= 0) { c.fillStyle = A(v.rm ? 1 : 0.8 + 0.2 * Math.sin(t * 4)); c.fillText(nd > 0 ? `「${STATIONS[ni].topic}」は 上へ ${Math.abs(nd).toFixed(2)} ▶` : `◀ 「${STATIONS[ni].topic}」は 下へ ${Math.abs(nd).toFixed(2)}`, tx, textY + lineH) }
  }

  // ---- 縦持ち: 周波数は目盛りのすぐ上 ----
  if (P) {
    const y = rulerY - digitsRow + 2
    plate(c, pad, y + 3, 54, 18, v.status, v.statusHot ? 'g' : 'r', v.statusHot, 11)
    bigFreq(c, v.f, W / 2 + 8, y, 23, 1)
    c.font = `700 10px ${FONT}`; c.textBaseline = 'top'; c.fillStyle = A(0.7); c.textAlign = 'right'; c.fillText('MHz', W - pad, y + 12); c.textAlign = 'left'
  }

  // ---- 波形と目盛り ----
  const ppm = W / (P ? 0.8 : 1.0)
  const specH = rulerH - 20, specY = rulerY, tickY = rulerY + specH
  const X = (f: number) => W / 2 + (f - v.f) * ppm
  c.fillStyle = A(0.3); c.fillRect(0, tickY, W, 1)
  const k = Math.floor(t * 12)
  for (let x = 0; x < W; x += 2) {
    const f = v.f + (x - W / 2) / ppm
    if (f < BAND_MIN || f > BAND_MAX) { if (((x + Math.floor(specY)) >> 1) & 1) { c.fillStyle = A(0.3); c.fillRect(x, specY + 6, 2, specH - 6) } continue }
    let h = 1 + hash(Math.round(f * 500), v.rm ? 1 : k) * 2.6
    for (let i = 0; i < STATIONS.length; i++) {
      const d = (f - STATIONS[i].freq) / 0.03
      if (d > -3 && d < 3 && v.audible[i]) h += Math.exp(-d * d) * (specH - 9) * (0.86 + 0.14 * Math.sin(t * 7 + i * 2 + x))
    }
    h = Math.min(specH - 2, h)
    c.fillStyle = G(0.35 + 0.6 * (h / specH)); c.fillRect(x, Math.round(tickY - h), 1, Math.round(h))
    c.fillStyle = G(0.95); c.fillRect(x, Math.round(tickY - h), 1, 1)
  }
  c.font = `700 9px ${FONT}`; c.textBaseline = 'top'; c.textAlign = 'center'
  const f0 = Math.ceil((v.f - W / 2 / ppm) * 100), f1 = Math.floor((v.f + W / 2 / ppm) * 100)
  for (let n = f0; n <= f1; n++) {
    const f = n / 100
    if (f < BAND_MIN - 0.001 || f > BAND_MAX + 0.001) continue
    const x = Math.round(X(f))
    const major = n % 10 === 0, mid = n % 5 === 0
    c.fillStyle = A(major ? 0.9 : 0.45); c.fillRect(x, tickY + 1, 1, major ? 8 : mid ? 5 : 3)
    if (major && (n % 20 === 0 || !P)) { c.fillStyle = A(0.8); c.fillText(f.toFixed(1), x, tickY + 10) }
  }
  // 局の札: 記憶した局は名前、教わっただけの局は点滅する印
  c.font = `700 10px ${FONT}`
  for (let i = 0; i < STATIONS.length; i++) {
    const S = STATIONS[i], x = X(S.freq)
    if (v.known[i]) {
      if (x < -50 || x > W + 50) continue
      const w = c.measureText(S.topic).width + 8
      c.fillStyle = G(0.9); c.fillRect(Math.round(x - w / 2), specY, w, 12)
      c.fillStyle = '#000'; c.textBaseline = 'middle'; c.fillText(S.topic, Math.round(x), specY + 6.5)
    } else if (!v.marked[i]) {
      // まだつながっていない局: 用件の名前と「この辺り」の幅だけが目盛りに刷ってある
      if (!v.audible[i] || x < -80 || x > W + 80) continue
      const half = 0.16 * ppm
      c.fillStyle = A(0.55); c.fillRect(Math.round(x - half), specY + 11, Math.round(half * 2), 1); c.fillRect(Math.round(x - half), specY + 8, 1, 4); c.fillRect(Math.round(x + half), specY + 8, 1, 4)
      c.textBaseline = 'middle'; c.fillStyle = A(0.8); c.fillText(`${S.topic}？`, Math.round(x), specY + 4.5)
    } else {
      const blink = v.rm || Math.floor(t * 3) & 1
      c.textBaseline = 'middle'
      if (x < 18 || x > W - 18) {
        const left = x < 18, ax = left ? 3 : W - 3
        c.fillStyle = A(blink ? 1 : 0.5); c.textAlign = left ? 'left' : 'right'
        c.fillText(left ? `◀ ${fmt(S.freq)}` : `${fmt(S.freq)} ▶`, ax, specY + 7); c.textAlign = 'center'
      } else {
        c.fillStyle = A(blink ? 1 : 0.4); c.fillRect(Math.round(x - 20), specY, 40, 12)
        c.fillStyle = '#000'; c.fillText(fmt(S.freq), Math.round(x), specY + 6.5)
      }
    }
  }
  c.textAlign = 'left'
  // 針
  c.fillStyle = A(1); c.fillRect(Math.round(W / 2), specY + 2, 1, rulerH - 2)
  c.beginPath(); c.moveTo(W / 2 - 4, specY + 1); c.lineTo(W / 2 + 5, specY + 1); c.lineTo(W / 2 + 0.5, specY + 7); c.fill()

  // ---- 記憶の帯 ----
  if (v.memo) {
    const m = v.memo, S = STATIONS[m.st]
    const a = clamp(m.t / 0.22, 0, 1), out = clamp((m.t - 1.7) / 0.2, 0, 1)
    const e = 1 - Math.pow(1 - a, 3)
    const bh = 24, by = faceY + fh - bh - 10
    const bw = Math.round(W * e), bx = Math.round(W * out)
    c.fillStyle = A(1); c.fillRect(bx, by, bw - bx, bh)
    if (a >= 1 && bx < W) {
      c.save(); c.beginPath(); c.rect(bx, by, W - bx, bh); c.clip()
      c.fillStyle = '#000'; c.font = `700 ${px}px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'center'
      c.fillText(`登録 ${fmt(S.freq)} ${S.topic}`, W / 2, by + bh / 2 + 0.5)
      c.restore(); c.textAlign = 'left'
    }
  }
}
