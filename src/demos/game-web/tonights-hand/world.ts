// 卓・灯り・カードの形・順路の糸・読むときに開く紙面。three.js の部品をここで作る。
import * as THREE from 'three'
import { CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js'
import { mulberry32 } from '../_shared/util'
import { AMBER, CARD_H, CARD_W, INK, IVORY, SERIF } from './cards'

export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Layout {
  portrait: boolean
  /** カードが滑っていける範囲 */
  table: Rect
  /** 今夜読むカードを置く場所 */
  mat: Rect
  meter: Rect
  deck: { x: number; z: number }
  pile: { x: number; z: number }
  /** 読む順番を決める軸 (横長なら左から右、縦長なら奥から手前) */
  axis: 'x' | 'z'
  print: Rect
  camDir: THREE.Vector3
  camTarget: THREE.Vector3
  fit: { halfW: number; halfH: number }
}

export function makeLayout(aspect: number): Layout {
  if (aspect < 0.9) {
    return {
      // 縦持ち: 上に山札・持ち時間・済、真ん中に場、下の親指の届く所に手札
      portrait: true, table: { x0: -2.05, x1: 2.05, z0: -3.5, z1: 2.3 }, mat: { x0: -1.72, x1: 1.72, z0: -1.42, z1: 1.9 }, meter: { x0: -0.6, x1: 0.6, z0: -3.2, z1: -2.0 },
      deck: { x: -1.2, z: -2.6 }, pile: { x: 1.2, z: -2.6 }, axis: 'z', print: { x0: -4, x1: 4, z0: -6, z1: 6 },
      camDir: new THREE.Vector3(0, 1, 0.3).normalize(), camTarget: new THREE.Vector3(0, 0, 0.55), fit: { halfW: 2.1, halfH: 4.5 },
    }
  }
  return {
    portrait: false, table: { x0: -4.95, x1: 4.95, z0: -2.7, z1: 2.4 }, mat: { x0: -2.85, x1: 2.85, z0: -1.55, z1: 0.9 }, meter: { x0: -2.85, x1: 2.85, z0: 1.02, z1: 1.44 },
    deck: { x: -3.95, z: -0.35 }, pile: { x: 3.95, z: -0.35 }, axis: 'x', print: { x0: -7.5, x1: 7.5, z0: -5, z1: 4.6 },
    camDir: new THREE.Vector3(0, 1, 0.74).normalize(), camTarget: new THREE.Vector3(0, 0, 0.25), fit: { halfW: 4.78, halfH: 2.75 },
  }
}
export const inRect = (r: Rect, x: number, z: number, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad

export interface MeterBlock { minutes: number; n: number; ghost?: boolean }
export interface PrintState { deck: number; read: number; skipped: number; budget: number; blocks: MeterBlock[]; over: boolean }

const PPU = 150 // 卓の絵の 1 単位あたりの画素

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}

/** 卓の下地 (藍の布に、版画の彫り跡のような細かい線)。Codex の卓の絵があればそれを敷く */
export function drawTableBase(L: Layout, img: HTMLImageElement | null, emblem: HTMLImageElement | null = null) {
  const c = document.createElement('canvas')
  const w = (L.print.x1 - L.print.x0) * PPU, h = (L.print.z1 - L.print.z0) * PPU
  c.width = Math.round(w); c.height = Math.round(h)
  const g = c.getContext('2d')!
  g.fillStyle = '#2634c4'
  g.fillRect(0, 0, w, h)
  if (img) {
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight)
    g.drawImage(img, (w - img.naturalWidth * s) / 2, (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s)
    g.fillStyle = 'rgba(14,17,44,.35)'
    g.fillRect(0, 0, w, h)
  } else {
    const rnd = mulberry32(19)
    g.lineCap = 'round'
    for (let i = 0; i < 9000; i++) {
      const x = rnd() * w, y = rnd() * h, len = 6 + rnd() * 22, a = -0.5 + (rnd() - 0.5) * 0.5
      g.strokeStyle = rnd() > 0.45 ? `rgba(110,128,255,${0.07 + rnd() * 0.13})` : `rgba(8,10,60,${0.1 + rnd() * 0.2})`
      g.lineWidth = 1 + rnd() * 1.8
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke()
    }
  }
  if (emblem) {
    // 場の真ん中に、カードの裏と同じ紋をうっすら刷る
    const mw = (L.mat.x1 - L.mat.x0) * PPU, mh = (L.mat.z1 - L.mat.z0) * PPU
    const s = Math.min(mw, mh) * 0.86
    const cx = (L.mat.x0 + L.mat.x1) / 2 - L.print.x0, cz = (L.mat.z0 + L.mat.z1) / 2 - L.print.z0
    g.save()
    g.globalAlpha = 0.2
    g.globalCompositeOperation = 'screen'
    g.drawImage(emblem, emblem.naturalWidth * 0.08, emblem.naturalHeight * 0.08, emblem.naturalWidth * 0.84, emblem.naturalHeight * 0.84, cx * PPU - s / 2, cz * PPU - s / 2, s, s)
    g.restore()
  }
  const v = g.createRadialGradient(w / 2, h * 0.52, h * 0.2, w / 2, h * 0.52, Math.max(w, h) * 0.62)
  v.addColorStop(0, 'rgba(8,10,30,0)'); v.addColorStop(1, 'rgba(6,7,22,.7)')
  g.fillStyle = v
  g.fillRect(0, 0, w, h)
  return c
}

/** 卓に「刷られた」枠と、今夜の持ち時間の物差し */
export function drawTablePrint(canvas: HTMLCanvasElement, base: HTMLCanvasElement, L: Layout, S: PrintState) {
  if (canvas.width !== base.width || canvas.height !== base.height) { canvas.width = base.width; canvas.height = base.height }
  const g = canvas.getContext('2d')!
  g.drawImage(base, 0, 0)
  const X = (x: number) => (x - L.print.x0) * PPU, Z = (z: number) => (z - L.print.z0) * PPU
  g.textBaseline = 'alphabetic'

  // 今夜読む場所
  const m = L.mat
  g.strokeStyle = 'rgba(239,225,182,.5)'
  g.lineWidth = 3
  roundRect(g, X(m.x0), Z(m.z0), (m.x1 - m.x0) * PPU, (m.z1 - m.z0) * PPU, 26); g.stroke()
  g.strokeStyle = 'rgba(239,225,182,.2)'
  g.lineWidth = 1.5
  roundRect(g, X(m.x0) + 12, Z(m.z0) + 12, (m.x1 - m.x0) * PPU - 24, (m.z1 - m.z0) * PPU - 24, 16); g.stroke()
  g.fillStyle = 'rgba(239,225,182,.42)'
  g.font = `700 30px ${SERIF}`
  g.textAlign = 'left'
  g.fillText(L.portrait ? '今夜読む ― 奥から順に' : '今夜読む ― 左から順に', X(m.x0) + 34, Z(m.z1) - 30)

  // 山札と、済んだ札の置き場
  const zone = (p: { x: number; z: number }, title: string, sub: string) => {
    const w = (CARD_W + 0.26) * PPU, h = (CARD_H + 0.26) * PPU
    g.setLineDash([14, 10])
    g.strokeStyle = 'rgba(239,225,182,.42)'
    g.lineWidth = 2.5
    roundRect(g, X(p.x) - w / 2, Z(p.z) - h / 2, w, h, 20); g.stroke()
    g.setLineDash([])
    g.textAlign = 'center'
    g.fillStyle = 'rgba(239,225,182,.8)'
    g.font = `900 ${L.portrait ? 27 : 34}px ${SERIF}`
    g.fillText(L.portrait ? `${title} ${sub}` : title, X(p.x), Z(p.z) + h / 2 + (L.portrait ? 40 : 48))
    if (L.portrait) return
    g.fillStyle = 'rgba(239,225,182,.55)'
    g.font = `500 24px ${SERIF}`
    g.fillText(sub, X(p.x), Z(p.z) + h / 2 + 82)
  }
  zone(L.deck, '山札', L.portrait ? `${S.deck} 枚` : S.deck ? `あとで読む ${S.deck} 枚` : 'もう残っていない')
  zone(L.pile, '済', L.portrait ? `${S.read + S.skipped} 枚` : S.read + S.skipped ? `読了 ${S.read} ・ 見送 ${S.skipped}` : '読んだ札・見送る札')

  // 持ち時間の物差し
  const r = L.meter
  const x0 = X(r.x0), y0 = Z(r.z0), w = (r.x1 - r.x0) * PPU, h = (r.z1 - r.z0) * PPU
  const used = S.blocks.reduce((n, b) => n + b.minutes, 0)
  if (L.portrait) {
    // 縦長: 山札と「済」のあいだに、数字を大きく置く
    const cx = x0 + w / 2
    g.textAlign = 'center'
    g.fillStyle = 'rgba(239,225,182,.8)'
    g.font = `700 19px ${SERIF}`
    g.fillText('今夜の持ち時間', cx, y0 + 30)
    g.fillStyle = S.over ? '#ff6a55' : IVORY
    g.font = `900 76px ${SERIF}`
    g.fillText(`${used}`, cx, y0 + 108)
    g.fillStyle = 'rgba(239,225,182,.7)'
    g.font = `700 22px ${SERIF}`
    g.fillText(`/ ${S.budget} 分`, cx, y0 + 138)
    const unit = w / S.budget
    g.fillStyle = 'rgba(6,8,26,.6)'
    g.fillRect(x0, y0 + 152, w, 22)
    let at = 0
    for (const b of S.blocks) {
      const bw0 = Math.min(b.minutes, Math.max(0, S.budget - at)) * unit - 3
      const overflow = at + b.minutes > S.budget
      if (bw0 > 2) {
        if (b.ghost) { g.strokeStyle = overflow ? '#ff6a55' : AMBER; g.lineWidth = 3; g.strokeRect(x0 + at * unit + 2, y0 + 154, bw0, 18) }
        else { g.fillStyle = overflow ? '#d6392a' : IVORY; g.fillRect(x0 + at * unit + 1, y0 + 154, bw0, 18) }
      }
      at += b.minutes
    }
    return
  }
  const labelW = 250, numW = 190
  g.textAlign = 'left'
  g.fillStyle = 'rgba(239,225,182,.85)'
  g.font = `700 27px ${SERIF}`
  g.fillText('今夜の持ち時間', x0 + 4, y0 + h * 0.66)
  const bx = x0 + labelW, bw = w - labelW - numW, unit = bw / S.budget
  g.fillStyle = 'rgba(6,8,26,.6)'
  roundRect(g, bx - 6, y0 + 2, bw + 12, h - 4, 12); g.fill()
  for (let i = 0; i <= S.budget; i++) {
    g.fillStyle = `rgba(239,225,182,${i % 5 === 0 ? 0.6 : 0.25})`
    g.fillRect(bx + i * unit - 1, y0 + h - (i % 5 === 0 ? 20 : 11), 2, i % 5 === 0 ? 16 : 7)
  }
  let at = 0
  for (const b of S.blocks) {
    const bx0 = bx + at * unit + 3, bw0 = Math.min(b.minutes, Math.max(0, S.budget - at)) * unit - 6
    const overflow = at + b.minutes > S.budget
    if (bw0 > 4) {
      roundRect(g, bx0, y0 + 9, bw0, h - 34, 8)
      if (b.ghost) { g.setLineDash([8, 6]); g.strokeStyle = overflow ? '#ff6a55' : AMBER; g.lineWidth = 3; g.stroke(); g.setLineDash([]) }
      else { g.fillStyle = overflow ? '#d6392a' : IVORY; g.fill() }
      g.fillStyle = b.ghost ? (overflow ? '#ff6a55' : AMBER) : INK
      g.font = `900 25px ${SERIF}`
      g.textAlign = 'center'
      if (bw0 > 40) g.fillText(`${b.n}`, bx0 + bw0 / 2, y0 + h * 0.56)
    }
    at += b.minutes
  }
  g.textAlign = 'right'
  g.fillStyle = S.over ? '#ff6a55' : IVORY
  g.font = `900 42px ${SERIF}`
  g.fillText(`${used}`, x0 + w - 96, y0 + h * 0.72)
  g.fillStyle = 'rgba(239,225,182,.7)'
  g.font = `700 24px ${SERIF}`
  g.textAlign = 'left'
  g.fillText(`/ ${S.budget} 分`, x0 + w - 88, y0 + h * 0.7)
}

export interface CardView { group: THREE.Group; mesh: THREE.Mesh; bend: THREE.Vector2; face: THREE.MeshStandardMaterial; dispose: () => void }

const cardGeo = { current: null as THREE.BoxGeometry | null }
export const THICK = 0.014

/** しなるカード。曲げは頂点シェーダーで行い、カードごとに曲がり具合を持つ */
export function makeCard(face: THREE.Texture, back: THREE.Texture): CardView {
  if (!cardGeo.current) cardGeo.current = new THREE.BoxGeometry(CARD_W, CARD_H, THICK, 12, 16, 1)
  const bend = new THREE.Vector2(0, 0)
  const patch = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uBend = { value: bend }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uBend;')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n  objectNormal.xy -= vec2(uBend.x * position.x * 4.0, uBend.y * position.y * 2.04) * objectNormal.z;\n  objectNormal = normalize(objectNormal);`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n  float cbx = position.x * position.x * 4.0; float cby = position.y * position.y * 2.04;\n  transformed.z += (uBend.x > 0.0 ? uBend.x * cbx : uBend.x * (cbx - 1.0)) * 0.5 + (uBend.y > 0.0 ? uBend.y * cby : uBend.y * (cby - 1.0)) * 0.7;`)
    }
    m.customProgramCacheKey = () => 'card-bend'
    return m
  }
  const faceMat = patch(new THREE.MeshStandardMaterial({ map: face, roughness: 0.78, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.1 }))
  const backMat = patch(new THREE.MeshStandardMaterial({ map: back, roughness: 0.78, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: back, emissiveIntensity: 0.1 }))
  const edge = patch(new THREE.MeshStandardMaterial({ color: '#cdbf95', roughness: 0.9 }))
  const mesh = new THREE.Mesh(cardGeo.current, [edge, edge, edge, edge, faceMat, backMat])
  mesh.castShadow = true
  mesh.receiveShadow = true
  const group = new THREE.Group()
  group.add(mesh)
  return { group, mesh, bend, face: faceMat, dispose: () => { faceMat.dispose(); backMat.dispose(); edge.dispose() } }
}

