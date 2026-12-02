// 顔はすべてコードで描く。2 倍の大きさで線と面を描き、60×72 に縮めて 4 階調の網点に落とす。
// 実在の人物にも既存のキャラクターにも寄せない、部品の組み合わせだけの顔。

export const FW = 60, FH = 72

export interface FaceSpec {
  hair: 'crop' | 'part' | 'bob' | 'bun' | 'curly' | 'bald'
  /** 髪の明るさ (0 = 黒、1 = 白) */
  hairTone: number
  hat?: 'beret' | 'helmet' | 'beanie'
  glasses?: 'round' | 'rect'
  beard?: 'mustache' | 'stubble' | 'full'
  /** 顔の幅 */
  w: number
  /** あごの張り */
  jaw: number
  /** 眉の傾き (-1 = けわしい、1 = やわらかい) */
  brow: number
  age?: boolean
  headset?: boolean
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const cache = new Map<string, HTMLCanvasElement>()

/** mouth: 0 閉じる / 1 少し開く / 2 開く。chan: 緑 (受信) か琥珀 (自分) のどちらの蛍光体に描くか */
export function faceCanvas(id: string, spec: FaceSpec, mouth: 0 | 1 | 2, blink: boolean, chan: 'g' | 'r'): HTMLCanvasElement {
  const key = `${id}|${mouth}|${blink ? 1 : 0}|${chan}`
  const hit = cache.get(key)
  if (hit) return hit
  const big = document.createElement('canvas')
  big.width = FW * 2; big.height = FH * 2
  paint(big.getContext('2d')!, spec, mouth, blink)
  const out = document.createElement('canvas')
  out.width = FW; out.height = FH
  const o = out.getContext('2d', { willReadFrequently: true })!
  o.imageSmoothingEnabled = true
  o.imageSmoothingQuality = 'high'
  o.drawImage(big, 0, 0, FW, FH)
  const im = o.getImageData(0, 0, FW, FH), d = im.data
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const i = (y * FW + x) * 4
    const v = d[i] / 255
    const q = Math.min(3, Math.floor(v * 3 + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16)) / 3
    const n = Math.round(q * 255)
    d[i] = chan === 'r' ? n : 0; d[i + 1] = chan === 'g' ? n : 0; d[i + 2] = 0; d[i + 3] = 255
  }
  o.putImageData(im, 0, 0)
  cache.set(key, out)
  return out
}

export function clearFaceCache() { cache.clear() }

