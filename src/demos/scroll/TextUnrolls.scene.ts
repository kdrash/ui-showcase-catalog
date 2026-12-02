import * as THREE from 'three'

/**
 * Text Unrolls の WebGL 部分。
 * - ページ内の [data-r] 要素の文字を Range で1行ずつ測り、行ごとに canvas テクスチャを作る
 * - 全行を球の緯度リング上に巻き付け(リボン)、スクロール位置に応じて頂点シェーダーで
 *   「球面上の位置 → 本文の行の位置」へ補間する(行頭から先にはがれ、途中で手前に浮く)
 * - ブロックの全行が着地したら HTML 側の文字を表示し、リボンはフェードアウトする
 * 座標系: 1 world unit = 1 CSS px(fov 30 のカメラを vh/2 / tan(15°) の距離に置く)
 */

type Uniform<T> = { value: T }

interface Shared {
  uTime: Uniform<number>
  uScroll: Uniform<number>
  uRotY: Uniform<number>
  uTilt: Uniform<number>
  uR: Uniform<number>
  uView: Uniform<THREE.Vector2>
  uCenter: Uniform<THREE.Vector3>
  uFillColor: Uniform<THREE.Color>
}

interface LineUniforms {
  uProg: Uniform<number>
  uAlpha: Uniform<number>
}

interface Block {
  el: HTMLElement
  lines: Line[]
  on: boolean
}

interface Line {
  text: string
  left: number
  right: number
  top: number
  h: number
  font: string
  ls: string
  fs: number
  color: THREE.Color
  block: Block
  tex: THREE.CanvasTexture
  fx: number
  fy: number
  fw: number
  fh: number
  aspect: number
  s0: number
  s1: number
  p: number
  alpha: number
  u?: LineUniforms
  mesh?: THREE.Mesh
}

interface Ring {
  lat: number
  r: number
  cap: number
  used: number
  items: RingItem[]
  spin: number
}

interface RingItem {
  line: Line
  L: number
  fill?: boolean
  theta: number
  ring: Ring
}

const vert = /* glsl */ `
  uniform vec4 uFlat;   // x, docY, w, h  (css px)
  uniform vec4 uRing;   // latitude, theta0, arc length (unit sphere), band height (unit sphere)
  uniform float uSpin, uProg, uK;
  uniform float uTime, uScroll, uRotY, uTilt, uR;
  uniform vec2 uView;
  uniform vec3 uCenter;
  varying vec2 vUv;
  varying float vT;
  varying float vZ;
  void main(){
    vUv = uv;
    float u = uv.x, v = uv.y;
    float r = max(cos(uRing.x), 0.12);
    float th = uRing.y + uSpin * uTime + (u - 0.5) * uRing.z / r;
    float lat = uRing.x + (v - 0.5) * uRing.w;
    vec3 c = vec3(cos(lat) * sin(th), sin(lat), cos(lat) * cos(th));
    float cy = cos(uRotY), sy = sin(uRotY);
    c = vec3(cy * c.x + sy * c.z, c.y, -sy * c.x + cy * c.z);
    float ct = cos(uTilt), st = sin(uTilt);
    c = vec3(c.x, ct * c.y - st * c.z, st * c.y + ct * c.z);
    vec3 curved = uCenter + c * uR;
    vec3 flatP = vec3(uFlat.x + u * uFlat.z - uView.x * 0.5,
                      uView.y * 0.5 - (uFlat.y - uScroll) - (1.0 - v) * uFlat.w, 0.0);
    // the line peels off starting from its first word; the tail follows
    float t = clamp(uProg * (1.0 + uK) - u * uK, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 p = mix(curved, flatP, t);
    p.z += sin(t * 3.14159265) * (uR * 0.55 + 40.0);
    vT = t; vZ = c.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`

