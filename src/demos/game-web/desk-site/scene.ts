// 夜の机を three.js の基本形だけで組む。絵の素材は使わない (木目も窓の夜景もコードで描く)。
// ページは WebGL の下に敷いた DOM (CSS3D) で、WebGL 側に「穴」を開けて見せる。
// こうすると、手前の物 (ランプやマグ) がちゃんとページを隠す。
import * as THREE from 'three'
import { CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js'
import { Spring, mulberry32 } from '../_shared/util'

export type ItemId = 'board' | 'monitor' | 'phone' | 'notebook' | 'postcard'

export interface Item {
  id: ItemId
  group: THREE.Group
  pick: THREE.Mesh
  css: CSS3DObject
  el: HTMLDivElement
  /** ページ面の大きさ (ワールド単位) */
  w: number
  h: number
  /** 寄ったときにどれだけ斜めから見るか (rad) */
  tilt: number
  lift: Spring
  shade: THREE.MeshBasicMaterial | null
  basePos: THREE.Vector3
  baseRot: THREE.Euler
  flat: boolean
}

export interface World {
  scene: THREE.Scene
  items: Item[]
  update: (dt: number, t: number, focus: number, zoomed: boolean) => void
  /** 縦持ちの画面では、物を縦に積み直す (壁のボードを上、ノートとはがきを手前に寄せる) */
  setPortrait: (portrait: boolean) => void
  dispose: () => void
}

const DESK_Y = 0.8

function woodTexture() {
  const c = document.createElement('canvas')
  c.width = 1024; c.height = 512
  const g = c.getContext('2d')!
  const rnd = mulberry32(7)
  g.fillStyle = '#6b4630'
  g.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 900; i++) {
    const y = rnd() * 512, len = 200 + rnd() * 900, x = rnd() * 1024 - 200
    g.strokeStyle = rnd() > 0.5 ? `rgba(40,22,12,${0.05 + rnd() * 0.12})` : `rgba(190,140,95,${0.03 + rnd() * 0.07})`
    g.lineWidth = 0.6 + rnd() * 2.2
    g.beginPath()
    g.moveTo(x, y)
    g.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 8, x + len * 0.6, y + (rnd() - 0.5) * 8, x + len, y + (rnd() - 0.5) * 5)
    g.stroke()
  }
  // 板の継ぎ目
  for (const y of [128, 256, 384]) { g.fillStyle = 'rgba(20,10,5,0.35)'; g.fillRect(0, y, 1024, 2) }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping
  t.anisotropy = 8
  return t
}

