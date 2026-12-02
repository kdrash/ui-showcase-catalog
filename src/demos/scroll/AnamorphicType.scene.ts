import * as THREE from 'three'

/**
 * Anamorphic Type の three.js 部分。
 * 単語ごとに「文字を描いた canvas」を三角形の破片に分割し、各破片を整列カメラから見た視線に沿って
 * 奥行き k 倍の位置へ相似拡大(homothety)して置く。整列カメラからは同じ形に投影されるので単語が読め、
 * それ以外の角度からは散らばった破片に見える。スクロール量 → カメラ軌道上の位置 s(0〜4)に対応させる。
 */

export interface AnamorphicWord {
  text: string
  font: string
  hud: string
  phoneLines?: string[]
  accentLast?: boolean
}

export interface AnamorphicElements {
  root: HTMLElement
  /** canvas を差し込む要素(StrictMode の再マウントでも失われていない context を使うため毎回新しく作る) */
  canvasHost: HTMLElement
  scroller: HTMLElement
  contents: HTMLElement[]
  finder: HTMLElement
  veil: HTMLElement
  hudNo: HTMLElement
  hudName: HTMLElement
  hudBar: HTMLElement
  words: AnamorphicWord[]
  /** 狭いレイアウト(CSS の @container と同じしきい値) */
  isPhone: (width: number) => boolean
  onError: (err: unknown) => void
}

// カメラの停留点(方位角・仰角, rad)
const ST = [
  { az: 0.0, el: 0.1 },
  { az: 1.35, el: -0.3 },
  { az: 2.7, el: 0.38 },
  { az: 4.05, el: -0.14 },
  { az: 5.3, el: 0.26 },
]
const R = 15 // 軌道半径
const D = 12 // 整列したときの単語面までの距離
const SERIF = '"Bodoni Moda"'

interface WordCanvas {
  c: HTMLCanvasElement
  W: number
  H: number
  capH: number
}
interface Shard {
  v: [number, number][]
  k: number
  r: [number, number, number, number]
}
interface ShaderUniforms {
  [uniform: string]: THREE.IUniform
  uTex: THREE.IUniform<THREE.Texture>
  uColor: THREE.IUniform<THREE.Color>
  uAccent: THREE.IUniform<THREE.Color>
  uLineCol: THREE.IUniform<THREE.Color>
  uAlpha: THREE.IUniform<number>
  uChaos: THREE.IUniform<number>
  uTime: THREE.IUniform<number>
  uAmp: THREE.IUniform<number>
  uLine: THREE.IUniform<number>
  uFogNear: THREE.IUniform<number>
  uFogFar: THREE.IUniform<number>
}
interface Item {
  w: AnamorphicWord
  wc: WordCanvas
  wcPhone: boolean
  tex: THREE.CanvasTexture
  mat: THREE.ShaderMaterial
  u: ShaderUniforms
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  shards: Shard[] | null
  rect: { x: number; y: number; w: number; h: number }
}

const vert = /* glsl */ `
  attribute vec3 aCenter; attribute vec4 aRand; attribute vec3 aBary;
  uniform float uChaos, uTime, uAmp;
  varying vec2 vUv; varying vec3 vBary; varying float vDepth;
  mat3 rot(vec3 a, float g){ float s=sin(g), c=cos(g), o=1.-c;
    return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s,
                o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s,
                o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c); }
  void main(){
    vec3 ax = normalize(aRand.xyz - .5 + vec3(1e-3));
    float ph = aRand.w * 6.2831;
    float ch = uChaos * uChaos * (3. - 2. * uChaos);
    float g = ch * uAmp * (1.4 * (aRand.w - .5) + .45 * sin(uTime * .35 + ph * 3.));
    vec3 p = rot(ax, g) * (position - aCenter) + aCenter;
    p += ax * ch * uAmp * .35 * sin(uTime * .22 + ph);
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    vDepth = -mv.z; vUv = uv; vBary = aBary;
    gl_Position = projectionMatrix * mv;
  }`
