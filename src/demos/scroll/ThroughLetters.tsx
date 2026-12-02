import { useEffect, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import * as THREE from 'three'
import { FontLoader } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import { useGoogleFonts } from '../_shared/fonts'
// three.js 付属の typeface フォント(ローカル同梱・CDN不要)
import fontUrl from '../scene/fonts/helvetiker_bold.typeface.json?url'

/**
 * Through the Letters:霧の彫刻庭に立つ巨大な石膏の文字「NOA HARTWELL」の中をカメラが歩く。
 * - カメラの位置と注視点はそれぞれ CatmullRom 曲線。曲線上の一部の制御点が「停留所」で、各セクションに対応する
 * - スクロール位置 → 停留所の区間 → 区間内の進み(前後20%は止まる・smootherstep)→ 曲線上のパラメータ
 * - 目標値へは指数減衰で追いかけ、動いている間だけ描画(影は一度だけ焼く)
 * - スクロールは内側のコンテナの scrollTop だけを読む。狭い/低いカードではパネルが流れる配置に切り替わる
 */

const CSS = `
.tl-root{--stone:#e4dfd6;--sheet:#f4f1eb;--ink:#1c1b19;--mute:#5f5b55;--acc:#b8432b;--rule:rgba(28,27,25,.16);--ease:cubic-bezier(.22,.61,.36,1);
  position:relative;overflow:hidden;width:100%;height:100%;container-type:size;container-name:tl;background:var(--stone);color:var(--ink);
  font:400 16px/1.65 "Archivo",system-ui,sans-serif;-webkit-font-smoothing:antialiased;text-align:left}
.tl-root *{box-sizing:border-box;margin:0;padding:0}
.tl-root a{color:inherit}
.tl-root ::selection{background:var(--ink);color:var(--sheet)}
.tl-root .tl-scene{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:0;opacity:0;transition:opacity 1.6s var(--ease)}
.tl-root .tl-scene.on{opacity:1}
.tl-root .tl-scroll{position:absolute;inset:0;z-index:1;overflow-y:auto;overflow-x:hidden;scroll-behavior:smooth;outline:none}
.tl-root.tl-reduce .tl-scroll{scroll-behavior:auto}

.tl-root .top{position:absolute;top:0;left:0;right:0;z-index:5;display:flex;justify-content:space-between;align-items:center;padding:26px clamp(16px,4cqw,52px);pointer-events:none}
.tl-root .top>*{pointer-events:auto}
.tl-root .logo{font:800 22px/1 "Archivo";letter-spacing:-.02em;text-decoration:none;display:flex;align-items:baseline}
.tl-root .logo i{display:inline-block;width:.2em;height:.2em;border-radius:50%;background:var(--acc);margin-left:.08em}
.tl-root .top nav{display:flex;gap:28px}
.tl-root .top nav a{font:600 11px/1 "Archivo";letter-spacing:.2em;text-decoration:none;color:var(--ink);padding:10px 0;position:relative}
.tl-root .top nav a::after{content:"";position:absolute;left:0;right:0;bottom:4px;height:1px;background:currentColor;transform:scaleX(0);transform-origin:left;transition:transform .5s var(--ease)}
.tl-root .top nav a:hover::after,.tl-root .top nav a:focus-visible::after{transform:scaleX(1)}

.tl-root main{position:relative;z-index:1}

.tl-root .hero{height:100cqh;position:relative;display:flex;flex-direction:column;justify-content:flex-end;padding:0 clamp(16px,4cqw,52px) clamp(28px,5cqh,56px)}
.tl-root .hero-grid{display:grid;grid-template-columns:1fr minmax(0,430px);gap:24px 64px;align-items:end;border-top:1px solid var(--rule);padding-top:22px}
.tl-root .hero h1{font:400 clamp(40px,4.6cqw,64px)/.95 "Instrument Serif",serif;letter-spacing:-.01em}
.tl-root .role{font:600 11px/1.5 "Archivo";letter-spacing:.24em;color:var(--acc);margin-top:14px}
.tl-root .lead{font:400 clamp(17px,1.5cqw,19px)/1.55 "Archivo";color:#34322e}
.tl-root .cta{display:flex;gap:10px;flex-wrap:wrap;margin-top:22px}
.tl-root .btn{display:inline-flex;align-items:center;min-height:46px;padding:0 22px;font:600 13px/1 "Archivo";letter-spacing:.06em;text-decoration:none;border:1px solid var(--ink);transition:background .35s var(--ease),color .35s var(--ease)}
.tl-root .btn.solid{background:var(--ink);color:var(--sheet)}
.tl-root .btn:hover{background:var(--ink);color:var(--sheet)}
.tl-root .btn.solid:hover{background:transparent;color:var(--ink)}
.tl-root .cue{position:absolute;left:50%;bottom:clamp(150px,22cqh,230px);transform:translateX(-50%);font:600 10px/1 "Archivo";letter-spacing:.3em;color:var(--mute);display:flex;flex-direction:column;align-items:center;gap:12px}
.tl-root .cue::after{content:"";width:1px;height:36px;background:linear-gradient(var(--mute),transparent)}
.tl-root .fallback-word{display:none}

.tl-root .stop{position:relative;height:240cqh}
.tl-root .frame{position:sticky;top:0;height:100cqh;display:flex;align-items:center;padding:0 clamp(16px,5cqw,72px)}
.tl-root .stop[data-side="right"] .frame{justify-content:flex-end}
.tl-root .panel{width:min(500px,42cqw);background:var(--sheet);padding:38px 42px 40px;box-shadow:0 1px 0 rgba(0,0,0,.04),0 30px 60px -40px rgba(40,30,20,.35);
  opacity:var(--vis,1);transform:translateY(calc((1 - var(--vis,1)) * 22px));will-change:opacity,transform}
.tl-root .label{display:flex;align-items:baseline;gap:14px;font:600 11px/1 "Archivo";letter-spacing:.24em;padding-bottom:16px;border-bottom:1px solid var(--rule);margin-bottom:26px}
.tl-root .label .n{font:400 italic 22px/1 "Instrument Serif";letter-spacing:0;color:var(--acc)}
.tl-root .label h2{font:inherit}

.tl-root .svc{list-style:none;display:grid;gap:22px}
.tl-root .svc li{display:grid;grid-template-columns:38px 1fr}
.tl-root .svc .k{font:400 italic 20px/1.3 "Instrument Serif";color:var(--acc)}
.tl-root .svc h3{font:400 30px/1.05 "Instrument Serif";letter-spacing:-.005em}
.tl-root .svc p{grid-column:2;color:var(--mute);font-size:15px;margin-top:6px}

.tl-root .how{display:grid;grid-template-columns:1fr 1fr;gap:26px 30px}
.tl-root .how h3{font:400 24px/1.1 "Instrument Serif";margin-bottom:6px}
.tl-root .how p{color:var(--mute);font-size:15px}

.tl-root .about>p{font:400 24px/1.3 "Instrument Serif";letter-spacing:-.003em}
.tl-root .about ul{list-style:none;margin-top:20px}
.tl-root .about li{display:grid;grid-template-columns:22px 1fr;padding:9px 0;border-top:1px solid var(--rule);font-size:14.5px;color:#3a3833}
.tl-root .about li::before{content:"";width:9px;height:1px;background:var(--acc);margin-top:.8em}

.tl-root .stop.contact .panel{background:var(--ink);color:var(--sheet);width:min(560px,46cqw)}
.tl-root .contact .label{border-color:rgba(244,241,235,.18)}
.tl-root .contact .label h2{color:#bdb7ad}
.tl-root .big{font:400 clamp(30px,3cqw,42px)/1.1 "Instrument Serif";letter-spacing:-.01em}
.tl-root .links{margin-top:30px;display:grid;gap:2px}
.tl-root .links div{display:grid;grid-template-columns:96px 1fr;align-items:center;min-height:44px;border-top:1px solid rgba(244,241,235,.14)}
.tl-root .links span{font:600 10px/1 "Archivo";letter-spacing:.22em;color:#9d978c}
.tl-root .links a{font:500 15px/1.4 "Archivo";text-decoration:none;justify-self:start;background:linear-gradient(var(--acc),var(--acc)) 0 100%/0 1px no-repeat;transition:background-size .5s var(--ease)}
.tl-root .links a:hover,.tl-root .links a:focus-visible{background-size:100% 1px}
.tl-root .stop.contact{height:200cqh}
.tl-root .stop.contact .frame{align-items:flex-end;padding-bottom:7cqh}
.tl-root footer{position:relative;z-index:1;padding:0 clamp(16px,4cqw,52px) 32px;font:500 12px "Archivo";letter-spacing:.06em;color:var(--mute)}

.tl-root a:focus-visible{outline:2px solid var(--acc);outline-offset:3px}

/* narrow or short card: panels scroll in the flow over the scene */
@container tl (max-width:640px) or (max-height:620px){
  .tl-root .top{padding:18px 16px}
  .tl-root .top nav{gap:18px}
  .tl-root .stop,.tl-root .stop.contact{height:auto}
  .tl-root .frame{position:static;height:auto;display:block;padding:78cqh 16px 38cqh}
  .tl-root .stop.contact .frame{padding-bottom:22cqh}
  .tl-root .panel,.tl-root .stop.contact .panel{width:100%;max-width:560px;margin:0 auto;padding:28px 22px 30px;--vis:1}
  .tl-root .hero-grid{grid-template-columns:1fr;gap:18px}
  .tl-root .how{grid-template-columns:1fr;gap:20px}
  .tl-root .svc h3{font-size:27px}
  .tl-root .about>p{font-size:22px}
  .tl-root .links div{grid-template-columns:84px 1fr}
  .tl-root .links a{font-size:14px;word-break:break-all}
  .tl-root .cue{display:none}
}
@container tl (max-width:420px){ .tl-root .top nav a:first-child{display:none} }

/* no WebGL */
.tl-root.tl-nogl .tl-scene{display:none}
.tl-root.tl-nogl .stop,.tl-root.tl-nogl .stop.contact{height:auto}
.tl-root.tl-nogl .frame{position:static;height:auto;padding:12cqh clamp(16px,5cqw,72px)}
.tl-root.tl-nogl .panel{--vis:1}
.tl-root.tl-nogl .cue{display:none}
.tl-root.tl-nogl .fallback-word{display:block;position:absolute;left:0;right:0;top:50%;transform:translateY(-62%);text-align:center;
  font:800 clamp(48px,11cqw,180px)/.86 "Archivo";letter-spacing:.06em;color:var(--sheet);
  text-shadow:1px 1px 0 #d6d0c5,2px 2px 0 #d0c9bd,3px 3px 0 #cac3b6,4px 4px 0 #c4bdaf,5px 5px 0 #bfb7a9,18px 26px 30px rgba(60,45,30,.18)}
@container tl (max-width:640px){.tl-root.tl-nogl .fallback-word{font-size:clamp(40px,15cqw,110px)}}
`

const prevent = (e: ReactMouseEvent) => e.preventDefault()

export function ThroughLetters() {
  useGoogleFonts('family=Archivo:wght@400;500;600;800&family=Instrument+Serif:ital@0;1')
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const jump = (id: string) => (e: ReactMouseEvent) => {
    e.preventDefault()
    const sc = scrollRef.current
    if (!sc) return
    const el = id ? sc.querySelector<HTMLElement>(`[data-id="${id}"]`) : null
    const y = el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0
    sc.scrollTo({ top: y })
  }

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    const scroller = scrollRef.current
    if (!root || !canvas || !scroller) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncReduce = () => root.classList.toggle('tl-reduce', reduce.matches)
    syncReduce()

    let disposed = false
    let cleanupScene: (() => void) | null = null

    let ok = false
    try {
      const c = document.createElement('canvas')
      ok = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')))
    } catch {
      ok = false
    }
    if (!ok) root.classList.add('tl-nogl')

    const start = async () => {
      const size = () => ({ w: Math.max(1, root.clientWidth), h: Math.max(1, root.clientHeight) })
      const isNarrow = () => {
        const { w, h } = size()
        return w <= 640 || h <= 620
      }
      const s0 = size()
      const mob = Math.min(s0.w, s0.h) < 600 || isNarrow()

      const font = await new FontLoader().loadAsync(fontUrl)
      if (disposed) return

      /* ---------- renderer ---------- */
      const STONE_HEX = '#e9e4db'
      const STONE = new THREE.Color(STONE_HEX)
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mob ? 1.75 : 2))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.02
      renderer.setClearColor(STONE_HEX)
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.VSMShadowMap
      renderer.shadowMap.autoUpdate = false // the court never moves; shadows are baked once

      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1400)

      const disposables: { dispose: () => void }[] = []
      const track = <T extends { dispose: () => void }>(o: T) => (disposables.push(o), o)

      // sky dome and ground share the fog colour so the horizon dissolves
      const dome = new THREE.Mesh(
        track(new THREE.SphereGeometry(420, 24, 12)),
        track(new THREE.MeshBasicMaterial({ color: STONE, side: THREE.BackSide, fog: false })),
      )
      scene.add(dome)
      const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(1200, 1200)), track(new THREE.MeshStandardMaterial({ color: '#ddd7cc', roughness: 1 })))
      ground.rotation.x = -Math.PI / 2
      ground.receiveShadow = true
      scene.add(ground)

      /* ---------- letters ---------- */
      const SIZE = 14
      const DEPTH = 5.2
      const TRACK = 3.0
      const WORDGAP = 9.5
      const mat = track(new THREE.MeshStandardMaterial({ color: '#f1ece3', roughness: 0.82, metalness: 0 }))
      type Letter = { ch: string; x0: number; x1: number; cx: number; top: number }
      const letters: Letter[] = []
      const group = new THREE.Group()
      let x = 0
      for (const ch of 'NOA HARTWELL') {
        if (ch === ' ') {
          x += WORDGAP - TRACK
          continue
        }
        const g = track(
          new TextGeometry(ch, {
            font,
            size: SIZE,
            depth: DEPTH,
            curveSegments: mob ? 6 : 14,
            bevelEnabled: true,
            bevelThickness: 0.22,
            bevelSize: 0.12,
            bevelSegments: mob ? 1 : 3,
          }),
        )
        g.computeBoundingBox()
        const bb = g.boundingBox!
        g.translate(-bb.min.x, 0, -DEPTH / 2)
        const w = bb.max.x - bb.min.x
        const m = new THREE.Mesh(g, mat)
        m.castShadow = m.receiveShadow = true
        m.position.x = x
        group.add(m)
        letters.push({ ch, x0: x, x1: x + w, cx: x + w / 2, top: bb.max.y })
        x += w + TRACK
      }
      const W = x - TRACK
      const off = -W / 2
      group.position.x = off
      for (const l of letters) {
        l.x0 += off
        l.x1 += off
        l.cx += off
      }
      scene.add(group)
      // the original word was ~125 units wide; scale the fog and the far views to the new width
      const K = W / 125
      scene.fog = new THREE.Fog(STONE, 140 * K, 460 * K)

      /* ---------- light: high warm sun from front-left + soft sky fill ---------- */
      scene.add(new THREE.HemisphereLight('#f6f2ea', '#a89f92', 1.55))
      const sun = new THREE.DirectionalLight('#fff1df', 2.5)
      sun.position.set(-62 * K, 50, 44)
      sun.castShadow = true
      sun.shadow.mapSize.set(mob ? 1024 : 2048, mob ? 1024 : 2048)
      Object.assign(sun.shadow.camera, { left: -85 * K, right: 85 * K, top: 60, bottom: -60, near: 10, far: 260 * K })
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.radius = mob ? 6 : 10
      sun.shadow.blurSamples = mob ? 8 : 16
      sun.shadow.bias = -0.0004
      scene.add(sun, sun.target)

      /* ---------- the walk: control points; some of them are stops bound to sections ---------- */
      const V = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c)
      const [N, O, A1, H] = letters
      const CAP = N.top
      const FRONT = DEPTH / 2
      const gapX = (A1.x1 + H.x0) / 2
      const oy = O.top / 2
      let posCurve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0, 0, 1)])
      let lookCurve = posCurve
      let stopIdx: number[] = [0]
      let nPts = 2

      type Pt = { p: THREE.Vector3; l: THREE.Vector3; stop?: 1 }
      function buildPath() {
        const { w, h } = size()
        const aspect = w / h
        const port = aspect < 0.85
        camera.fov = port ? 52 : 34
        const hf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect)
        const heroDist = (W * (port ? 0.5 : 0.56)) / Math.tan(hf)
        // short cards: the hero text takes the lower half, so tilt the first view down to lift the word above it
        const heroDrop = h <= 620 ? heroDist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.55 : 0
        // N stem → the O as a window → through the O, round the back → through the gap between the words → aerial
        const pts: Pt[] = port
          ? [
              { p: V(N.x0 - 60, CAP * 1.5, 40), l: V(N.x0 + 33, -2, 3), stop: 1 },
              { p: V(N.x0 - 8, CAP * 0.4, 22), l: V(N.cx + 4, CAP * 0.55, 0) },
              { p: V(N.x0 - 12, 3.5, FRONT + 40), l: V(N.x0 + 16, -1, -4), stop: 1 },
              { p: V(O.cx - 1, oy, FRONT + 24), l: V(O.cx, oy, 0) },
              { p: V(O.cx, oy, FRONT + 34), l: V(O.cx, -4, 0), stop: 1 },
              { p: V(O.cx, oy, 0), l: V(O.cx + 1, oy - 1, -20) },
              { p: V(A1.cx, 4, -FRONT - 20), l: V(gapX + 10, 2.5, -FRONT - 2) },
              { p: V(gapX, 2.6, -FRONT - 8), l: V(gapX, 2.6, 12) },
              { p: V(gapX - 2, 2.6, FRONT + 16), l: V(H.x1 + 16, -1, -2), stop: 1 },
              { p: V(gapX - 20, 30, 50), l: V(gapX, -6, 4) },
              { p: V(N.x0 - 72 * K, 46 * K, 46 * K), l: V(N.x0 + 21 * K, -14, 9), stop: 1 },
            ]
          : [
              { p: V(0, CAP * 0.5, heroDist), l: V(0, CAP * 0.78 - heroDrop, 0), stop: 1 },
              { p: V(N.x0 - 4, CAP * 0.55, 36), l: V(N.cx + 6, CAP * 0.5, 0) },
              // along the stem of the N: low, close, the word receding to the right
              { p: V(N.x0 - 12, 2.2, FRONT + 15), l: V(N.x0 + 22, CAP * 0.62, -6), stop: 1 },
              { p: V(O.cx - 4, CAP * 0.45, FRONT + 22), l: V(O.cx - 2, oy, 0) },
              // the counter of the O as a window
              { p: V(O.cx - 6.5, oy + 0.4, FRONT + 30), l: V(O.cx - 6.5, oy + 0.4, 0), stop: 1 },
              { p: V(O.cx, oy, 0), l: V(O.cx + 1, oy - 1, -20) },
              // round the back of the A, then out through the gap between the words
              { p: V(A1.cx, 4, -FRONT - 20), l: V(gapX + 10, 2.5, -FRONT - 2) },
              { p: V(gapX, 2.6, -FRONT - 8), l: V(gapX, 2.6, 12) },
              // standing in the gap, the second word receding to the right
              { p: V(gapX - 1, 2.4, FRONT + 3.2), l: V(H.x1 + 20, CAP * 0.62, -3), stop: 1 },
              { p: V(gapX - 6, 34, 60), l: V(0, 0, 10) },
              // calm, high final view with the long shadows
              { p: V(0, 80 * K, 165 * K), l: V(0, 0, 32 * K), stop: 1 },
            ]
        posCurve = new THREE.CatmullRomCurve3(
          pts.map((o) => o.p),
          false,
          'centripetal',
        )
        lookCurve = new THREE.CatmullRomCurve3(
          pts.map((o) => o.l),
          false,
          'centripetal',
        )
        stopIdx = []
        pts.forEach((o, i) => {
          if (o.stop) stopIdx.push(i)
        })
        nPts = pts.length
      }

      /* ---------- scroll -> path position (scroll is only read) ---------- */
      const sections = [...scroller.querySelectorAll<HTMLElement>('[data-stop]')]
      const panels = sections.map((s) => s.querySelector<HTMLElement>('.panel'))
      let stopsY: number[] = []
      function measure() {
        const vh = scroller!.clientHeight
        const base = scroller!.getBoundingClientRect().top - scroller!.scrollTop
        const narrow = isNarrow()
        stopsY = sections.map((s, i) => {
          if (i === 0) return 0
          const r = s.getBoundingClientRect()
          const p = panels[i]
          // narrow: arrive while the panel is still entering, so the view above it is clear
          if (narrow && p) return Math.max(0, p.getBoundingClientRect().top - base - vh * 0.52)
          return Math.max(0, r.top - base + r.height / 2 - vh / 2)
        })
      }
      const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
      const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t)
      const HOLD = 0.2
      function scrollToIdx(y: number) {
        const n = stopsY.length
        if (y <= stopsY[0]) return stopIdx[0]
        for (let i = 0; i < n - 1; i++) {
          if (y < stopsY[i + 1]) {
            const u = smooth(clamp01(((y - stopsY[i]) / (stopsY[i + 1] - stopsY[i]) - HOLD) / (1 - 2 * HOLD)))
            return stopIdx[i] + (stopIdx[i + 1] - stopIdx[i]) * u
          }
        }
        return stopIdx[n - 1]
      }
      function panelFade(y: number) {
        if (isNarrow() || reduce.matches) {
          for (const p of panels) p?.style.removeProperty('--vis')
          return
        }
        for (let i = 1; i < panels.length; i++) {
          const d = y - stopsY[i]
          const span = d < 0 ? stopsY[i] - stopsY[i - 1] : (stopsY[i + 1] ?? Infinity) - stopsY[i]
          const a = Math.abs(d) / span
          const v = 1 - clamp01((a - 0.1) / 0.17)
          panels[i]?.style.setProperty('--vis', (v * v * (3 - 2 * v)).toFixed(3))
        }
      }

      /* ---------- frame loop (only runs while something is moving and the demo is visible) ---------- */
      const P = new THREE.Vector3()
      const L = new THREE.Vector3()
      let cur = 0
      let target = 0
      let last = 0
      let raf = 0
      let needShadow = true
      let inView = true
      function place(idx: number) {
        const t = clamp01(idx / (nPts - 1))
        posCurve.getPoint(t, P)
        lookCurve.getPoint(t, L)
        camera.position.copy(P)
        camera.lookAt(L)
      }
      function render() {
        if (needShadow) {
          renderer.shadowMap.needsUpdate = true
          needShadow = false
        }
        renderer.render(scene, camera)
      }
      function frame() {
        raf = 0
        const now = performance.now()
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
        last = now
        if (reduce.matches) cur = stopIdx[0]
        else cur += (target - cur) * (1 - Math.exp(-dt * 4.2))
        if (Math.abs(target - cur) < 1e-4) cur = target
        place(cur)
        render()
        if (cur !== target && !document.hidden && inView && !reduce.matches) kick()
      }
      function kick() {
        if (!raf && inView && !document.hidden) {
          last = performance.now()
          raf = requestAnimationFrame(frame)
        }
      }
      function onScroll() {
        const y = scroller!.scrollTop
        target = reduce.matches ? stopIdx[0] : scrollToIdx(y)
        panelFade(y)
        kick()
      }
      function onResize() {
        const { w, h } = size()
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        buildPath()
        camera.updateProjectionMatrix()
        measure()
        onScroll()
        if (reduce.matches) {
          place(stopIdx[0])
          render()
        }
      }
      const onReduce = () => {
        syncReduce()
        onScroll()
        place(reduce.matches ? stopIdx[0] : cur)
        render()
      }
      const onVis = () => {
        if (!document.hidden) kick()
      }

      scroller.addEventListener('scroll', onScroll, { passive: true })
      const ro = new ResizeObserver(() => onResize())
      ro.observe(root)
      const io = new IntersectionObserver((entries) => {
        inView = entries.some((e) => e.isIntersecting)
        if (inView) kick()
      })
      io.observe(root)
      document.addEventListener('visibilitychange', onVis)
      reduce.addEventListener?.('change', onReduce)
      let fontsLive = true
      document.fonts?.ready.then(() => {
        if (fontsLive) {
          measure()
          onScroll()
        }
      })

      onResize()
      cur = target // arrive at the current stop on load, no fly-in
      place(cur)
      render()
      canvas.classList.add('on')

      cleanupScene = () => {
        fontsLive = false
        cancelAnimationFrame(raf)
        raf = 0
        scroller.removeEventListener('scroll', onScroll)
        ro.disconnect()
        io.disconnect()
        document.removeEventListener('visibilitychange', onVis)
        reduce.removeEventListener?.('change', onReduce)
        for (const d of disposables) d.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        canvas.classList.remove('on')
        for (const p of panels) p?.style.removeProperty('--vis')
      }
    }

    reduce.addEventListener?.('change', syncReduce)
    if (ok)
      start().catch((err: unknown) => {
        console.warn(err)
        if (!disposed) root.classList.add('tl-nogl')
      })

    return () => {
      disposed = true
      reduce.removeEventListener?.('change', syncReduce)
      cleanupScene?.()
      cleanupScene = null
    }
  }, [])

  return (
    <div ref={rootRef} className="tl-root">
      <style>{CSS}</style>
      <canvas ref={canvasRef} className="tl-scene" aria-hidden="true" />

      <header className="top">
        <a className="logo" href="#" aria-label="Noa Hartwell, back to top" onClick={jump('')}>
          NH<i />
        </a>
        <nav aria-label="Sections">
          <a href="#" onClick={jump('services')}>
            SERVICES
          </a>
          <a href="#" onClick={jump('about')}>
            ABOUT
          </a>
          <a href="#" onClick={jump('contact')}>
            CONTACT
          </a>
        </nav>
      </header>

      <div ref={scrollRef} className="tl-scroll thin-scroll" tabIndex={0}>
        <main>
          <section className="hero" data-stop>
            <div className="fallback-word" aria-hidden="true">
              NOA
              <br />
              HARTWELL
            </div>
            <div className="cue" aria-hidden="true">
              WALK THROUGH
            </div>
            <div className="hero-grid">
              <div>
                <h1>Noa Hartwell</h1>
                <div className="role">AI CONSULTANT &amp; ENGINEER · REMOTE</div>
              </div>
              <div>
                <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
                <div className="cta">
                  <a className="btn solid" href="mailto:hello@example.com" onClick={prevent}>
                    Email me
                  </a>
                  <a className="btn" href="#" onClick={prevent}>
                    LinkedIn
                  </a>
                </div>
              </div>
            </div>
          </section>

          <section className="stop" data-id="services" data-stop data-side="right" aria-labelledby="tl-h-svc">
            <div className="frame">
              <div className="panel">
                <div className="label">
                  <span className="n">i</span>
                  <h2 id="tl-h-svc">WHAT I DO</h2>
                </div>
                <ol className="svc">
                  <li>
                    <span className="k">01</span>
                    <h3>AI agents</h3>
                    <p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p>
                  </li>
                  <li>
                    <span className="k">02</span>
                    <h3>Generative AI apps</h3>
                    <p>
                      LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local
                      models when your data must stay in-house.
                    </p>
                  </li>
                  <li>
                    <span className="k">03</span>
                    <h3>AI training for teams</h3>
                    <p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p>
                  </li>
                </ol>
              </div>
            </div>
          </section>

          <section className="stop" data-id="how" data-stop data-side="left" aria-labelledby="tl-h-how">
            <div className="frame">
              <div className="panel">
                <div className="label">
                  <span className="n">ii</span>
                  <h2 id="tl-h-how">HOW I WORK</h2>
                </div>
                <div className="how">
                  <div>
                    <h3>Remote-first</h3>
                    <p>Async by default, with a weekly call.</p>
                  </div>
                  <div>
                    <h3>On-site when it matters</h3>
                    <p>Kickoffs and workshops in person.</p>
                  </div>
                  <div>
                    <h3>Plain language</h3>
                    <p>No jargon. You always know what is being built and why.</p>
                  </div>
                  <div>
                    <h3>Start small</h3>
                    <p>A short consultation, then a small PoC before any big commitment.</p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="stop about" data-id="about" data-stop data-side="left" aria-labelledby="tl-h-about">
            <div className="frame">
              <div className="panel">
                <div className="label">
                  <span className="n">iii</span>
                  <h2 id="tl-h-about">ABOUT</h2>
                </div>
                <p>Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
                <ul>
                  <li>Built two multi-agent LLM apps solo</li>
                  <li>Tech lead for a local-LLM desktop app</li>
                  <li>LLM-based code analysis for a legacy modernization project</li>
                  <li>Earlier: AIOps platform, web and mobile apps</li>
                </ul>
              </div>
            </div>
          </section>

          <section className="stop contact" data-id="contact" data-stop data-side="left" aria-labelledby="tl-h-contact">
            <div className="frame">
              <div className="panel">
                <div className="label">
                  <span className="n">iv</span>
                  <h2 id="tl-h-contact">CONTACT</h2>
                </div>
                <p className="big">Have an idea, or not sure where AI fits in your business? Let&apos;s talk.</p>
                <div className="links">
                  <div>
                    <span>EMAIL</span>
                    <a href="mailto:hello@example.com" onClick={prevent}>
                      hello@example.com
                    </a>
                  </div>
                  <div>
                    <span>LINKEDIN</span>
                    <a href="#" onClick={prevent}>
                      linkedin.com/in/example
                    </a>
                  </div>
                  <div>
                    <span>GITHUB</span>
                    <a href="#" onClick={prevent}>
                      github.com/example
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </main>
        <footer>© 2026 Noa Hartwell</footer>
      </div>
    </div>
  )
}