/** 紙の上にのせる陰 (ランプから遠い側が暗い)。DOM は光を受けないので、これで場になじませる */
function shadeTexture(cx: number, cy: number, strength: number) {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(cx * 256, cy * 256, 20, cx * 256, cy * 256, 300)
  grad.addColorStop(0, 'rgba(12,10,26,0)')
  grad.addColorStop(0.45, `rgba(12,10,26,${strength * 0.35})`)
  grad.addColorStop(1, `rgba(12,10,26,${strength})`)
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const WINDOW_FRAG = /* glsl */ `
  varying vec2 vUv; uniform float uTime;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec2 uv = vUv;
    vec3 col = mix(vec3(0.16,0.22,0.42), vec3(0.015,0.025,0.09), smoothstep(0.0, 0.9, uv.y));
    col += vec3(0.30,0.16,0.20) * smoothstep(0.45, 0.0, uv.y) * 0.55;
    // 星
    vec2 sp = uv * vec2(46.0, 52.0);
    vec2 g = floor(sp);
    float s = hash(g);
    vec2 off = vec2(hash(g + 3.1), hash(g + 7.7)) * 0.6 + 0.2;
    float tw = 0.55 + 0.45 * sin(uTime * (1.0 + s * 3.0) + s * 40.0);
    float star = smoothstep(0.16 * (0.4 + s), 0.0, distance(fract(sp), off));
    col += vec3(0.9,0.95,1.0) * step(0.86, s) * star * tw * smoothstep(0.25, 0.55, uv.y);
    // 月
    float d = distance(uv, vec2(0.7, 0.78));
    col += vec3(1.0,0.96,0.82) * smoothstep(0.075, 0.068, d);
    col += vec3(0.5,0.55,0.8) * 0.12 / (1.0 + d * d * 80.0);
    // 遠くの街
    float bx = floor(uv.x * 22.0);
    float bh = 0.10 + hash(vec2(bx, 3.0)) * 0.22;
    float inside = step(uv.y, bh);
    vec2 wuv = vec2(fract(uv.x * 22.0), uv.y * 60.0);
    float wid = hash(vec2(bx * 7.0 + floor(wuv.x * 3.0), floor(wuv.y)));
    float lit = step(0.72, wid) * step(0.2, fract(wuv.x * 3.0)) * step(0.3, fract(wuv.y));
    lit *= 0.75 + 0.25 * sin(uTime * 0.7 + wid * 50.0);
    vec3 city = vec3(0.012,0.016,0.045) + vec3(1.0,0.72,0.36) * lit * 0.85;
    col = mix(col, city, inside);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`

const STEAM_FRAG = /* glsl */ `
  varying vec2 vUv; uniform float uTime;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
  void main(){
    vec2 uv = vUv;
    float sway = sin(uv.y * 5.0 + uTime * 0.9) * 0.12 * uv.y;
    float n = noise(vec2((uv.x + sway) * 4.0, uv.y * 3.0 - uTime * 0.55)) * noise(vec2(uv.x * 9.0 + 4.0, uv.y * 5.0 - uTime * 0.8));
    float mask = smoothstep(0.5, 0.12, abs(uv.x + sway - 0.5)) * smoothstep(0.0, 0.18, uv.y) * smoothstep(1.0, 0.35, uv.y);
    gl_FragColor = vec4(vec3(1.0, 0.93, 0.85), n * mask * 0.55);
  }`

const CONE_FRAG = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
    float a = pow(vUv.y, 2.2) * edge * 0.20;
    gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * a, a);
  }`

const BASIC_VERT = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalMatrix * normal; vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`