const frag = /* glsl */ `
  uniform sampler2D uTex; uniform vec3 uColor, uAccent, uLineCol; uniform float uAlpha, uChaos, uLine, uFogNear, uFogFar;
  varying vec2 vUv; varying vec3 vBary; varying float vDepth;
  void main(){
    vec4 t = texture2D(uTex, vUv);
    float acc = clamp((t.r - t.g) / max(t.r, .001), 0., 1.);
    vec3 col = mix(uColor, uAccent, acc);
    float a = smoothstep(.08, .6, t.a) * uAlpha;
    float e = min(min(vBary.x, vBary.y), vBary.z);
    float ln = (1. - smoothstep(0., fwidth(e) * 1.1, e)) * uLine * uChaos;
    float fog = smoothstep(uFogNear, uFogFar, vDepth) * uChaos;
    float nearFade = mix(1., smoothstep(1.6, 4.5, vDepth), uChaos);
    float alpha = max(a, ln * (1. - a));
    col = mix(uLineCol, col, a / max(alpha, 1e-4));
    alpha *= (1. - fog * .9) * nearFade;
    if (alpha < .003) discard;
    gl_FragColor = vec4(col, alpha);
  }`

/** 16進の sRGB 値をそのままシェーダーへ渡す色(元ページの ColorManagement.enabled = false と同じ結果を、グローバル設定を変えずに得る) */
function raw(hex: number) {
  return new THREE.Color().setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace)
}

function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function wordCanvas(w: AnamorphicWord, phone: boolean): WordCanvas {
  const FS = 260
  const pad = 24
  const c = document.createElement('canvas')
  const x = c.getContext('2d', { willReadFrequently: true })
  if (!x) throw new Error('2D canvas unavailable')
  const font = `${w.font} ${FS}px ${SERIF}`
  x.font = font
  if (phone && w.phoneLines) {
    // 狭い画面では2行・左揃え
    const lines = w.phoneLines
    const ms = lines.map((t) => x.measureText(t))
    const lh = FS * 0.86
    const left = Math.max(...ms.map((m) => m.actualBoundingBoxLeft))
    const asc = ms[0].actualBoundingBoxAscent
    const desc = ms[ms.length - 1].actualBoundingBoxDescent
    const W = Math.ceil(Math.max(...ms.map((m) => m.actualBoundingBoxRight)) + left + pad * 2)
    const H = Math.ceil(asc + lh * (lines.length - 1) + desc + pad * 2)
    c.width = W
    c.height = H
    x.font = font
    x.lineJoin = 'round'
    x.fillStyle = x.strokeStyle = '#fff'
    x.lineWidth = FS * 0.018
    lines.forEach((t, i) => {
      x.fillText(t, pad + left, pad + asc + lh * i)
      x.strokeText(t, pad + left, pad + asc + lh * i)
    })
    return { c, W, H, capH: asc }
  }
  const m = x.measureText(w.text)
  const left = m.actualBoundingBoxLeft
  const asc = m.actualBoundingBoxAscent
  const desc = m.actualBoundingBoxDescent
  const W = Math.ceil(m.actualBoundingBoxRight + left + pad * 2)
  const H = Math.ceil(asc + desc + pad * 2)
  c.width = W
  c.height = H
  x.font = font
  x.textBaseline = 'alphabetic'
  x.lineJoin = 'round'
  // 細い線を少し太らせて、縮小・分割しても Bodoni のヘアラインが消えないように
  const ink = (t: string, px: number, py: number, col: string) => {
    x.fillStyle = col
    x.strokeStyle = col
    x.lineWidth = FS * 0.018
    x.fillText(t, px, py)
    x.strokeText(t, px, py)
  }
  const bx = pad + left
  const by = pad + asc
  if (w.accentLast) {
    const head = w.text.slice(0, -1)
    ink(head, bx, by, '#fff')
    ink(w.text.slice(-1), bx + x.measureText(head).width, by, '#f00') // 赤チャンネル = アクセント色の印
  } else ink(w.text, bx, by, '#fff')
  return { c, W, H, capH: asc }
}