const frag = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vT;
  varying float vZ;
  void main(){
    float a = texture2D(uMap, vUv).a;
    float shade = gl_FrontFacing ? mix(0.28, 1.0, smoothstep(-0.35, 0.85, vZ)) : 0.11;
    float k = mix(shade, 1.0, vT);
    gl_FragColor = vec4(uColor, a * uAlpha * k);
    if (gl_FragColor.a < 0.004) discard;
  }`

/** CSS の色をそのままの数値で使う(シェーダーは出力変換をしないので、色空間変換を挟まない) */
const rawColor = (css: string) => new THREE.Color().setStyle(css, THREE.LinearSRGBColorSpace)

function rand(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const ease = (x: number) => x * x * (3 - 2 * x)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export interface UnrollsOptions {
  root: HTMLElement
  scroller: HTMLElement
  canvas: HTMLCanvasElement
  heroSlot: HTMLElement
  endSlot: HTMLElement
  /** container width at or below which the narrow layout is used (matches the @container query) */
  narrow: number
  colors: { ink: string; faint: string }
  onFail: () => void
}

/** 起動して後片付け関数を返す(フォント待ちの途中で後片付けされても安全) */
export function startTextUnrolls(o: UnrollsOptions): () => void {
  const { root, scroller, canvas, heroSlot, endSlot } = o
  let disposed = false
  let cleanup: (() => void) | null = null

  // Google Fonts の stylesheet は非同期に入るので、@font-face が登録されるまで待ってから load する
  const hasFace = (fam: string) => [...document.fonts].some((f) => f.family.replace(/["']/g, '') === fam)
  const fontsReady = (async () => {
    for (let i = 0; i < 40 && !(hasFace('Geist') && hasFace('Instrument Serif') && hasFace('Geist Mono')); i++) {
      await new Promise((r) => setTimeout(r, 75))
      if (disposed) return
    }
    await Promise.all(
      ['400 20px Geist', '500 20px Geist', '400 20px "Geist Mono"', '400 20px "Instrument Serif"', 'italic 400 20px "Instrument Serif"'].map(
        (f) => document.fonts.load(f).catch(() => []),
      ),
    )
    await document.fonts.ready
  })()
  // フォント取得が遅いときも、いつまでも待たない
  const timeout = new Promise((r) => setTimeout(r, 4000))

  Promise.race([fontsReady, timeout])
    .then(() => {
      if (disposed) return
      try {
        cleanup = run()
      } catch (err) {
        console.error(err)
        o.onFail()
      }
    })
    .catch(() => {})

  function run(): () => void {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setClearColor(0x000000, 0)
    const DPR = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(DPR)
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 10000)

    const C_INK = rawColor(o.colors.ink)
    const C_FAINT = rawColor(o.colors.faint)

    // uniforms shared by every ribbon (same object references => one update per frame)
    const S: Shared = {
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uRotY: { value: 0 },
      uTilt: { value: 0.34 },
      uR: { value: 200 },
      uView: { value: new THREE.Vector2(1, 1) },
      uCenter: { value: new THREE.Vector3() },
      uFillColor: { value: C_FAINT.clone() },
    }

    let vw = 0
    let vh = 0
    let mobile = false
    let maxScroll = 0
    let lines: Line[] = []
    let blocks: Block[] = []
    let meshes: THREE.Mesh[] = []
    const geoCache = new Map<number, THREE.PlaneGeometry>()
    const textures: THREE.Texture[] = []
    let hero = { x: 0, y: 0, r: 100 }
    let end = { x: 0, y: 0, r: 40 }
    let endS0 = 0
    let endS1 = 1

    // ---------- measuring real HTML lines ----------
    const range = document.createRange()
    const mcv = document.createElement('canvas').getContext('2d')
    if (!mcv) throw new Error('2d canvas unavailable')
    const mc = mcv

    type Raw = { text: string; left: number; right: number; top: number; h: number }

    function measureBlock(el: HTMLElement, block: Block): Line[] {
      const cs = getComputedStyle(el)
      const fs = parseFloat(cs.fontSize)
      const font = `${cs.fontStyle} ${cs.fontWeight} ${fs}px ${cs.fontFamily}`
      const ls = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
      const color = rawColor(cs.color)
      const rr = root.getBoundingClientRect()
      const st = scroller.scrollTop
      const out: Raw[] = []
      let cur: Raw | null = null
      let space = false
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let n: Node | null
      while ((n = tw.nextNode())) {
        const t = (n as Text).data
        for (let i = 0; i < t.length; i++) {
          const ch = t[i]
          if (/\s/.test(ch)) {
            space = true
            continue
          }
          range.setStart(n, i)
          range.setEnd(n, i + 1)
          const r = range.getBoundingClientRect()
          if (r.width === 0 && r.height === 0) continue
          if (!cur || r.top > cur.top + cur.h * 0.6) {
            cur = { text: ch, left: r.left, right: r.right, top: r.top, h: r.height }
            out.push(cur)
          } else {
            if (space) cur.text += ' '
            cur.text += ch
            cur.right = Math.max(cur.right, r.right)
          }
          space = false
        }
      }
      // root-relative x, document (scroll content) y
      return out.map((l) => makeLine({ ...l, left: l.left - rr.left, right: l.right - rr.left, top: l.top - rr.top + st }, font, ls, fs, color, block))
    }

    function makeLine(l: Raw, font: string, ls: string, fs: number, color: THREE.Color, block: Block): Line {
      mc.font = font
      if ('letterSpacing' in mc) mc.letterSpacing = ls as CanvasRenderingContext2D['letterSpacing']
      const m = mc.measureText(l.text)
      const asc = m.fontBoundingBoxAscent ?? fs * 0.9
      const desc = m.fontBoundingBoxDescent ?? fs * 0.25
      const padX = Math.ceil(fs * 0.18)
      const padY = Math.ceil(fs * 0.12)
      const w = Math.ceil(Math.max(m.width, l.right - l.left)) + padX * 2
      const h = Math.ceil(asc + desc) + padY * 2
      const s = mobile ? Math.min(DPR, 1.75) : DPR
      const cv = document.createElement('canvas')
      cv.width = Math.ceil(w * s)
      cv.height = Math.ceil(h * s)
      const g = cv.getContext('2d')
      if (g) {
        g.scale(s, s)
        g.font = font
        if ('letterSpacing' in g) g.letterSpacing = ls as CanvasRenderingContext2D['letterSpacing']
        g.fillStyle = '#fff'
        g.textBaseline = 'alphabetic'
        g.fillText(l.text, padX, padY + asc)
      }
      const tex = new THREE.CanvasTexture(cv)
      tex.anisotropy = maxAniso
      textures.push(tex)
      return {
        ...l,
        font,
        ls,
        fs,
        color,
        block,
        tex,
        fx: l.left - padX,
        fy: l.top - padY,
        fw: w,
        fh: h,
        aspect: w / h,
        s0: 0,
        s1: 1,
        p: 0,
        alpha: 1,
      }
    }

    // ---------- winding the lines into a sphere ----------
    function wind() {
      const SPAN = Math.PI * 0.84
      let rings: Ring[] = []
      let band = 0
      for (let n = 12; n <= 90; n++) {
        band = (SPAN / n) * 0.8
        const gap = band * 1.6
        rings = []
        for (let j = 0; j < n; j++) {
          const lat = -SPAN / 2 + ((j + 0.5) * SPAN) / n
          rings.push({ lat, r: Math.cos(lat), cap: 2 * Math.PI * Math.cos(lat), used: 0, items: [], spin: 0 })
        }
        let ok = true
        for (let i = 0; i < lines.length && ok; i++) {
          const L = lines[i].aspect * band
          let placed = false
          const j0 = (i * 7 + 3) % n
          for (let k = 0; k < n; k++) {
            const ring = rings[(j0 + k) % n]
            if (ring.used + L + gap <= ring.cap * 0.56) {
              ring.items.push({ line: lines[i], L, theta: 0, ring })
              ring.used += L + gap
              placed = true
              break
            }
          }
          if (!placed) ok = false
        }
        if (ok) break
      }
      // fill the remaining circumference with repeated lines (decorative, stays on the solid)
      const rnd = rand(23)
      const gap = band * 1.6
      const fillTo = mobile ? 0.9 : 0.97
      for (const ring of rings) {
        let tries = 0
        while (tries < 8) {
          const src = lines[(rnd() * lines.length) | 0]
          const L = src.aspect * band
          if (ring.used + L + gap <= ring.cap * fillTo) {
            ring.items.push({ line: src, L, fill: true, theta: 0, ring })
            ring.used += L + gap
            tries = 0
          } else tries++
        }
      }
      rings.forEach((ring, j) => {
        ring.spin = (j % 2 ? 1 : -1) * (0.05 + rnd() * 0.05)
        // shuffle, then spread evenly round the ring
        for (let i = ring.items.length - 1; i > 0; i--) {
          const k = (rnd() * (i + 1)) | 0
          ;[ring.items[i], ring.items[k]] = [ring.items[k], ring.items[i]]
        }
        const total = ring.items.reduce((a, it) => a + it.L, 0)
        const sp = (ring.cap - total) / Math.max(1, ring.items.length)
        let cursor = rnd() * ring.cap
        for (const it of ring.items) {
          it.theta = (cursor + it.L / 2) / ring.r
          cursor += it.L + sp
        }
      })
      return { rings, band }
    }

    function geo(seg: number) {
      let g = geoCache.get(seg)
      if (!g) {
        g = new THREE.PlaneGeometry(1, 1, seg, 1)
        geoCache.set(seg, g)
      }
      return g
    }

    function makeMesh(it: RingItem, band: number, isFill: boolean) {
      const l = it.line
      const ang = it.L / it.ring.r
      const seg = Math.max(6, Math.min(mobile ? 40 : 72, Math.ceil(ang / 0.07)))
      const u = {
        uTime: S.uTime,
        uScroll: S.uScroll,
        uRotY: S.uRotY,
        uTilt: S.uTilt,
        uR: S.uR,
        uView: S.uView,
        uCenter: S.uCenter,
        uMap: { value: l.tex },
        uFlat: { value: new THREE.Vector4(l.fx, l.fy, l.fw, l.fh) },
        uRing: { value: new THREE.Vector4(it.ring.lat, it.theta, it.L, band) },
        uSpin: { value: it.ring.spin },
        uProg: { value: 0 },
        uK: { value: Math.max(0.06, Math.min(0.75, l.fw / 720)) },
        uAlpha: { value: 1 },
        uColor: isFill ? S.uFillColor : { value: l.color },
      }
      const mat = new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(geo(seg), mat)
      mesh.frustumCulled = false
      scene.add(mesh)
      meshes.push(mesh)
      return { u, mesh }
    }

    function teardown() {
      for (const m of meshes) {
        scene.remove(m)
        ;(m.material as THREE.Material).dispose()
      }
      for (const t of textures) t.dispose()
      meshes = []
      textures.length = 0
      for (const b of blocks) delete b.el.dataset.on
    }

    function build() {
      teardown()
      resizeView()
      mobile = vw <= o.narrow
      maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight)

      blocks = [...root.querySelectorAll<HTMLElement>('[data-r]')].map((el) => ({ el, lines: [], on: false }))
      lines = []
      for (const b of blocks) {
        b.lines = measureBlock(b.el, b)
        lines.push(...b.lines)
      }
      // scroll window in which each line unrolls: it lands when it reaches ~60% down the viewport
      const land = mobile ? 0.62 : 0.6
      const span = mobile ? 0.4 : 0.46
      let maxNat = 0
      for (const l of lines) {
        l.s1 = l.fy + l.fh / 2 - land * vh
        maxNat = Math.max(maxNat, l.s1)
      }
      const A = maxScroll - 0.55 * vh
      const B = maxScroll - 4
      for (const l of lines) {
        if (l.s1 > A && maxNat > A) l.s1 = A + ((l.s1 - A) * (B - A)) / (maxNat - A)
        l.s0 = l.s1 - span * vh
      }

      const rr = root.getBoundingClientRect()
      const st = scroller.scrollTop
      const hr = heroSlot.getBoundingClientRect()
      hero = { x: hr.left - rr.left + hr.width / 2, y: hr.top - rr.top + st + hr.height / 2, r: (hr.width / 2) * (mobile ? 0.86 : 0.8) }
      const er = endSlot.getBoundingClientRect()
      end = { x: er.left - rr.left + er.width / 2, y: er.top - rr.top + st + er.height / 2, r: (er.width / 2) * 0.82 }
      endS1 = Math.min(end.y - 0.5 * vh, maxScroll - 0.12 * vh)
      endS0 = endS1 - 0.75 * vh

      if (!lines.length) return
      const { rings, band } = wind()
      for (const ring of rings)
        for (const it of ring.items) {
          const { u, mesh } = makeMesh(it, band, !!it.fill)
          if (!it.fill) {
            it.line.u = u
            it.line.alpha = 1
            it.line.mesh = mesh
          }
        }
    }

    function resizeView() {
      vw = root.clientWidth
      vh = root.clientHeight
      renderer.setSize(vw, vh, false)
      camera.aspect = vw / Math.max(1, vh)
      camera.position.set(0, 0, vh / 2 / Math.tan(THREE.MathUtils.degToRad(15)))
      camera.near = 1
      camera.far = camera.position.z * 4
      camera.updateProjectionMatrix()
      S.uView.value.set(vw, vh)
    }

    // ---------- per frame ----------
    let last = performance.now()
    let rot = 0.6
    let spinT = 0
    let raf = 0
    let mx = 0
    let my = 0
    let smx = 0
    let smy = 0

    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = scroller.scrollTop
      S.uScroll.value = s

      // where the solid sits
      let cx: number
      let cy: number
      let R: number
      if (mobile) {
        const k = ease(clamp01((s - 0.08 * vh) / (0.5 * vh)))
        cx = lerp(hero.x, vw - 36, k)
        cy = lerp(hero.y - s, 28, k)
        R = lerp(hero.r, 15, k)
      } else {
        cx = hero.x
        cy = hero.y
        R = hero.r
      }
      const e = ease(clamp01((s - endS0) / (endS1 - endS0)))
      cx = lerp(cx, end.x, e)
      // in a short card the end slot scrolls up under the bar: keep the small solid below it
      cy = lerp(cy, Math.max(end.y - s, (mobile ? 56 : 64) + end.r + 12), e)
      R = lerp(R, end.r, e)
      S.uCenter.value.set(cx - vw / 2, vh / 2 - cy, 0)
      S.uR.value = R

      smx += (mx - smx) * Math.min(1, dt * 3)
      smy += (my - smy) * Math.min(1, dt * 3)
      const calm = lerp(1, 0.4, e)
      spinT += dt * calm
      rot += dt * 0.14 * calm
      S.uTime.value = spinT
      S.uRotY.value = rot + smx * 0.35
      S.uTilt.value = 0.34 + Math.sin(spinT * 0.21) * 0.05 + smy * 0.12
      S.uFillColor.value.copy(C_FAINT).lerp(C_INK, e)

      for (const b of blocks) {
        let done = true
        for (const l of b.lines) {
          const p = clamp01((s - l.s0) / (l.s1 - l.s0))
          l.p = p
          if (p < 1) done = false
        }
        if (done !== b.on) {
          b.on = done
          if (done) b.el.dataset.on = ''
          else delete b.el.dataset.on
        }
      }
      const fade = Math.min(1, dt * 7)
      for (const l of lines) {
        if (!l.u || !l.mesh) continue
        l.u.uProg.value = l.p
        const target = l.block.on ? 0 : 1
        l.alpha += (target - l.alpha) * fade
        if (target === 1 && l.alpha > 0.995) l.alpha = 1
        l.u.uAlpha.value = l.alpha
        l.mesh.visible = l.alpha > 0.004
      }
      renderer.render(scene, camera)
    }

    build()

    // run only while on screen and the tab is visible
    let inView = true
    const sync = () => {
      cancelAnimationFrame(raf)
      raf = 0
      if (inView && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }
    sync()
    const io = new IntersectionObserver((entries) => {
      inView = entries[entries.length - 1].isIntersecting
      sync()
    })
    io.observe(root)
    document.addEventListener('visibilitychange', sync)

    const onPointer = (ev: PointerEvent) => {
      if (ev.pointerType !== 'mouse') return
      const r = root.getBoundingClientRect()
      mx = (ev.clientX - r.left) / Math.max(1, vw) - 0.5
      my = (ev.clientY - r.top) / Math.max(1, vh) - 0.5
    }
    root.addEventListener('pointermove', onPointer, { passive: true })

    // rebuild after the size settles (line breaks and positions change with the container)
    let rt = 0
    let lastW = root.clientWidth
    let lastH = root.clientHeight
    const ro = new ResizeObserver(() => {
      const w = root.clientWidth
      const h = root.clientHeight
      if (w === lastW && h === lastH) return
      lastW = w
      lastH = h
      resizeView()
      clearTimeout(rt)
      rt = window.setTimeout(build, 180)
    })
    ro.observe(root)
    // a late web font changes line breaks: measure again
    const onFonts = () => {
      clearTimeout(rt)
      rt = window.setTimeout(build, 180)
    }
    document.fonts.addEventListener('loadingdone', onFonts)

    return () => {
      document.fonts.removeEventListener('loadingdone', onFonts)
      cancelAnimationFrame(raf)
      clearTimeout(rt)
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', sync)
      root.removeEventListener('pointermove', onPointer)
      teardown()
      for (const g of geoCache.values()) g.dispose()
      geoCache.clear()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }

  return () => {
    disposed = true
    cleanup?.()
    cleanup = null
  }
}