export function buildWorld(): World {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#070913')
  scene.fog = new THREE.Fog('#070913', 12, 34)

  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(x: T) => { disposables.push(x); return x }
  const std = (color: string, rough = 0.8, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }))
  const box = (w: number, h: number, d: number) => track(new THREE.BoxGeometry(w, h, d))
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = shadow
    m.receiveShadow = true
    return m
  }
  // 「穴」: 何も塗らずアルファだけ 0 にする。下に敷いた DOM がここから見える
  const holeMat = track(new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending }))

  // --- 光 ---
  scene.add(new THREE.HemisphereLight('#6a7dd0', '#1a1210', 0.85))
  const moon = new THREE.DirectionalLight('#7f9cff', 0.45)
  moon.position.set(4, 5, -1)
  scene.add(moon)
  const lamp = new THREE.SpotLight('#ffc98a', 95, 12, 0.82, 0.75, 1.6)
  lamp.position.set(1.72, 2.62, -0.52)
  lamp.target.position.set(0.55, DESK_Y, 0.6)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.bias = -0.0015
  lamp.shadow.radius = 5
  scene.add(lamp, lamp.target)
  // 選んでいる物を追いかける「注目の灯り」
  const attention = new THREE.PointLight('#ffd9a0', 0, 3.4, 1.4)
  attention.position.set(0, 2.4, 0.8)
  scene.add(attention)
  const attnTarget = new THREE.Vector3()
  const glow = new THREE.PointLight('#7fb0ff', 3.2, 6, 1.6)
  glow.position.set(0, 2.1, -0.2)
  scene.add(glow)

  // --- 部屋と机 ---
  const wall = mesh(track(new THREE.PlaneGeometry(26, 12)), std('#232a48', 0.95), 0, 3, -1.95, false)
  scene.add(wall)
  const wood = track(woodTexture())
  wood.repeat.set(2, 1)
  const desk = mesh(box(9.4, 0.14, 3.9), std('#ffffff', 0.62, 0, { map: wood }), 0, DESK_Y - 0.07, 0, false)
  desk.name = 'desk'
  scene.add(desk)
  const deskFront = mesh(box(9.4, 0.5, 0.06), std('#3a2418', 0.8), 0, DESK_Y - 0.39, 1.9, false)
  deskFront.name = 'deskFront'
  scene.add(deskFront)

  // --- 窓 ---
  const windowMat = track(new THREE.ShaderMaterial({ vertexShader: BASIC_VERT, fragmentShader: WINDOW_FRAG, uniforms: { uTime: { value: 0 } } }))
  const win = new THREE.Group()
  win.name = 'window'
  win.position.set(3.05, 3.05, -1.93)
  win.add(mesh(track(new THREE.PlaneGeometry(1.9, 2.1)), windowMat, 0, 0, 0.01, false))
  const frameMat = std('#11142a', 0.7)
  for (const [x, y, w, h] of [[0, 1.09, 2.1, 0.1], [0, -1.09, 2.1, 0.1], [-1.0, 0, 0.1, 2.28], [1.0, 0, 0.1, 2.28], [0, 0, 0.05, 2.1], [0, 0.2, 1.9, 0.05]] as const) {
    win.add(mesh(box(w, h, 0.08), frameMat, x, y, 0.04, false))
  }
  win.add(mesh(box(2.3, 0.06, 0.24), frameMat, 0, -1.16, 0.12, false))
  scene.add(win)

  // --- ページ面を持つ物を作る共通部品 ---
  const items: Item[] = []
  function surface(pxW: number, pxH: number, w: number) {
    const el = document.createElement('div')
    el.className = 'dk-surface'
    el.style.width = `${pxW}px`
    el.style.height = `${pxH}px`
    const css = new CSS3DObject(el)
    const s = w / pxW
    css.scale.set(s, s, s)
    const h = pxH * s
    const hole = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), holeMat)
    const g = new THREE.Group()
    g.add(css, hole)
    return { g, css, el, w, h }
  }
  function register(id: ItemId, group: THREE.Group, s: ReturnType<typeof surface>, pickSize: [number, number, number], pickPos: [number, number, number], tilt: number, flat: boolean, shade: THREE.MeshBasicMaterial | null = null) {
    const pick = new THREE.Mesh(box(...pickSize), track(new THREE.MeshBasicMaterial({ visible: false })))
    pick.position.set(...pickPos)
    group.add(pick)
    scene.add(group)
    items.push({ id, group, pick, css: s.css, el: s.el, w: s.w, h: s.h, tilt, lift: new Spring(0, 0, 260, 17), shade, basePos: group.position.clone(), baseRot: group.rotation.clone(), flat })
  }

  // --- 壁のボード (経歴) ---
  {
    const g = new THREE.Group()
    g.position.set(-2.72, 2.82, -1.9)
    g.add(mesh(box(2.16, 1.56, 0.07), std('#5b3d27', 0.7), 0, 0, 0.035))
    const s = surface(900, 630, 2.0)
    s.g.position.z = 0.072
    g.add(s.g)
    const shadeMat = track(new THREE.MeshBasicMaterial({ map: track(shadeTexture(0.95, 0.3, 0.6)), transparent: true, depthWrite: false }))
    const shade = new THREE.Mesh(track(new THREE.PlaneGeometry(2.0, 1.4)), shadeMat)
    shade.position.z = 0.075
    g.add(shade)
    register('board', g, s, [2.16, 1.56, 0.12], [0, 0, 0.06], 0.04, false, shadeMat)
  }

  // --- モニター (仕事) ---
  {
    const g = new THREE.Group()
    g.position.set(0, DESK_Y, -0.95)
    const dark = std('#2a2e3c', 0.4, 0.35)
    g.add(mesh(box(0.95, 0.04, 0.5), dark, 0, 0.02, 0))
    g.add(mesh(box(0.13, 0.55, 0.07), dark, 0, 0.3, -0.05))
    const head = new THREE.Group()
    head.position.set(0, 1.28, 0)
    head.rotation.x = -0.05
    head.add(mesh(box(2.56, 1.66, 0.1), dark, 0, 0, 0))
    const s = surface(960, 600, 2.4)
    s.g.position.z = 0.052
    head.add(s.g)
    // ガラスの映り込み
    const glass = new THREE.Mesh(track(new THREE.PlaneGeometry(2.4, 1.5)), track(new THREE.ShaderMaterial({
      vertexShader: BASIC_VERT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      fragmentShader: /* glsl */ `varying vec2 vUv; void main(){ float d = smoothstep(0.25, 0.0, abs(vUv.x * 0.6 + vUv.y - 1.15)); float e = smoothstep(0.5, 1.0, vUv.y) * 0.25; gl_FragColor = vec4(vec3(0.7,0.8,1.0), (d * 0.5 + e) * 0.16); }`,
    })))
    glass.position.z = 0.056
    head.add(glass)
    g.add(head)
    register('monitor', g, s, [2.56, 1.9, 0.3], [0, 1.2, 0], 0.03, false)
  }

  // --- スマートフォン (いま) ---
  {
    const g = new THREE.Group()
    g.position.set(2.12, DESK_Y, 0.02)
    g.rotation.y = -0.34
    g.add(mesh(box(0.5, 0.05, 0.42), std('#2a2c38', 0.5, 0.4), 0, 0.025, -0.12))
    const head = new THREE.Group()
    head.position.set(0, 0.62, -0.16)
    head.rotation.x = -0.3
    head.add(mesh(box(0.68, 1.14, 0.045), std('#0c0d12', 0.35, 0.5), 0, 0, 0))
    const s = surface(330, 570, 0.62)
    s.g.position.z = 0.024
    head.add(s.g)
    g.add(head)
    register('phone', g, s, [0.74, 1.24, 0.5], [0, 0.6, -0.12], 0.02, false)
  }

  // --- ノート (日誌) ---
  {
    const g = new THREE.Group()
    g.position.set(-1.62, DESK_Y, 0.98)
    g.rotation.y = 0.15
    g.add(mesh(box(2.0, 0.03, 1.38), std('#27365f', 0.7), 0, 0.015, 0))
    g.add(mesh(box(1.92, 0.03, 1.32), std('#e9dfc8', 0.9), 0, 0.045, 0))
    const s = surface(950, 650, 1.9)
    s.g.rotation.x = -Math.PI / 2
    s.g.position.y = 0.062
    g.add(s.g)
    const shadeMat = track(new THREE.MeshBasicMaterial({ map: track(shadeTexture(1.0, 0.2, 0.42)), transparent: true, depthWrite: false }))
    const shade = new THREE.Mesh(track(new THREE.PlaneGeometry(1.9, 1.3)), shadeMat)
    shade.rotation.x = -Math.PI / 2
    shade.position.y = 0.064
    g.add(shade)
    const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.9, 1.3)), track(new THREE.ShadowMaterial({ opacity: 0.3 })))
    sh.rotation.x = -Math.PI / 2
    sh.position.y = 0.066
    sh.receiveShadow = true
    g.add(sh)
    register('notebook', g, s, [2.0, 0.2, 1.38], [0, 0.08, 0], 0.3, true, shadeMat)
  }

  // --- はがき (連絡先) ---
  {
    const g = new THREE.Group()
    g.position.set(1.22, DESK_Y, 1.0)
    g.rotation.y = -0.17
    g.add(mesh(box(1.275, 0.012, 0.855), std('#b9b09c', 0.95), 0, 0.006, 0))
    const s = surface(660, 440, 1.26)
    s.g.rotation.x = -Math.PI / 2
    s.g.position.y = 0.014
    g.add(s.g)
    const shadeMat = track(new THREE.MeshBasicMaterial({ map: track(shadeTexture(0.4, 0.1, 0.26)), transparent: true, depthWrite: false }))
    const shade = new THREE.Mesh(track(new THREE.PlaneGeometry(1.26, 0.84)), shadeMat)
    shade.rotation.x = -Math.PI / 2
    shade.position.y = 0.016
    g.add(shade)
    const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.26, 0.84)), track(new THREE.ShadowMaterial({ opacity: 0.3 })))
    sh.rotation.x = -Math.PI / 2
    sh.position.y = 0.018
    sh.receiveShadow = true
    g.add(sh)
    register('postcard', g, s, [1.3, 0.16, 0.88], [0, 0.06, 0], 0.3, true, shadeMat)
  }

  // --- ランプ ---
  const lampGroup = new THREE.Group()
  lampGroup.name = 'lamp'
  {
    const metal = std('#c9a05a', 0.35, 0.8)
    lampGroup.add(mesh(track(new THREE.CylinderGeometry(0.3, 0.34, 0.06, 32)), metal, 2.62, DESK_Y + 0.03, -1.2))
    const arm = (a: THREE.Vector3, b: THREE.Vector3) => {
      const len = a.distanceTo(b)
      const m = mesh(track(new THREE.CylinderGeometry(0.028, 0.028, len, 12)), metal)
      m.position.copy(a).add(b).multiplyScalar(0.5)
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
      lampGroup.add(m)
    }
    const p0 = new THREE.Vector3(2.62, DESK_Y + 0.06, -1.2), p1 = new THREE.Vector3(2.9, 2.0, -1.25), p2 = new THREE.Vector3(1.86, 2.78, -0.62)
    arm(p0, p1); arm(p1, p2)
    lampGroup.add(mesh(track(new THREE.SphereGeometry(0.06, 16, 12)), metal, p1.x, p1.y, p1.z))
    const head = new THREE.Group()
    head.position.set(1.76, 2.7, -0.56)
    const dir = lamp.target.position.clone().sub(lamp.position).normalize()
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir)
    const shadeMat = std('#d7ae66', 0.4, 0.75, { side: THREE.DoubleSide })
    const shadeMesh = mesh(track(new THREE.CylinderGeometry(0.1, 0.34, 0.4, 32, 1, true)), shadeMat, 0, 0, 0)
    shadeMesh.castShadow = false
    head.add(shadeMesh)
    head.add(mesh(track(new THREE.SphereGeometry(0.1, 16, 12)), track(new THREE.MeshBasicMaterial({ color: '#fff1d0' })), 0, -0.12, 0, false))
    // 光の筒 (見かけだけのボリューム)
    const cone = new THREE.Mesh(track(new THREE.CylinderGeometry(0.3, 2.3, 3.2, 40, 1, true)), track(new THREE.ShaderMaterial({
      vertexShader: BASIC_VERT, fragmentShader: CONE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })))
    cone.position.y = -1.8
    head.add(cone)
    lampGroup.add(head)
    scene.add(lampGroup)
  }

  // --- 小物: マグ、湯気、キーボード、鉛筆、鉢植え、本 ---
  const steamMat = track(new THREE.ShaderMaterial({ vertexShader: BASIC_VERT, fragmentShader: STEAM_FRAG, uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  {
    const mug = new THREE.Group()
    mug.name = 'mug'
    mug.position.set(-2.55, DESK_Y, 0.05)
    const cer = std('#d8553f', 0.35)
    mug.add(mesh(track(new THREE.CylinderGeometry(0.2, 0.17, 0.4, 32)), cer, 0, 0.2, 0))
    mug.add(mesh(track(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 32)), std('#2a160d', 0.3), 0, 0.395, 0, false))
    const handle = mesh(track(new THREE.TorusGeometry(0.11, 0.03, 10, 24, Math.PI)), cer, -0.2, 0.2, 0)
    handle.rotation.z = Math.PI / 2
    mug.add(handle)
    for (const r of [0, Math.PI / 2]) {
      const p = new THREE.Mesh(track(new THREE.PlaneGeometry(0.5, 0.9)), steamMat)
      p.position.y = 0.86
      p.rotation.y = r
      mug.add(p)
    }
    scene.add(mug)

    const kb = new THREE.Group()
    kb.name = 'keyboard'
    kb.position.set(0.3, DESK_Y, 0.1)
    kb.add(mesh(box(1.5, 0.04, 0.52), std('#2b2e3a', 0.6, 0.2), 0, 0.02, 0))
    const keyGeo = box(0.085, 0.03, 0.085)
    const keys = new THREE.InstancedMesh(keyGeo, std('#d9d4c7', 0.7), 14 * 4 + 1)
    const m4 = new THREE.Matrix4()
    let k = 0
    for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) { m4.makeTranslation(-0.66 + c * 0.1015, 0.05, -0.19 + r * 0.1); keys.setMatrixAt(k++, m4) }
    m4.makeScale(5.5, 1, 1).setPosition(0, 0.05, 0.21)
    keys.setMatrixAt(k, m4)
    keys.castShadow = true
    keys.receiveShadow = true
    kb.add(keys)
    scene.add(kb)
    disposables.push(keys)

    const pencil = mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.9, 6)), std('#e3b53c', 0.6), -0.2, DESK_Y + 0.022, 1.45)
    pencil.rotation.set(0, 0.5, Math.PI / 2)
    pencil.name = 'pencil'
    scene.add(pencil)

    const plant = new THREE.Group()
    plant.name = 'plant'
    plant.position.set(-3.75, DESK_Y, -1.0)
    plant.add(mesh(track(new THREE.CylinderGeometry(0.26, 0.2, 0.36, 20)), std('#c7b9a2', 0.9), 0, 0.18, 0))
    const leafGeo = track(new THREE.ConeGeometry(0.11, 0.85, 5))
    const leafMat = std('#3f8a5c', 0.7)
    const rnd = mulberry32(3)
    for (let i = 0; i < 11; i++) {
      const leaf = mesh(leafGeo, leafMat, 0, 0.36, 0)
      const a = (i / 11) * Math.PI * 2, tiltA = 0.25 + rnd() * 0.6
      leaf.rotation.set(Math.cos(a) * tiltA, 0, Math.sin(a) * tiltA)
      leaf.translateY(0.38)
      leaf.scale.setScalar(0.7 + rnd() * 0.6)
      plant.add(leaf)
    }
    scene.add(plant)

    const books = new THREE.Group()
    books.position.set(3.55, DESK_Y, -0.2)
    books.rotation.y = -0.25
    const cols = ['#31508f', '#c8a24a', '#7a3142']
    cols.forEach((c, i) => {
      const b = mesh(box(1.0 - i * 0.07, 0.11, 0.72 - i * 0.04), std(c, 0.75), 0, 0.055 + i * 0.11, 0)
      b.rotation.y = (i - 1) * 0.09
      books.add(b)
    })
    scene.add(books)
  }

  // --- ランプの光の中を漂う埃 ---
  const DUST = 140
  const dustPos = new Float32Array(DUST * 3)
  const dustSeed = new Float32Array(DUST)
  {
    const rnd = mulberry32(11)
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] = 0.9 + (rnd() - 0.5) * 2.6
      dustPos[i * 3 + 1] = DESK_Y + 0.1 + rnd() * 1.7
      dustPos[i * 3 + 2] = 0.2 + (rnd() - 0.5) * 2.2
      dustSeed[i] = rnd() * 100
    }
  }
  const dustGeo = track(new THREE.BufferGeometry())
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
  const dotCanvas = document.createElement('canvas')
  dotCanvas.width = dotCanvas.height = 32
  {
    const g = dotCanvas.getContext('2d')!
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32)
  }
  const dustMat = track(new THREE.PointsMaterial({ color: '#ffd9a0', size: 0.03, map: track(new THREE.CanvasTexture(dotCanvas)), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }))
  const dust = new THREE.Points(dustGeo, dustMat)
  scene.add(dust)
  const dustBase = dustPos.slice()

  const tmpV = new THREE.Vector3()
  let lampBase = 95
  function update(dt: number, t: number, focus: number, zoomed: boolean) {
    windowMat.uniforms.uTime.value = t
    steamMat.uniforms.uTime.value = t
    for (let i = 0; i < DUST; i++) {
      const s = dustSeed[i]
      dustPos[i * 3] = dustBase[i * 3] + Math.sin(t * 0.21 + s) * 0.18
      dustPos[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(t * 0.13 + s * 1.7) * 0.22
      dustPos[i * 3 + 2] = dustBase[i * 3 + 2] + Math.cos(t * 0.17 + s * 0.6) * 0.18
    }
    dustGeo.attributes.position.needsUpdate = true
    glow.intensity = 3.2 + Math.sin(t * 1.3) * 0.15
    lamp.intensity = lampBase + Math.sin(t * 7.3) * 0.8 + Math.sin(t * 2.1) * 1.4
    const fi = items[focus]
    if (fi) {
      fi.pick.getWorldPosition(attnTarget)
      attnTarget.y += fi.flat ? 0.75 : 0.2
      attnTarget.z += fi.flat ? 0.2 : 1.0
      attention.position.lerp(attnTarget, Math.min(1, dt * 5))
      attention.intensity += ((zoomed ? 1.2 : 4.2 + Math.sin(t * 2.6) * 0.5) - attention.intensity) * Math.min(1, dt * 4)
    }
    dustMat.opacity += ((zoomed ? 0 : 0.6) - dustMat.opacity) * Math.min(1, dt * 5)
    // 選ばれた物は、気づいたように少し持ち上がる
    items.forEach((it, i) => {
      it.lift.target = i === focus && !zoomed ? 1 : 0
      const l = it.lift.step(dt)
      if (it.shade) it.shade.opacity += ((zoomed && i === focus ? 0.35 : 1) - it.shade.opacity) * Math.min(1, dt * 4)
      if (it.flat) {
        it.group.position.copy(it.basePos).add(tmpV.set(0, l * 0.09, 0))
        it.group.rotation.set(it.baseRot.x + l * 0.07, it.baseRot.y + l * 0.03, it.baseRot.z)
      } else {
        const s = 1 + l * 0.022
        it.group.scale.setScalar(s)
      }
    })
  }

  // 置き場所は 2 通り: 横長 (机を広く見渡す) と縦持ち (同じ物を縦に積む)
  type Place = [number, number, number, number]
  const WIDE: Record<string, Place> = {
    board: [-2.72, 2.82, -1.9, 0], monitor: [0, DESK_Y, -0.95, 0], phone: [2.12, DESK_Y, 0.02, -0.34], notebook: [-1.62, DESK_Y, 0.98, 0.15], postcard: [1.22, DESK_Y, 1.0, -0.17],
    window: [3.05, 3.05, -1.93, 0], mug: [-2.55, DESK_Y, 0.05, 0], keyboard: [0.3, DESK_Y, 0.1, 0], pencil: [-0.2, DESK_Y + 0.022, 1.45, 0.5], plant: [-3.75, DESK_Y, -1.0, 0],
  }
  // 縦持ち: 幅 3 ほどの中に、奥から手前へ 4 段に積む (壁のボード / モニター / キーボードとスマホ / ノート / はがき)。机は手前へ延ばす
  const TALL: Record<string, Place> = {
    board: [-0.42, 3.95, -1.9, 0], monitor: [0, DESK_Y, -0.95, 0], phone: [1.14, DESK_Y, 0.9, -0.22], notebook: [-0.5, DESK_Y, 1.5, 0.06], postcard: [0.72, DESK_Y, 2.68, -0.12],
    window: [1.9, 4.3, -1.93, 0], mug: [-1.22, DESK_Y, 2.98, 0], keyboard: [-0.62, DESK_Y, 0.3, 0], pencil: [1.08, DESK_Y + 0.022, 1.95, 1.42], plant: [-1.5, DESK_Y, -1.45, 0],
  }
  let portraitNow = false
  function setPortrait(portrait: boolean) {
    if (portrait === portraitNow) return
    portraitNow = portrait
    const P = portrait ? TALL : WIDE
    for (const it of items) {
      const [x, y, z, ry] = P[it.id]
      it.group.position.set(x, y, z)
      it.group.rotation.set(0, ry, 0)
      it.basePos.set(x, y, z)
      it.baseRot.set(0, ry, 0)
    }
    for (const name of ['window', 'mug', 'keyboard', 'plant']) {
      const o = scene.getObjectByName(name)
      if (o) { const [x, y, z] = P[name]; o.position.set(x, y, z) }
    }
    const pencil = scene.getObjectByName('pencil')
    if (pencil) { const [x, y, z, ry] = P.pencil; pencil.position.set(x, y, z); pencil.rotation.set(0, ry, Math.PI / 2) }
    const d = scene.getObjectByName('desk'), f = scene.getObjectByName('deskFront'), lg = scene.getObjectByName('lamp')
    if (d) { d.scale.z = portrait ? 1.42 : 1; d.position.z = portrait ? 0.82 : 0 }
    if (f) f.position.z = portrait ? 3.58 : 1.9
    if (lg) lg.position.set(portrait ? -0.22 : 0, 0, portrait ? 0.25 : 0)
    lamp.position.set(portrait ? 1.5 : 1.72, 2.62, portrait ? -0.27 : -0.52)
    lamp.target.position.set(portrait ? 0.1 : 0.55, DESK_Y, portrait ? 1.7 : 0.6)
    lamp.angle = portrait ? 0.95 : 0.82
    lamp.intensity = portrait ? 120 : 95
    lampBase = portrait ? 120 : 95
  }

  function dispose() {
    for (const d of disposables) d.dispose()
    for (const it of items) it.el.remove()
  }

  return { scene, items, update, setPortrait, dispose }
}