function buildShards(wc: WordCanvas, cellPx: number, seed: number): Shard[] {
  const rand = rng(seed)
  const { W, H } = wc
  const ctx = wc.c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  const img = ctx.getImageData(0, 0, W, H).data
  const cols = Math.ceil(W / cellPx)
  const rows = Math.ceil(H / cellPx)
  const gx = W / cols
  const gy = H / rows
  const P: [number, number][] = []
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const jx = i > 0 && i < cols ? (rand() - 0.5) * 0.7 * gx : 0
      const jy = j > 0 && j < rows ? (rand() - 0.5) * 0.7 * gy : 0
      P.push([i * gx + jx, j * gy + jy])
    }
  const id = (i: number, j: number) => j * (cols + 1) + i
  const tris: [number, number][][] = []
  const alphaAt = (x: number, y: number) => {
    x = Math.min(W - 1, Math.max(0, x | 0))
    y = Math.min(H - 1, Math.max(0, y | 0))
    return img[(y * W + x) * 4 + 3]
  }
  type P2 = [number, number]
  const ed = (p: P2, q: P2, x: number, y: number) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
  const covered = (a: P2, b: P2, c: P2) => {
    // 三角形の中を2px刻みで走査し、インクがあれば残す
    const x0 = Math.floor(Math.min(a[0], b[0], c[0]))
    const x1 = Math.ceil(Math.max(a[0], b[0], c[0]))
    const y0 = Math.floor(Math.min(a[1], b[1], c[1]))
    const y1 = Math.ceil(Math.max(a[1], b[1], c[1]))
    const sg = Math.sign(ed(a, b, c[0], c[1]))
    let hits = 0
    for (let y = y0; y <= y1; y += 2)
      for (let x = x0; x <= x1; x += 2) {
        if (ed(a, b, x, y) * sg < 0 || ed(b, c, x, y) * sg < 0 || ed(c, a, x, y) * sg < 0) continue
        if (alphaAt(x, y) > 60 && ++hits > 2) return true
      }
    return false
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = P[id(i, j)]
      const b = P[id(i + 1, j)]
      const c = P[id(i + 1, j + 1)]
      const d = P[id(i, j + 1)]
      const pair: P2[][] = rand() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]
      for (const t of pair) if (covered(t[0], t[1], t[2])) tris.push(t)
    }
  // 重心まわりに2%拡大して、整列時に継ぎ目が見えないように
  for (const t of tris) {
    const cx = (t[0][0] + t[1][0] + t[2][0]) / 3
    const cy = (t[0][1] + t[1][1] + t[2][1]) / 3
    for (let v = 0; v < 3; v++) t[v] = [cx + (t[v][0] - cx) * 1.02, cy + (t[v][1] - cy) * 1.02]
  }
  // k: 整列カメラからの視線上の奥行き倍率。その視点からだけ正確に揃う
  return tris.map((t) => ({ v: t, k: 0.5 + Math.pow(rand(), 0.9) * 1.15, r: [rand(), rand(), rand(), rand()] }))
}

function makeTexture(wc: WordCanvas, maxAniso: number) {
  const tex = new THREE.CanvasTexture(wc.c)
  tex.anisotropy = Math.min(8, maxAniso)
  tex.colorSpace = THREE.NoColorSpace
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  return tex
}

