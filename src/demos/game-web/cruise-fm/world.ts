// 街と車。建物・道路・空は自作のシェーダーで、局ごとの色 (空・霧・日ざし・窓の灯り) を共有の uniform で受け取る。
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Palette } from './data'
import { Spring } from '../_shared/util'

export const P = 80 // 交差点から交差点まで (m)
const ROAD = 7, WALK = 10.5, R_TURN = 10, STEP = 2
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }

/** 道順。碁盤の目の道を、ときどき曲がりながら先へ先へと伸びていく。2 m ごとの点の列で持つ */
export class Route {
  pts: number[] = [] // x, z, x, z, …
  base = 0
  private i = 0; private j = 0; private d = 1; private n = 0
  private static DX = [1, 0, -1, 0]; private static DZ = [0, 1, 0, -1]
  get end() { return this.base + (this.pts.length / 2 - 1) * STEP }
  extend(to: number) { while (this.end < to) this.block() }
  private block() {
    const dx = Route.DX[this.d], dz = Route.DZ[this.d]
    const ax = this.i * P, az = this.j * P
    for (let k = 0; k < (P - 2 * R_TURN) / STEP; k++) { const t = R_TURN + k * STEP; this.pts.push(ax + dx * t, az + dz * t) }
    this.i += dx; this.j += dz; this.n++
    const r = hash(this.n, 7.3)
    const turn = this.n < 2 ? 0 : r < 0.56 ? 0 : r < 0.78 ? 1 : -1
    const bx = this.i * P, bz = this.j * P
    if (!turn) { for (let k = 0; k < (2 * R_TURN) / STEP; k++) { const t = -R_TURN + k * STEP; this.pts.push(bx + dx * t, bz + dz * t) } return }
    const nd = (this.d + turn + 4) % 4, ex = Route.DX[nd], ez = Route.DZ[nd]
    const cx = bx - dx * R_TURN + ex * R_TURN, cz = bz - dz * R_TURN + ez * R_TURN
    for (let k = 0; k < 8; k++) { const th = (k / 8) * Math.PI / 2; this.pts.push(cx + R_TURN * (-ex * Math.cos(th) + dx * Math.sin(th)), cz + R_TURN * (-ez * Math.cos(th) + dz * Math.sin(th))) }
    this.d = nd
  }
  trim(s: number) { const n = Math.floor((s - 700 - this.base) / STEP); if (n > 200) { this.pts.splice(0, n * 2); this.base += n * STEP } }
  at(s: number, out: { x: number; z: number }) {
    const f = Math.max(0, Math.min(this.pts.length / 2 - 1.001, (s - this.base) / STEP)), k = Math.floor(f), t = f - k
    out.x = this.pts[k * 2] + (this.pts[k * 2 + 2] - this.pts[k * 2]) * t; out.z = this.pts[k * 2 + 1] + (this.pts[k * 2 + 3] - this.pts[k * 2 + 1]) * t
    return out
  }
}

const FOG = `uniform vec3 uFog; uniform float uFogD;
vec3 fogged(vec3 c, float d){ return mix(c, uFog, clamp(1. - exp(-uFogD * uFogD * d * d), 0., 1.)); }`