function paint(x: CanvasRenderingContext2D, s: FaceSpec, mouth: 0 | 1 | 2, blink: boolean) {
  const g = (v: number) => { const n = Math.round(Math.min(1, Math.max(0, v)) * 255); return `rgb(${n},${n},${n})` }
  const ell = (cx: number, cy: number, rx: number, ry: number, rot = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); x.fill() }
  const cx = 62, fx = cx + 4
  const hwL = 31 * s.w, hwR = 27 * s.w
  const light = s.hairTone > 0.5
  const hair = light ? 1 : 0.03
  x.lineCap = 'round'; x.lineJoin = 'round'

  // 背景: 壁の横桟
  x.fillStyle = g(0.2); x.fillRect(0, 0, 120, 144)
  x.fillStyle = g(0.34)
  for (let y = 10; y < 144; y += 16) x.fillRect(0, y, 120, 4)
  x.fillStyle = g(0.08); x.fillRect(0, 0, 120, 5); x.fillRect(0, 0, 5, 144); x.fillRect(115, 0, 5, 144)

  // 肩と襟
  x.fillStyle = g(0.5)
  x.beginPath(); x.moveTo(0, 144); x.lineTo(0, 130); x.quadraticCurveTo(18, 114, 44, 111); x.lineTo(84, 111); x.quadraticCurveTo(108, 114, 120, 132); x.lineTo(120, 144); x.fill()
  x.fillStyle = g(0.06)
  x.beginPath(); x.moveTo(0, 144); x.lineTo(0, 130); x.quadraticCurveTo(14, 118, 30, 114); x.lineTo(36, 144); x.fill()
  x.fillStyle = g(1); x.fillRect(86, 124, 16, 4); x.fillRect(86, 131, 16, 3)
  // 首
  x.fillStyle = g(0.5); x.fillRect(cx - 13, 96, 30, 22)
  x.fillStyle = g(0.2); x.fillRect(cx - 13, 96, 12, 22)
  x.fillStyle = g(0.12); ell(cx + 3, 108, 17, 6)
  x.strokeStyle = g(0.95); x.lineWidth = 3
  x.beginPath(); x.moveTo(cx - 15, 113); x.lineTo(cx + 2, 128); x.lineTo(cx + 19, 113); x.stroke()

  const head = () => {
    x.beginPath(); x.moveTo(cx, 24)
    x.bezierCurveTo(cx + hwR * 1.15, 24, cx + hwR * 1.12, 60, cx + hwR, 76)
    x.bezierCurveTo(cx + hwR * 0.92, 96, cx + 15 * s.jaw, 110, cx + 2, 111)
    x.bezierCurveTo(cx - 17 * s.jaw, 110, cx - hwL * 0.92, 98, cx - hwL, 76)
    x.bezierCurveTo(cx - hwL * 1.12, 60, cx - hwL * 1.15, 24, cx, 24)
  }
  // 耳 (奥に回った側だけ見える)
  x.fillStyle = g(0.33); ell(cx - hwL - 1, 70, 5, 9)
  // 顔: 明るい面と、後ろへ回る影
  x.fillStyle = g(0.03); x.save(); x.translate(0, 1); head(); x.lineWidth = 3; x.strokeStyle = g(0.03); x.stroke(); x.restore()
  x.fillStyle = g(0.72); head(); x.fill()
  x.save(); head(); x.clip()
  x.fillStyle = g(0.33)
  x.beginPath(); x.moveTo(0, 0); x.lineTo(cx - 8, 0); x.bezierCurveTo(cx - 24, 40, cx - 26, 84, cx - 6, 122); x.lineTo(0, 122); x.fill()
  x.fillStyle = g(0.5); ell(fx - 12, 62, 10, 6); ell(fx + 12, 62, 8.5, 6)
  x.fillStyle = g(0.5); ell(fx + 2, 105, 12, 3.5)
  x.fillStyle = g(1); ell(fx + 15, 74, 5, 7, 0.3)
  if (s.beard === 'full') {
    x.fillStyle = g(hair)
    x.beginPath(); x.moveTo(cx - hwL - 2, 74); x.quadraticCurveTo(fx - 12, 84, fx, 82); x.quadraticCurveTo(fx + 12, 84, cx + hwR + 2, 72); x.lineTo(cx + hwR + 2, 120); x.lineTo(cx - hwL - 2, 120); x.fill()
    x.fillStyle = g(light ? 0.5 : 0.2)
    x.beginPath(); x.moveTo(cx - hwL - 2, 80); x.quadraticCurveTo(cx - 14, 96, cx - 8, 120); x.lineTo(cx - hwL - 2, 120); x.fill()
    x.strokeStyle = g(0.03); x.lineWidth = 2; x.beginPath(); x.moveTo(cx - hwL - 2, 74); x.quadraticCurveTo(fx - 12, 84, fx, 82); x.quadraticCurveTo(fx + 12, 84, cx + hwR + 2, 72); x.stroke()
  } else if (s.beard === 'stubble') {
    x.fillStyle = g(0.2)
    for (let yy = 84; yy < 112; yy += 3) for (let xx = cx - 34 + ((yy / 3) & 1) * 2; xx < cx + 34; xx += 4) x.fillRect(xx, yy, 2, 2)
  }
  x.restore()

  // 目
  const eyeY = 62
  for (const [ex, rx] of [[fx - 12, 5.6], [fx + 12, 5]] as const) {
    if (blink) { x.strokeStyle = g(0.1); x.lineWidth = 2.2; x.beginPath(); x.moveTo(ex - rx, eyeY + 1); x.lineTo(ex + rx, eyeY + 1); x.stroke() }
    else {
      x.fillStyle = g(1); ell(ex, eyeY, rx, 3.1)
      x.fillStyle = g(0.02); ell(ex + 1.4, eyeY, 2.7, 2.9)
      x.strokeStyle = g(0.1); x.lineWidth = 1.8; x.beginPath(); x.moveTo(ex - rx - 0.5, eyeY - 2.4); x.quadraticCurveTo(ex, eyeY - 4.6, ex + rx + 0.5, eyeY - 2.2); x.stroke()
    }
  }
  if (s.age) { x.strokeStyle = g(0.48); x.lineWidth = 1.5; for (const ex of [fx - 12, fx + 12]) { x.beginPath(); x.moveTo(ex - 5, eyeY + 7); x.quadraticCurveTo(ex, eyeY + 9.5, ex + 5, eyeY + 7); x.stroke() } }
  // 眉
  x.strokeStyle = g(0.03); x.lineWidth = light ? 2.6 : 3.8
  x.beginPath(); x.moveTo(fx - 20, 53.5 + s.brow * 1.5); x.lineTo(fx - 6, 55 - s.brow * 3); x.stroke()
  x.beginPath(); x.moveTo(fx + 6, 55 - s.brow * 3); x.lineTo(fx + 19, 53.5 + s.brow * 1.5); x.stroke()
  // 鼻
  x.strokeStyle = g(0.4); x.lineWidth = 2.2
  x.beginPath(); x.moveTo(fx + 2, 63); x.lineTo(fx + 6, 80); x.lineTo(fx - 1, 82.5); x.stroke()
  x.fillStyle = g(0.5); ell(fx - 3, 80, 3, 2)
  if (s.age) { x.strokeStyle = g(0.5); x.lineWidth = 1.6; x.beginPath(); x.moveTo(fx - 9, 80); x.quadraticCurveTo(fx - 13, 86, fx - 12, 93); x.stroke(); x.beginPath(); x.moveTo(fx + 11, 80); x.quadraticCurveTo(fx + 14, 86, fx + 13, 93); x.stroke() }
  // 口
  if (mouth === 0) { x.strokeStyle = g(0.16); x.lineWidth = 2.4; x.beginPath(); x.moveTo(fx - 8, 92.5); x.quadraticCurveTo(fx + 1, 94, fx + 9, 91.5); x.stroke() }
  else if (mouth === 1) { x.fillStyle = g(0.06); ell(fx + 0.5, 93, 6.5, 3) }
  else { x.fillStyle = g(0.04); ell(fx + 0.5, 94, 7, 5.4); x.fillStyle = g(0.95); x.fillRect(fx - 4, 90, 9, 2.4) }
  if (s.beard === 'mustache') {
    x.fillStyle = g(hair)
    x.beginPath(); x.moveTo(fx - 14, 91); x.quadraticCurveTo(fx - 4, 81, fx + 1, 84); x.quadraticCurveTo(fx + 7, 81, fx + 15, 90); x.quadraticCurveTo(fx + 1, 88, fx - 14, 91); x.fill()
    if (light) { x.strokeStyle = g(0.03); x.lineWidth = 1.6; x.stroke() }
  }

  // 髪
  const cap = (top: number, low: number) => {
    x.beginPath(); x.moveTo(cx - hwL * 1.04, 66)
    x.bezierCurveTo(cx - hwL * 1.28, top, cx + hwR * 1.3, top - 2, cx + hwR * 1.04, 58)
    x.lineTo(cx + hwR * 0.86, low + 2); x.quadraticCurveTo(fx, low - 10, cx - hwL * 0.72, low + 2); x.closePath(); x.fill()
  }
  x.fillStyle = g(hair)
  if (s.hair === 'crop') cap(13, 44)
  else if (s.hair === 'part') {
    x.beginPath(); x.moveTo(cx - hwL * 1.06, 68)
    x.bezierCurveTo(cx - hwL * 1.4, 6, cx + hwR * 1.42, 4, cx + hwR * 1.08, 60)
    x.lineTo(cx + hwR * 0.9, 48); x.quadraticCurveTo(fx + 14, 34, fx + 4, 32); x.quadraticCurveTo(fx - 12, 40, cx - hwL * 0.74, 52); x.closePath(); x.fill()
  } else if (s.hair === 'bob') {
    x.beginPath(); x.moveTo(cx - hwL * 1.32, 104)
    x.bezierCurveTo(cx - hwL * 1.62, 4, cx + hwR * 1.66, 2, cx + hwR * 1.3, 100)
    x.lineTo(cx + hwR * 0.98, 96); x.lineTo(cx + hwR * 0.96, 50); x.lineTo(cx - hwL * 0.74, 50); x.lineTo(cx - hwL * 0.84, 100); x.closePath(); x.fill()
  } else if (s.hair === 'bun') { cap(15, 44); ell(cx - 5, 11, 12, 10) }
  else if (s.hair === 'curly') {
    cap(15, 46)
    for (let i = 0; i <= 9; i++) { const a = Math.PI * (1.02 + i * 0.107); ell(cx + Math.cos(a) * hwL * 1.08, 44 + Math.sin(a) * 27, 9.5, 9.5) }
  } else {
    x.fillRect(cx - hwL * 1.02, 56, 6, 16)
    x.fillStyle = g(1); ell(cx + 6, 34, 9, 4, -0.3)
  }
  if (s.hair !== 'bald') { // 髪の照り
    x.strokeStyle = g(light ? 0.5 : 0.6); x.lineWidth = 2.6
    x.beginPath(); x.moveTo(cx + 2, 22); x.quadraticCurveTo(cx + hwR * 0.8, 24, cx + hwR * 0.96, 44); x.stroke()
  }

  // 帽子
  if (s.hat === 'beret') {
    x.fillStyle = g(0.24)
    x.beginPath(); x.moveTo(cx - hwL * 1.12, 46); x.bezierCurveTo(cx - hwL * 1.4, 2, cx + hwR * 1.9, 0, cx + hwR * 1.3, 40); x.quadraticCurveTo(fx, 30, cx - hwL * 1.12, 46); x.fill()
    x.strokeStyle = g(0.08); x.lineWidth = 3.4; x.beginPath(); x.moveTo(cx - hwL * 1.1, 46); x.quadraticCurveTo(fx, 31, cx + hwR * 1.28, 40); x.stroke()
    x.fillStyle = g(1); ell(fx + 12, 27, 3.6, 3.6)
  } else if (s.hat === 'helmet') {
    x.fillStyle = g(0.92)
    x.beginPath(); x.moveTo(cx - hwL * 1.22, 47); x.bezierCurveTo(cx - hwL * 1.3, -2, cx + hwR * 1.36, -2, cx + hwR * 1.26, 47); x.fill()
    x.fillStyle = g(0.6); x.fillRect(cx - hwL * 1.3, 44, hwL * 1.3 + hwR * 1.7, 6)
    x.fillStyle = g(0.5)
    x.beginPath(); x.moveTo(cx - hwL * 1.22, 46); x.bezierCurveTo(cx - hwL * 1.3, 14, cx - 14, 4, cx - 8, 3); x.bezierCurveTo(cx - 18, 16, cx - hwL * 0.8, 30, cx - hwL * 0.8, 46); x.fill()
    x.strokeStyle = g(0.45); x.lineWidth = 2.4; x.beginPath(); x.moveTo(fx + 4, 4); x.lineTo(fx + 6, 44); x.stroke()
    x.save(); head(); x.clip(); x.fillStyle = g(0.4); x.fillRect(0, 50, 120, 5); x.restore()
  } else if (s.hat === 'beanie') {
    x.fillStyle = g(0.34)
    x.beginPath(); x.moveTo(cx - hwL * 1.1, 50); x.bezierCurveTo(cx - hwL * 1.2, 4, cx + hwR * 1.26, 4, cx + hwR * 1.1, 50); x.fill()
    x.fillStyle = g(0.62); x.fillRect(cx - hwL * 1.12, 40, hwL * 1.12 + hwR * 1.12, 11)
    x.fillStyle = g(0.3)
    for (let xx = cx - hwL * 1.1 + 3; xx < cx + hwR * 1.1; xx += 6) x.fillRect(xx, 40, 2, 11)
  }

  // 眼鏡
  if (s.glasses) {
    x.strokeStyle = g(0.02); x.lineWidth = 3
    for (const ex of [fx - 12, fx + 12]) {
      x.beginPath()
      if (s.glasses === 'round') x.ellipse(ex, eyeY + 0.5, 9, 8.6, 0, 0, Math.PI * 2)
      else x.rect(ex - 9.5, eyeY - 6.5, 19, 13)
      x.fillStyle = 'rgba(255,255,255,.22)'; x.fill(); x.stroke()
      x.save(); x.strokeStyle = g(1); x.lineWidth = 1.6; x.beginPath(); x.moveTo(ex - 5, eyeY - 1); x.lineTo(ex - 1, eyeY - 5); x.stroke(); x.restore()
    }
    x.beginPath(); x.moveTo(fx - 3.5, eyeY); x.lineTo(fx + 3.5, eyeY); x.stroke()
    x.beginPath(); x.moveTo(fx - 21, eyeY - 1); x.lineTo(cx - hwL + 1, eyeY + 3); x.stroke()
  }

  // ヘッドセット
  if (s.headset) {
    x.strokeStyle = g(0.03); x.lineWidth = 6
    x.beginPath(); x.moveTo(cx - hwL - 3, 62); x.bezierCurveTo(cx - hwL - 8, -2, cx + hwR + 10, -4, cx + hwR + 3, 56); x.stroke()
    x.strokeStyle = g(1); x.lineWidth = 2.6; x.stroke()
    x.fillStyle = g(0.03); x.fillRect(cx - hwL - 10, 56, 16, 26)
    x.fillStyle = g(1); x.fillRect(cx - hwL - 7, 59, 4, 20)
    x.strokeStyle = g(0.9); x.lineWidth = 2.4
    x.beginPath(); x.moveTo(cx - hwL - 2, 81); x.quadraticCurveTo(cx - hwL + 2, 102, fx - 13, 99); x.stroke()
    x.fillStyle = g(1); x.fillRect(fx - 16, 96, 8, 6)
  }
}