/** Bodoni Moda の @font-face が登録されるのを待ってから読み込む(最大 2.5 秒) */
async function waitForFonts(isAlive: () => boolean) {
  const deadline = performance.now() + 2500
  const fonts = document.fonts
  if (!fonts) return
  while (isAlive() && performance.now() < deadline) {
    let has = false
    fonts.forEach((f) => {
      if (f.family.replace(/["']/g, '') === 'Bodoni Moda') has = true
    })
    if (has) {
      await Promise.race([
        Promise.all([fonts.load(`800 200px ${SERIF}`), fonts.load(`italic 600 200px ${SERIF}`)]).catch(() => undefined),
        new Promise((r) => setTimeout(r, Math.max(0, deadline - performance.now()))),
      ])
      return
    }
    await new Promise((r) => setTimeout(r, 50))
  }
}

export function startAnamorphicScene(els: AnamorphicElements): () => void {
  let alive = true
  let cleanup: (() => void) | null = null
  ;(async () => {
    await waitForFonts(() => alive)
    if (!alive) return
    cleanup = setup(els)
  })().catch((err) => {
    if (alive) els.onError(err)
  })
  return () => {
    alive = false
    cleanup?.()
    cleanup = null
  }
}

function setup(els: AnamorphicElements): () => void {
  const { root, canvasHost, scroller, contents, finder, veil, hudNo, hudName, hudBar, words: WORDS } = els
  const N = WORDS.length

  const canvas = document.createElement('canvas')
  canvas.className = 'amt-stage'
  canvas.setAttribute('aria-hidden', 'true')
  canvasHost.appendChild(canvas)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setClearColor(new THREE.Color(0xebe7df), 1)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80)
  const maxAniso = renderer.capabilities.getMaxAnisotropy()

  let vw = Math.max(1, root.clientWidth)
  let vh = Math.max(1, root.clientHeight)
  let phone = els.isPhone(vw)

  const ink = raw(0x141414)
  const pale = raw(0xaea699)
  const accent = raw(0xd9381e)

  const items: Item[] = WORDS.map((w) => {
    const wc = wordCanvas(w, phone)
    const tex = makeTexture(wc, maxAniso)
    const u: ShaderUniforms = {
      uTex: { value: tex },
      uColor: { value: pale.clone() },
      uAccent: { value: accent.clone() },
      uLineCol: { value: raw(0xa49c8f) },
      uAlpha: { value: 0.6 },
      uChaos: { value: 1 },
      uTime: { value: 0 },
      uAmp: { value: 0.55 },
      uLine: { value: 0.22 },
      uFogNear: { value: 10 },
      uFogFar: { value: 30 },
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      uniforms: u,
    })
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return { w, wc, wcPhone: phone, tex, mat, u, mesh, shards: null, rect: { x: 0, y: 0, w: 0, h: 0 } }
  })

  function buildGeometry(it: Item, wi: number) {
    if (it.w.phoneLines && it.wcPhone !== phone) {
      // 1行 ⇔ 2行のテクスチャを差し替え
      it.wc = wordCanvas(it.w, phone)
      it.wcPhone = phone
      it.tex.dispose()
      it.tex = makeTexture(it.wc, maxAniso)
      it.u.uTex.value = it.tex
    }
    const cell = it.wc.capH / (phone ? 4.2 : 6.5)
    const shards = buildShards(it.wc, cell, 1337 + wi * 97)
    it.shards = shards
    const n = shards.length * 3
    it.mesh.geometry.dispose()
    const ng = new THREE.BufferGeometry()
    ng.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    ng.setAttribute('aCenter', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
    const uv = new Float32Array(n * 2)
    const rnd = new Float32Array(n * 4)
    const bary = new Float32Array(n * 3)
    const { W, H } = it.wc
    shards.forEach((s, i) => {
      for (let v = 0; v < 3; v++) {
        const o = i * 3 + v
        uv[o * 2] = s.v[v][0] / W
        uv[o * 2 + 1] = 1 - s.v[v][1] / H
        rnd.set(s.r, o * 4)
        bary[o * 3 + v] = 1
      }
    })
    ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    ng.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4))
    ng.setAttribute('aBary', new THREE.BufferAttribute(bary, 3))
    it.mesh.geometry = ng
  }

  // ---------- 軌道上のカメラ姿勢 ----------
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const tmpCam = new THREE.PerspectiveCamera()
  function poseAt(s: number, out: THREE.PerspectiveCamera) {
    // s は [-.6, N-1]。整数が停留点。停留点の間ではカメラが破片の雲へ少し潜る
    let i = Math.floor(s)
    let f = s - i
    let a, b
    if (i < 0) {
      a = ST[0]
      b = ST[1]
      f = s
      i = 0
    } else if (i >= N - 1) {
      a = ST[N - 1]
      b = ST[N - 1]
      f = 0
    } else {
      a = ST[i]
      b = ST[i + 1]
    }
    const az = lerp(a.az, b.az, f)
    const el = lerp(a.el, b.el, f)
    const r = R - 4.2 * Math.sin(Math.PI * Math.min(1, Math.abs(f)))
    out.position.set(r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az))
    out.up.set(0, 1, 0)
    out.lookAt(0, 0, 0)
    out.updateMatrixWorld(true)
    return out
  }

  // 整列した単語が画面のどこに来るか(表示領域に対する割合)
  function rectFor(wi: number) {
    if (phone) return wi === 0 ? { x0: 0.05, x1: 0.95, y0: 0.13, y1: 0.47, ax: 0 } : { x0: 0.06, x1: 0.94, y0: 0.12, y1: 0.3, ax: 0 }
    return wi === 0 ? { x0: 0.05, x1: 0.95, y0: 0.12, y1: 0.52, ax: 0.5 } : { x0: 0.05, x1: 0.49, y0: 0.3, y1: 0.64, ax: 0 }
  }

  const vA = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const camPos = new THREE.Vector3()
  function layoutWord(it: Item, wi: number) {
    if (!it.shards) return
    const aspect = vw / vh
    const halfH = D * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    const halfW = halfH * aspect
    const r = rectFor(wi)
    const rx0 = (r.x0 * 2 - 1) * halfW
    const rx1 = (r.x1 * 2 - 1) * halfW
    const ry0 = (1 - r.y0 * 2) * halfH
    const ry1 = (1 - r.y1 * 2) * halfH
    const { W, H } = it.wc
    const sc = Math.min((rx1 - rx0) / W, (ry0 - ry1) / H)
    const ww = W * sc
    const hh = H * sc
    const left = rx0 + (rx1 - rx0 - ww) * r.ax
    const top = ry0 - (ry0 - ry1 - hh) / 2
    // ファインダー(四隅のマーク)用の画面上の矩形
    it.rect.x = ((left / halfW + 1) / 2) * vw
    it.rect.w = (ww / halfW / 2) * vw
    it.rect.y = ((1 - top / halfH) / 2) * vh
    it.rect.h = (hh / halfH / 2) * vh
    const padPx = ((24 * sc) / halfW / 2) * vw
    it.rect.x += padPx
    it.rect.w -= padPx * 2
    it.rect.y += padPx
    it.rect.h -= padPx * 2

    poseAt(wi, tmpCam)
    camPos.copy(tmpCam.position)
    const M = tmpCam.matrixWorld
    const posAttr = it.mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    const cenAttr = it.mesh.geometry.getAttribute('aCenter') as THREE.BufferAttribute
    const pos = posAttr.array as Float32Array
    const cen = cenAttr.array as Float32Array
    it.shards.forEach((s, i) => {
      let cx = 0
      let cy = 0
      for (let v = 0; v < 3; v++) {
        cx += s.v[v][0] / 3
        cy += s.v[v][1] / 3
      }
      vC.set(left + cx * sc, top - cy * sc, -D).applyMatrix4(M).sub(camPos).multiplyScalar(s.k).add(camPos)
      for (let v = 0; v < 3; v++) {
        const o = (i * 3 + v) * 3
        // 整列カメラを中心とした相似拡大:投影は同じ、奥行きだけ違う
        vA.set(left + s.v[v][0] * sc, top - s.v[v][1] * sc, -D).applyMatrix4(M).sub(camPos).multiplyScalar(s.k).add(camPos)
        pos[o] = vA.x
        pos[o + 1] = vA.y
        pos[o + 2] = vA.z
        cen[o] = vC.x
        cen[o + 1] = vC.y
        cen[o + 2] = vC.z
      }
    })
    posAttr.needsUpdate = true
    cenAttr.needsUpdate = true
  }

  // ---------- scrollTop → カメラの位置 s ----------
  let holds: [number, number][] = [] // 単語 i がぴったり揃って止まる scrollTop の範囲
  function measure() {
    const h = scroller.clientHeight
    const sy = scroller.scrollTop
    const base = scroller.getBoundingClientRect().top
    holds = contents.map((el, i) => {
      const r = el.getBoundingClientRect()
      const top = r.top - base + sy
      const bot = r.bottom - base + sy
      if (i === 0) return [0, h * 0.18]
      const a = top - h * (phone ? 0.9 : 0.78)
      const b = Math.max(a + h * 0.3, bot - h * (phone ? 0.55 : 0.4))
      return [a, i === N - 1 ? 1e9 : b]
    })
  }
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  function targetS(y: number) {
    for (let i = 0; i < N; i++) {
      const [a, b] = holds[i]
      if (y <= b) {
        if (y >= a || i === 0) return i
        const pb = holds[i - 1][1]
        return i - 1 + ease(Math.min(1, Math.max(0, (y - pb) / (a - pb))))
      }
    }
    return N - 1
  }

  function resize() {
    vw = Math.max(1, root.clientWidth)
    vh = Math.max(1, root.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(vw, vh, false)
    camera.fov = vw < vh ? 46 : 32
    camera.aspect = vw / vh
    camera.updateProjectionMatrix()
    const nowPhone = els.isPhone(vw)
    if (nowPhone !== phone || !items[0].shards) {
      phone = nowPhone
      items.forEach(buildGeometry)
    }
    items.forEach(layoutWord)
    items.forEach((it) => {
      it.u.uAmp.value = phone ? 0.4 : 0.55
    })
    measure()
  }

  // ---------- 毎フレーム ----------
  let s = -0.55
  const t0 = performance.now()
  let last = t0
  let lastHud = -1
  const intro = 2200
  const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)
  }

  function frame(now: number) {
    raf = 0
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    const k = Math.min(1, (now - t0) / intro)
    let target = targetS(scroller.scrollTop)
    if (k < 1) target = Math.min(target, -0.55 * Math.pow(1 - k, 3) + target * k) // 読み込み時に揃いながら到着
    s += (target - s) * (1 - Math.exp(-dt * (k < 1 ? 30 : 7)))
    if (Math.abs(target - s) < 1e-4) s = target
    poseAt(s, camera)

    let best = 0
    let bestA = -1
    for (let i = 0; i < N; i++) {
      const it = items[i]
      const u = it.u
      const al = 1 - smooth(0, 0.62, Math.abs(s - i))
      u.uChaos.value = 1 - al
      u.uTime.value = now / 1000
      u.uColor.value.copy(pale).lerp(ink, al)
      u.uAccent.value.copy(pale).lerp(accent, al)
      u.uAlpha.value = 0.55 + 0.45 * al
      u.uLine.value = phone ? 0.14 : 0.2
      it.mesh.renderOrder = al * 10
      if (al > bestA) {
        bestA = al
        best = i
      }
      // 見出しが揃うにつれ本文がフェードイン。通過した後は読めるまま
      contents[i].style.setProperty('--o', s >= i ? '1' : (0.08 + 0.92 * smooth(0.35, 1, al)).toFixed(3))
    }
    const r = items[best].rect
    finder.style.opacity = smooth(0.85, 1, bestA).toFixed(3)
    veil.style.opacity = phone || best === 0 ? '0' : smooth(0.5, 1, bestA).toFixed(3)
    finder.style.transform = `translate3d(${r.x.toFixed(1)}px,${r.y.toFixed(1)}px,0)`
    finder.style.width = r.w.toFixed(1) + 'px'
    finder.style.height = r.h.toFixed(1) + 'px'
    if (best !== lastHud) {
      lastHud = best
      hudNo.textContent = '0' + (best + 1)
      hudName.textContent = WORDS[best].hud
    }
    hudBar.style.transform = `scaleX(${(Math.max(0, s) / (N - 1)).toFixed(4)})`

    renderer.render(scene, camera)
    if (running) raf = requestAnimationFrame(frame)
  }

  // ---------- 画面外・非表示タブでは止める ----------
  let raf = 0
  let running = false
  let onScreen = true
  const update = () => {
    const should = onScreen && !document.hidden
    if (should && !running) {
      running = true
      last = performance.now()
      if (!raf) raf = requestAnimationFrame(frame)
    } else if (!should && running) {
      running = false
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  resize()
  const ro = new ResizeObserver(() => resize())
  ro.observe(root)
  // 本文の高さが変わったら(フォント読み込みなど)測り直す
  const ro2 = new ResizeObserver(() => measure())
  contents.forEach((el) => ro2.observe(el))
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) onScreen = e.isIntersecting
    update()
  })
  io.observe(root)
  document.addEventListener('visibilitychange', update)
  update()

  return () => {
    running = false
    cancelAnimationFrame(raf)
    raf = 0
    ro.disconnect()
    ro2.disconnect()
    io.disconnect()
    document.removeEventListener('visibilitychange', update)
    for (const it of items) {
      it.mesh.geometry.dispose()
      it.mat.dispose()
      it.tex.dispose()
      scene.remove(it.mesh)
    }
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
}