export function createWorld(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;image-rendering:pixelated'
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const fog = new THREE.FogExp2(0xf0895a, 0.004)
  scene.fog = fog
  const camera = new THREE.PerspectiveCamera(58, 1.6, 0.5, 1400)
  const disposables: { dispose: () => void }[] = []
  const keep = <T extends { dispose: () => void }>(o: T) => { disposables.push(o); return o }

  const U = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogD: { value: 0.004 },
    uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uWin: { value: new THREE.Color() }, uLit: { value: 0.3 }, uGround: { value: new THREE.Color() }, uTime: { value: 0 }, uAcc: { value: new THREE.Color() },
  }
  const hemi = new THREE.HemisphereLight(0xffffff, 0x554455, 2.2), sun = new THREE.DirectionalLight(0xffffff, 2.6)
  scene.add(hemi, sun)

  // ---- 空 ----
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(1200, 24, 12)), keep(new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 uSkyTop, uSkyHor, uSun, uSunDir, uFog;
      void main(){ vec3 d = normalize(vDir); float t = clamp(d.y * 1.5 + .04, 0., 1.);
        vec3 c = mix(uSkyHor, uSkyTop, pow(t, .62)); c = mix(uFog, c, smoothstep(-.02, .12, d.y));
        float s = max(dot(d, normalize(vec3(uSunDir.x, max(uSunDir.y, .1), uSunDir.z))), 0.);
        c += uSun * (smoothstep(.9965, .9975, s) * 1.2 + pow(s, 60.) * .45 + pow(s, 7.) * .22);
        gl_FragColor = vec4(c, 1.); }`,
  })))
  sky.frustumCulled = false; sky.renderOrder = -10
  scene.add(sky)

  // ---- 地面と道路 (世界の座標から模様を作るので、板は車に付いて動く) ----
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2)), keep(new THREE.ShaderMaterial({
    uniforms: U, fog: false,
    vertexShader: `varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vW; varying float vD; uniform vec3 uGround, uSun, uAmb, uSunDir, uSkyHor; ${FOG}
      void main(){ vec2 p = vW.xz; vec2 g = abs(mod(p + ${P / 2}., ${P}.) - ${P / 2}.);
        float dr = min(g.x, g.y);
        float road = 1. - smoothstep(${ROAD}. - .2, ${ROAD}. + .2, dr), walk = 1. - smoothstep(${WALK} - .2, ${WALK} + .2, dr);
        float grain = fract(sin(dot(floor(p * 1.5), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 col = mix(uGround * 1.15, uGround * 1.9, walk); col = mix(col, uGround * (.82 + grain * .08), road);
        float near = exp(-vD * .011);
        float cz = (1. - smoothstep(.14, .3, g.x)) * step(${ROAD + 3}., g.y) * step(.45, fract(p.y / 8.));
        float cx = (1. - smoothstep(.14, .3, g.y)) * step(${ROAD + 3}., g.x) * step(.45, fract(p.x / 8.));
        col = mix(col, vec3(1., .8, .2), max(cz, cx) * near * road);
        float zx = step(g.x, ${ROAD - 0.6}) * step(${ROAD + 0.8}, g.y) * step(g.y, ${ROAD + 3.4}) * step(.5, fract(p.x / 1.4));
        float zz = step(g.y, ${ROAD - 0.6}) * step(${ROAD + 0.8}, g.x) * step(g.x, ${ROAD + 3.4}) * step(.5, fract(p.y / 1.4));
        col = mix(col, vec3(.92), max(zx, zz) * near * .85);
        float curb = smoothstep(${ROAD}. + .1, ${ROAD}. + .3, dr) * (1. - smoothstep(${ROAD}. + .5, ${ROAD}. + .7, dr));
        col = mix(col, uGround * 2.6, curb * near);
        col *= uAmb * 1.5 + uSun * (.5 + max(uSunDir.y, 0.) * .7);
        col += uSkyHor * road * .1 * (1. - near);
        gl_FragColor = vec4(fogged(col, vD), 1.); }`,
  })))
  ground.frustumCulled = false
  scene.add(ground)

  // ---- 建物 (箱を使い回す。窓は壁の世界座標から描く) ----
  const BW = 7, NB = BW * BW * 4
  const bMat = keep(new THREE.ShaderMaterial({
    uniforms: U, fog: false,
    vertexShader: `varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vSeed; varying float vD;
      void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.); vW = w.xyz; vN = normal; vC = instanceColor;
        vSeed = floor(fract(sin(dot(vec2(m[3][0], m[3][2]), vec2(12.9898, 78.233))) * 43758.5453) * 64.) + .5;
        vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vSeed; varying float vD;
      uniform vec3 uSunDir, uSun, uAmb, uWin, uSkyTop, uSkyHor; uniform float uLit; ${FOG}
      void main(){ vec3 n = normalize(vN); float wall = 1. - step(.5, abs(n.y));
        float u = abs(n.x) > .5 ? vW.z : vW.x;
        vec2 cell = vec2(floor(u / 3.4), floor(vW.y / 3.8)), f = vec2(fract(u / 3.4), fract(vW.y / 3.8));
        float win = step(.16, f.x) * step(f.x, .84) * step(.24, f.y) * step(f.y, .78) * wall * step(4.4, vW.y);
        float seed = floor(vSeed); // 補間の誤差で画素ごとに乱数が変わらないよう、整数に丸める
        float r = fract(sin(dot(mod(cell, 97.) + seed, vec2(12.9898, 78.233))) * 43758.5453);
        float nearW = 1. - smoothstep(90., 210., vD); // 遠くの窓は粗い画素でちらつくので、平均の色に溶かす
        float lit = mix(uLit, step(r, uLit), nearW); win = mix(.4 * wall * step(4.4, vW.y), win, nearW);
        vec3 base = vC * (uAmb * 1.15 + uSun * max(dot(n, uSunDir), 0.) * 1.15);
        base *= mix(1., .72, step(.5, n.y)) * (.86 + .14 * smoothstep(0., 30., vW.y));
        vec3 col = mix(base, mix(mix(uSkyHor, uSkyTop, .55) * .5, uWin * 1.3, lit), win);
        float shop = wall * (1. - step(4.4, vW.y)) * step(.6, vW.y);
        float bay = step(.12, fract(u / 6.8 + seed * .13)) * step(fract(u / 6.8 + seed * .13), .88);
        col = mix(col, mix(vec3(.06, .05, .08), uWin, .22 + uLit * .9), shop * bay);
        col = mix(col, vC * .45, wall * step(4.4, vW.y) * step(vW.y, 5.1));
        gl_FragColor = vec4(fogged(col, vD), 1.); }`,
  }))
  const bGeo = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0))
  const buildings = new THREE.InstancedMesh(bGeo, bMat, NB)
  buildings.frustumCulled = false
  const TONES = ['#f2c9a0', '#e8b3a0', '#bfd8c8', '#f3e3b8', '#c9c2d8', '#d9d2c6', '#e9a98a', '#a9c4d6'].map((c) => new THREE.Color(c))
  scene.add(buildings)

  // ---- 椰子 ----
  const blades: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.24, 0.42, 11, 6).translate(0, 5.5, 0)]
  for (let i = 0; i < 9; i++) blades.push(new THREE.BoxGeometry(1.1, 0.14, 5.4).translate(0, 0, 2.7).rotateX(0.42 + (i % 3) * 0.16).rotateY((i / 9) * Math.PI * 2).translate(0, 11, 0))
  const palmGeo = keep(mergeGeometries(blades)!)
  blades.forEach((b) => b.dispose())
  const NP = BW * BW * 4
  const palms = new THREE.InstancedMesh(palmGeo, keep(new THREE.ShaderMaterial({
    uniforms: U, fog: false,
    vertexShader: `varying float vY; varying float vD; uniform float uTime;
      void main(){ vec3 p = position; float top = smoothstep(9., 12., p.y); mat4 m = modelMatrix * instanceMatrix;
        p.x += sin(uTime * 1.3 + m[3][0] * .2 + p.z) * .35 * top; vY = position.y; vec4 mv = viewMatrix * m * vec4(p, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vY; varying float vD; uniform vec3 uSun, uAmb; ${FOG}
      void main(){ vec3 c = mix(vec3(.36, .27, .2), vec3(.12, .34, .2), step(10.4, vY)) * (uAmb * 1.1 + uSun * .7); gl_FragColor = vec4(fogged(c, vD), 1.); }`,
  })), NP)
  palms.frustumCulled = false
  scene.add(palms)

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), eu = new THREE.Euler()
  let lastBi = 1e9, lastBj = 1e9
  function layCity(cx: number, cz: number) {
    const bi0 = Math.floor(cx / P), bj0 = Math.floor(cz / P)
    if (bi0 === lastBi && bj0 === lastBj) return
    lastBi = bi0; lastBj = bj0
    let n = 0, pn = 0
    const half = (BW - 1) / 2
    for (let a = -half; a <= half; a++) for (let b = -half; b <= half; b++) {
      const bi = bi0 + a, bj = bj0 + b, ox = bi * P + P / 2, oz = bj * P + P / 2
      for (let k = 0; k < 4; k++) {
        const h1 = hash(bi * 4 + k, bj * 3.1 + 0.7), h2 = hash(bi + k * 9.3, bj * 7 + 2.2), h3 = hash(bi * 2.7 + 1, bj + k * 5.5)
        const lx = ox + (k % 2 ? 15 : -15), lz = oz + (k > 1 ? 15 : -15)
        const empty = h1 < 0.2
        const w = 20 + h2 * 7, d = 20 + h3 * 7, h = empty ? 0.01 : 6 + Math.pow(h1, 2.8) * 64
        m4.compose(v3.set(lx, 0, lz), q.identity(), sc.set(w, h, d))
        buildings.setMatrixAt(n, m4)
        buildings.setColorAt(n, TONES[Math.floor(h2 * TONES.length)])
        n++
      }
      const spots = [[bi * P + 9, bj * P + 26], [bi * P + 9, bj * P + 58], [bi * P + 30, bj * P + 9], [bi * P + 62, bj * P + 9]]
      for (let k = 0; k < 4; k++) {
        const h = hash(bi * 1.7 + k, bj * 2.3 + k * 4.1), s = h < 0.25 ? 0.001 : 0.8 + h * 0.5
        m4.compose(v3.set(spots[k][0], 0, spots[k][1]), q.setFromEuler(eu.set((h - 0.5) * 0.16, h * 6, (hash(k, bi + bj) - 0.5) * 0.16)), sc.set(s, s, s))
        palms.setMatrixAt(pn++, m4)
      }
    }
    buildings.instanceMatrix.needsUpdate = true; palms.instanceMatrix.needsUpdate = true
    if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true
  }

  // ---- 車 ----
  const car = new THREE.Group(), body = new THREE.Group()
  const paint = keep(new THREE.MeshPhongMaterial({ color: 0x7a2cf0, emissive: 0x1a0640, shininess: 110, specular: 0xffffff }))
  const chrome = keep(new THREE.MeshPhongMaterial({ color: 0xd8dde4, shininess: 160, specular: 0xffffff }))
  const glass = keep(new THREE.MeshPhongMaterial({ color: 0x14141c, shininess: 200, specular: 0x99aacc }))
  const tire = keep(new THREE.MeshPhongMaterial({ color: 0x121214, shininess: 10 }))
  const white = keep(new THREE.MeshPhongMaterial({ color: 0xf2efe6 }))
  const tail = keep(new THREE.MeshBasicMaterial({ color: 0x8a0f12, fog: false })), head = keep(new THREE.MeshBasicMaterial({ color: 0xfff2c0, fog: false }))
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = body) => { const me = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), m); me.position.set(x, y, z); parent.add(me); return me }
  box(1.96, 0.5, 4.9, paint, 0, 0.66, 0)
  box(1.98, 0.07, 4.5, white, 0, 0.6, 0)
  box(1.7, 0.42, 2.05, glass, 0, 1.12, -0.35)
  box(1.74, 0.09, 1.86, paint, 0, 1.37, -0.35)
  box(2.04, 0.16, 0.2, chrome, 0, 0.47, 2.48); box(2.04, 0.16, 0.2, chrome, 0, 0.47, -2.48)
  box(1.2, 0.2, 0.06, chrome, 0, 0.72, 2.46)
  box(0.34, 0.2, 0.07, head, -0.76, 0.72, 2.46); box(0.34, 0.2, 0.07, head, 0.76, 0.72, 2.46)
  box(0.56, 0.17, 0.07, tail, -0.64, 0.74, -2.46); box(0.56, 0.17, 0.07, tail, 0.64, 0.74, -2.46)
  const wheelGeo = keep(new THREE.CylinderGeometry(0.37, 0.37, 0.27, 16).rotateZ(Math.PI / 2)), wallGeo = keep(new THREE.CylinderGeometry(0.29, 0.29, 0.29, 16).rotateZ(Math.PI / 2)), hubGeo = keep(new THREE.BoxGeometry(0.31, 0.34, 0.1))
  const wheels: THREE.Group[] = []
  for (const [x, z] of [[-0.93, 1.5], [0.93, 1.5], [-0.93, -1.5], [0.93, -1.5]]) {
    const g = new THREE.Group(), spin = new THREE.Group()
    spin.add(new THREE.Mesh(wheelGeo, tire), new THREE.Mesh(wallGeo, white), new THREE.Mesh(hubGeo, chrome))
    g.add(spin); g.position.set(x, 0.37, z); car.add(g); wheels.push(g)
  }
  car.add(body)
  const blob = (inner: string, outer: string) => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, inner); g.addColorStop(1, outer); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return keep(new THREE.CanvasTexture(c)) }
  const shadow = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.4, 6.6).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({ map: blob('rgba(0,0,0,.75)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false, fog: false })))
  shadow.position.y = 0.04; car.add(shadow)
  const glowMat = keep(new THREE.MeshBasicMaterial({ map: blob('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
  const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(5.4, 8.6).rotateX(-Math.PI / 2)), glowMat)
  glow.position.y = 0.06; car.add(glow)
  scene.add(car)

  // ---- 曲の境目: 道の上で回る大きなレコード ----
  const recTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!; x.fillStyle = '#0c0c10'; x.beginPath(); x.arc(128, 128, 127, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.16)'; for (let r = 52; r < 124; r += 5) { x.lineWidth = r % 15 === 2 ? 2 : 1; x.beginPath(); x.arc(128, 128, r, 0, 7); x.stroke() } x.fillStyle = '#fff'; x.beginPath(); x.arc(128, 128, 44, 0, 7); x.fill(); x.fillStyle = '#0c0c10'; x.fillRect(96, 112, 64, 9); x.fillRect(96, 132, 40, 6); x.beginPath(); x.arc(128, 128, 6, 0, 7); x.fill(); return keep(new THREE.CanvasTexture(c)) })()
  const discGeo = keep(new THREE.CircleGeometry(5.4, 40)), beamGeo = keep(new THREE.CylinderGeometry(3.6, 3.6, 16, 24, 1, true).translate(0, 8, 0))
  const beamMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false }))
  const markers = [0, 1, 2].map(() => {
    const g = new THREE.Group()
    const mat = keep(new THREE.MeshBasicMaterial({ map: recTex, side: THREE.DoubleSide, transparent: true, fog: true }))
    const disc = new THREE.Mesh(discGeo, mat)
    disc.position.y = 7.2
    g.add(disc, new THREE.Mesh(beamGeo, beamMat)); scene.add(g)
    return { g, disc, mat, pop: new Spring(1, 1, 180, 9), s: -1 }
  })

  const route = new Route()
  route.extend(900)
  const pal = { cur: null as Palette | null }
  const cT = new THREE.Color()
  const heave = new Spring(0, 0, 90, 7), pitch = new Spring(0, 0, 70, 6), roll = new Spring(0, 0, 60, 7)
  const pose = { x: 0, z: 0, yaw: 0 }
  const pA = { x: 0, z: 0 }, pB = { x: 0, z: 0 }
  let camYaw = 0, started = false, spin = 0, lastYaw = 0, W = 1, H = 1

  return {
    route, pose, camera, markers,
    setSize(w: number, h: number) {
      W = w; H = h
      // 2000 年代の据え置き機くらいの粗さで描いて、そのまま拡大する
      renderer.setPixelRatio(Math.min(1.25, Math.max(0.45, 560 / h)))
      renderer.setSize(w, h, false)
      camera.aspect = w / h; camera.updateProjectionMatrix()
    },
    hop(v: number, p = 0) { heave.v += v; pitch.v += p },
    /** 毎フレーム。s = 道順の上の位置、speed・accel = 車の動き、marks = 次の曲の境目 (道順の上の位置) */
    update(dt: number, t: number, o: { s: number; speed: number; accel: number; pal: Palette; accent: string; marks: number[]; braking: boolean; rm: boolean; orbit: number }) {
      route.extend(o.s + 1200); route.trim(o.s)
      route.at(o.s - 1.5, pA); route.at(o.s + 1.5, pB)
      const yaw = Math.atan2(pB.x - pA.x, pB.z - pA.z)
      const cx = (pA.x + pB.x) / 2 + Math.cos(yaw) * 2.7, cz = (pA.z + pB.z) / 2 - Math.sin(yaw) * 2.7
      pose.x = cx; pose.z = cz; pose.yaw = yaw
      if (!started) { started = true; camYaw = yaw; lastYaw = yaw }
      let dy = yaw - lastYaw; if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2
      lastYaw = yaw

      // 色: 局の色へ寄っていく
      const k = o.rm || !pal.cur ? 1 : 1 - Math.exp(-dt * 3.2)
      pal.cur = o.pal
      const to = (u: { value: THREE.Color }, hex: string) => u.value.lerp(cT.set(hex), k)
      to(U.uSun, o.pal.sun); to(U.uAmb, o.pal.amb); to(U.uFog, o.pal.fog); to(U.uSkyTop, o.pal.skyTop); to(U.uSkyHor, o.pal.skyHor); to(U.uWin, o.pal.win); to(U.uGround, o.pal.ground); to(U.uAcc, o.accent)
      U.uFogD.value += (o.pal.fogD - U.uFogD.value) * k; U.uLit.value += (o.pal.lit - U.uLit.value) * k
      U.uSunDir.value.lerp(v3.set(...o.pal.sunDir).normalize(), k).normalize()
      U.uTime.value = o.rm ? 0 : t
      fog.color.copy(U.uFog.value); fog.density = U.uFogD.value
      sun.color.copy(U.uSun.value); sun.position.copy(U.uSunDir.value).multiplyScalar(50).add(v3.set(cx, 0, cz)); sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld()
      hemi.color.copy(U.uSkyHor.value); hemi.groundColor.copy(U.uAmb.value)
      glowMat.color.copy(U.uAcc.value); glowMat.opacity = 0.5 + U.uLit.value * 0.5
      beamMat.color.copy(U.uAcc.value)
      tail.color.setHex(o.braking ? 0xff2a22 : 0x8a0f12)

      // 車: 加速でしゃがみ、ブレーキで前のめり、曲がると傾く
      pitch.target = o.rm ? 0 : THREE.MathUtils.clamp(-o.accel * 0.006, -0.09, 0.09)
      roll.target = o.rm ? 0 : THREE.MathUtils.clamp((dy / Math.max(dt, 0.001)) * o.speed * 0.004, -0.09, 0.09)
      heave.step(dt); pitch.step(dt); roll.step(dt)
      car.position.set(cx, 0, cz); car.rotation.y = yaw
      body.position.y = Math.max(-0.12, heave.x) + (o.rm ? 0 : Math.sin(t * 9) * 0.006 * Math.min(1, Math.abs(o.speed) / 8))
      body.rotation.set(pitch.x, 0, roll.x)
      spin += (o.speed * dt) / 0.37
      wheels.forEach((w, i) => { w.children[0].rotation.x = spin; w.rotation.y = i < 2 ? THREE.MathUtils.clamp(dy / Math.max(dt, 0.001) * 0.5, -0.5, 0.5) : 0 })

      layCity(cx, cz)
      ground.position.set(Math.round(cx / P) * P, 0, Math.round(cz / P) * P)

      // 曲の境目のレコード
      markers.forEach((m, i) => {
        const ms = o.marks[i]
        if (ms == null) { m.g.visible = false; return }
        if (m.s !== ms) { m.s = ms; m.pop.snap(0.01); m.pop.target = 1 }
        route.at(ms, pA); route.at(ms + 2, pB)
        const my = Math.atan2(pB.x - pA.x, pB.z - pA.z)
        m.g.visible = true; m.g.position.set(pA.x + Math.cos(my) * 2.7, 0, pA.z - Math.sin(my) * 2.7); m.g.rotation.y = my
        const sp = m.pop.step(dt)
        m.disc.scale.setScalar(Math.max(0.01, sp)); m.disc.rotation.set(-0.35, 0, o.rm ? 0 : t * 2.2)
        m.g.children[1].scale.set(sp, 1, sp)
      })

      // カメラ: 車の後ろをばねで追う。速いほど引いて視野が広がる
      const portrait = W < H
      let cd = yaw - camYaw; if (cd > Math.PI) cd -= Math.PI * 2; else if (cd < -Math.PI) cd += Math.PI * 2
      camYaw += cd * (o.rm ? 1 : 1 - Math.exp(-dt * 3.4)) + o.orbit * dt
      const fast = THREE.MathUtils.clamp((Math.abs(o.speed) - 15) / 60, 0, 1)
      const D = (portrait ? 10.5 : 9.4) + fast * 2.5, Hh = (portrait ? 5.6 : 3.9) + fast * 0.6
      const back = o.speed < -1 && !o.orbit ? -0.35 : 0
      camera.position.set(cx - Math.sin(camYaw + back) * D, Hh, cz - Math.cos(camYaw + back) * D)
      if (!o.rm && fast > 0.2) { camera.position.x += (Math.random() - 0.5) * fast * 0.12; camera.position.y += (Math.random() - 0.5) * fast * 0.1 }
      camera.lookAt(cx + Math.sin(yaw) * 6, portrait ? 0.4 : 2.3, cz + Math.cos(yaw) * 6)
      const fov = (portrait ? 74 : 58) + fast * 16
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * (o.rm ? 1 : Math.min(1, dt * 5)); camera.updateProjectionMatrix() }
      sky.position.copy(camera.position)
      renderer.render(scene, camera)
    },
    dispose() {
      disposables.forEach((d) => d.dispose())
      buildings.dispose(); palms.dispose()
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}
export type World = ReturnType<typeof createWorld>