export interface World {
  scene: THREE.Scene
  lamp: THREE.SpotLight
  hemi: THREE.HemisphereLight
  readLight: THREE.PointLight
  handLight: THREE.PointLight
  table: THREE.Mesh
  tableCanvas: HTMLCanvasElement
  tableTex: THREE.CanvasTexture
  setLayout: (L: Layout) => void
  thread: { update: (pts: THREE.Vector3[], dt: number, flow: boolean) => void }
  badges: THREE.Sprite[]
  /** 見送りを取り消せる間、「済」の一番上の札に付く札 */
  undoBadge: THREE.Sprite
  panel: { group: THREE.Group; el: HTMLDivElement; hinge: THREE.Group; setPortrait: (p: boolean) => void }
  dispose: () => void
}

export function buildWorld(renderer: THREE.WebGLRenderer): World {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#07081a')
  scene.fog = new THREE.Fog('#07081a', 14, 30)
  const junk: { dispose: () => void }[] = []
  const keep = <T extends { dispose: () => void }>(x: T) => { junk.push(x); return x }

  const hemi = new THREE.HemisphereLight('#8f9dff', '#141236', 1.25)
  scene.add(hemi)
  const lamp = new THREE.SpotLight('#fff8ee', 330, 26, 0.6, 0.9, 1.5)
  lamp.position.set(-2.4, 9.5, 3.2)
  lamp.target.position.set(0.2, 0, -0.2)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(2048, 2048)
  lamp.shadow.bias = -0.0002
  lamp.shadow.normalBias = 0.02
  lamp.shadow.radius = 7
  lamp.shadow.blurSamples = 16
  lamp.shadow.intensity = 0.8
  lamp.shadow.camera.near = 3
  lamp.shadow.camera.far = 22
  scene.add(lamp, lamp.target)
  const readLight = new THREE.PointLight('#fff1d6', 0, 9, 1.4)
  scene.add(readLight)
  // 手札は手前でこちらを向いているので、手元の灯りで照らす
  const handLight = new THREE.PointLight('#fff0d8', 44, 9, 1.3)
  scene.add(handLight)

  // 卓
  const tableCanvas = document.createElement('canvas')
  tableCanvas.width = tableCanvas.height = 8
  const tableTex = keep(new THREE.CanvasTexture(tableCanvas))
  tableTex.colorSpace = THREE.SRGBColorSpace
  tableTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const table = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), keep(new THREE.MeshStandardMaterial({ map: tableTex, roughness: 0.96 })))
  table.rotation.x = -Math.PI / 2
  table.receiveShadow = true
  scene.add(table)
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(80, 80)), keep(new THREE.MeshStandardMaterial({ color: '#080a20', roughness: 1 })))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.02
  scene.add(floor)
  const setLayout = (L: Layout) => {
    table.scale.set(L.print.x1 - L.print.x0, L.print.z1 - L.print.z0, 1)
    table.position.set((L.print.x0 + L.print.x1) / 2, 0, (L.print.z0 + L.print.z1) / 2)
    lamp.position.set(L.portrait ? -1.4 : -2.4, 9.5, L.portrait ? 2.2 : 3.2)
    lamp.angle = L.portrait ? 0.56 : 0.62
  }

  // 順路の糸: 場のカードを読む順につなぐ
  const SEG = 96
  const tGeo = keep(new THREE.BufferGeometry())
  const tPos = new Float32Array((SEG + 1) * 2 * 3), tUv = new Float32Array((SEG + 1) * 2 * 2)
  const idx: number[] = []
  for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3))
  tGeo.setAttribute('uv', new THREE.BufferAttribute(tUv, 2))
  tGeo.setIndex(idx)
  const dash = document.createElement('canvas')
  dash.width = 128; dash.height = 8
  { const g = dash.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 84, 8) }
  const dashTex = keep(new THREE.CanvasTexture(dash))
  dashTex.wrapS = THREE.RepeatWrapping
  dashTex.generateMipmaps = false
  dashTex.minFilter = THREE.LinearFilter
  const tMat = keep(new THREE.MeshBasicMaterial({ map: dashTex, color: AMBER, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }))
  const tMesh = new THREE.Mesh(tGeo, tMat)
  tMesh.frustumCulled = false
  tMesh.renderOrder = 1
  scene.add(tMesh)
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)], false, 'centripetal')
  const p = new THREE.Vector3(), tan = new THREE.Vector3()
  const thread = {
    update(pts: THREE.Vector3[], dt: number, flow: boolean) {
      const show = pts.length >= 2
      tMat.opacity += ((show ? 0.9 : 0) - tMat.opacity) * Math.min(1, dt * 10)
      if (flow) dashTex.offset.x -= dt * 0.42
      if (!show) return
      curve.points = pts
      const len = curve.getLength()
      for (let i = 0; i <= SEG; i++) {
        const u = i / SEG
        curve.getPoint(u, p); curve.getTangent(u, tan)
        const nx = -tan.z, nz = tan.x, hw = 0.032
        tPos.set([p.x + nx * hw, 0.006, p.z + nz * hw, p.x - nx * hw, 0.006, p.z - nz * hw], i * 6)
        tUv.set([u * len * 1.5, 0, u * len * 1.5, 1], i * 4)
      }
      tGeo.attributes.position.needsUpdate = true
      tGeo.attributes.uv.needsUpdate = true
    },
  }

  // 順番の札 (1, 2, 3 …)
  const badges: THREE.Sprite[] = []
  for (let n = 1; n <= 8; n++) {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fillStyle = INK; g.fill()
    g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.fillStyle = IVORY; g.fill()
    g.fillStyle = INK; g.font = `900 72px ${SERIF}`; g.textAlign = 'center'; g.fillText(String(n), 64, 90)
    const tex = keep(new THREE.CanvasTexture(c))
    tex.colorSpace = THREE.SRGBColorSpace
    const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })))
    sp.scale.setScalar(0.001)
    sp.visible = false
    scene.add(sp)
    badges.push(sp)
  }

  const undoBadge = (() => {
    const c = document.createElement('canvas')
    c.width = 256; c.height = 128
    const g = c.getContext('2d')!
    g.fillStyle = INK
    g.beginPath(); g.roundRect(4, 14, 248, 100, 50); g.fill()
    g.fillStyle = AMBER
    g.beginPath(); g.roundRect(12, 22, 232, 84, 42); g.fill()
    g.fillStyle = INK; g.font = `900 52px ${SERIF}`; g.textAlign = 'center'
    g.fillText('↩ 戻す', 128, 83)
    const tex = keep(new THREE.CanvasTexture(c))
    tex.colorSpace = THREE.SRGBColorSpace
    const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })))
    sp.visible = false
    sp.renderOrder = 5
    scene.add(sp)
    return sp
  })()

  // 読むときに開く紙面: カードの縁を軸に開く 1 枚の紙。表は DOM (穴を開けて下の DOM を見せる)
  const el = document.createElement('div')
  el.className = 'th-page'
  const css = new CSS3DObject(el)
  const hole = new THREE.Mesh(keep(new THREE.PlaneGeometry(CARD_W, CARD_H)), keep(new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending })))
  const paperBack = new THREE.Mesh(keep(new THREE.PlaneGeometry(CARD_W, CARD_H)), keep(new THREE.MeshStandardMaterial({ color: '#e6d8ac', roughness: 0.9, side: THREE.BackSide })))
  const leaf = new THREE.Group()
  leaf.add(hole, paperBack, css)
  const hinge = new THREE.Group()
  hinge.add(leaf)
  const pg = new THREE.Group()
  pg.add(hinge)
  pg.visible = false
  const setPortrait = (portrait: boolean) => {
    const pxW = portrait ? 360 : 400
    el.style.width = `${pxW}px`
    el.style.height = `${pxW * (CARD_H / CARD_W)}px`
    css.scale.setScalar(CARD_W / pxW)
    if (portrait) { hinge.position.set(0, -CARD_H / 2, -THICK); leaf.position.set(0, -CARD_H / 2, 0) }
    else { hinge.position.set(CARD_W / 2, 0, -THICK); leaf.position.set(CARD_W / 2, 0, 0) }
  }
  setPortrait(false)

  return {
    scene, lamp, hemi, readLight, handLight, table, tableCanvas, tableTex, setLayout, thread, badges, undoBadge,
    panel: { group: pg, el, hinge, setPortrait },
    dispose() { for (const j of junk) j.dispose(); cardGeo.current?.dispose(); cardGeo.current = null; el.remove() },
  }
}
