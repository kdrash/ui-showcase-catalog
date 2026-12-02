import { isDemoActive, useDemoActive } from '../_shared/active'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js'
import { buildWorld } from './scene'
import type { Item } from './scene'
import { PAGE_INFO, PageFor } from './pages'
import { Spring, buzz, damp, isTyping, setInputKind, useInputKind, useSize } from '../_shared/util'
import { DirRepeater, PAD, PadReader } from '../_shared/pad'
import { sfx } from '../_shared/sfx'
import { SoundToggle } from '../_shared/SoundToggle'
import './style.css'


const FOV = 36

export default function DeskSite() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const glHost = useRef<HTMLDivElement>(null)
  const cssHost = useRef<HTMLDivElement>(null)
  const brRef = useRef<HTMLDivElement>(null)
  const pinEls = useRef<(HTMLButtonElement | null)[]>([])
  const [items, setItems] = useState<Item[] | null>(null)
  const [focus, setFocus] = useState(1)
  const [zoomed, setZoomed] = useState(false)
  const [pad, setPad] = useState(false)
  const size = useSize(rootRef)
  const narrow = size.w < 720
  const input = useInputKind()
  // ループから読む「いまの状態」
  const st = useRef({ focus: 1, zoomed: false, narrow: false, mx: 0, my: 0, bump: { x: 0, y: 0 } })
  st.current.narrow = narrow
  const api = useRef<{ navigate: (dx: number, dy: number) => void; pickAt: (cx: number, cy: number) => number; nearAt: (cx: number, cy: number, reach: number) => number } | null>(null)

  const focusItem = useCallback((i: number, silent = false) => {
    if (st.current.focus === i) return
    st.current.focus = i
    setFocus(i)
    if (!silent) sfx.move(i)
  }, [])
  const zoom = useCallback((z: boolean) => {
    if (st.current.zoomed === z) return
    st.current.zoomed = z
    setZoomed(z)
    if (z) sfx.confirm(); else sfx.cancel()
    buzz(z ? 12 : 6)
    if (!z) (document.activeElement as HTMLElement | null)?.blur?.()
  }, [])
  const cycle = useCallback((d: number) => {
    const n = 5
    focusItem((st.current.focus + d + n) % n)
  }, [focusItem])

  // --- three.js の用意と毎フレームの処理 ---
  useEffect(() => {
    const root = rootRef.current!, gl = glHost.current!, cssEl = cssHost.current!
    const world = buildWorld()
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    gl.appendChild(renderer.domElement)
    const cssRenderer = new CSS3DRenderer()
    cssEl.appendChild(cssRenderer.domElement)

    const camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.1, 80)
    const navCam = new THREE.PerspectiveCamera(FOV, 1.6, 0.1, 80)
    const tanH = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    const tPos = new THREE.Vector3(), tQuat = new THREE.Quaternion(), tTarget = new THREE.Vector3()
    const m4 = new THREE.Matrix4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), right = new THREE.Vector3(), upv = new THREE.Vector3()
    const UP = new THREE.Vector3(0, 1, 0)
    let W = 0, H = 0, aspect = 1.6
    // カメラは、ばねで動く (少し行き過ぎて戻る)。速いほど視野が広がる
    const camS = [new Spring(0, 0, 44, 10.2), new Spring(0, 0, 44, 10.2), new Spring(0, 0, 44, 10.2)]
    let camInit = false, fovNow = FOV
    let centers: { x: number; y: number }[] = []

    function overview(out: THREE.Vector3, target: THREE.Vector3) {
      const tall = aspect < 0.8
      // 縦持ち: 壁のボードから机の手前までを縦いっぱいに収める。左右は少し切れてよい
      target.set(0, tall ? 2.3 : 1.78, tall ? 0.7 : -0.3)
      const halfW = tall ? 1.68 : 4.05, halfH = tall ? 3.3 : 1.95
      const dist = Math.max(halfH / tanH, halfW / (tanH * aspect))
      out.set(0, tall ? 0.62 : 0.26, 1).normalize().multiplyScalar(dist).add(target)
    }
    function resize() {
      W = root.clientWidth; H = root.clientHeight
      if (!W || !H) return
      aspect = W / H
      renderer.setSize(W, H)
      cssRenderer.setSize(W, H)
      camera.aspect = navCam.aspect = aspect
      world.setPortrait(aspect < 0.8)
      camera.updateProjectionMatrix(); navCam.updateProjectionMatrix()
      // 方向入力の移動先は「机全体を見たときの画面上の位置」で決める
      overview(navCam.position, v1)
      navCam.lookAt(v1)
      navCam.updateMatrixWorld()
      world.scene.updateMatrixWorld()
      centers = world.items.map((it) => {
        it.pick.getWorldPosition(v2).project(navCam)
        return { x: v2.x * aspect, y: -v2.y }
      })
    }
    resize()
    overview(camera.position, v1)
    camera.lookAt(v1)

    function navigate(dx: number, dy: number) {
      const s = st.current
      const cur = centers[s.focus]
      let best = -1, bestScore = Infinity
      centers.forEach((c, i) => {
        if (i === s.focus) return
        const vx = c.x - cur.x, vy = c.y - cur.y
        const along = vx * dx + vy * dy
        const perp = Math.abs(vx * dy - vy * dx)
        if (along <= 0.04 || perp > along * 2.4) return
        const score = along + perp * 1.7
        if (score < bestScore) { bestScore = score; best = i }
      })
      if (best < 0) { s.bump.x = dx; s.bump.y = dy; sfx.bump(); return }
      focusItem(best)
    }
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
    function pickAt(cx: number, cy: number) {
      const r = root.getBoundingClientRect()
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      const hit = ray.intersectObjects(world.items.map((it) => it.pick), false)[0]
      return hit ? world.items.findIndex((it) => it.pick === hit.object) : -1
    }
    // 指は太いので、少し外れても一番近い物を拾う
    function nearAt(cx: number, cy: number, reach: number) {
      const r = root.getBoundingClientRect()
      const px = cx - r.left, py = cy - r.top
      let best = -1, bd = reach
      world.items.forEach((it, i) => {
        const { width, height, depth } = (it.pick.geometry as THREE.BoxGeometry).parameters
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          v1.set(sx * width / 2, sy * height / 2, sz * depth / 2).applyMatrix4(it.pick.matrixWorld).project(camera)
          const qx = (v1.x * 0.5 + 0.5) * r.width, qy = (-v1.y * 0.5 + 0.5) * r.height
          x0 = Math.min(x0, qx); x1 = Math.max(x1, qx); y0 = Math.min(y0, qy); y1 = Math.max(y1, qy)
        }
        const d = Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1))
        if (d < bd) { bd = d; best = i }
      })
      return best
    }
    api.current = { navigate, pickAt, nearAt }
    setItems(world.items)

    // 照準 (角の括弧) は、ばねで物から物へ跳ぶ
    const bx = new Spring(0, 0, 210, 19), by = new Spring(0, 0, 210, 19), bw = new Spring(200, 200, 260, 17), bh = new Spring(120, 120, 260, 17)
    const shakeX = new Spring(0, 0, 420, 14), shakeY = new Spring(0, 0, 420, 14)
    let brOpacity = 0, first = true
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as const)))

    const padReader = new PadReader(() => rootRef.current), repeater = new DirRepeater()
    let padSeen = false
    let raf = 0, last = performance.now()
    const t0 = last
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.2, (now - last) / 1000), t = (now - t0) / 1000
      last = now
      if (root.clientWidth !== W || root.clientHeight !== H) resize()
      if (!W || !H) return
      const s = st.current

      // ゲームパッド
      const p = padReader.poll()
      if (p.connected !== padSeen) { padSeen = p.connected; setPad(p.connected) }
      if (p.connected) {
        const mv = repeater.step(p.dx, p.dy, dt)
        if (mv) { setInputKind('pad'); if (s.zoomed) cycle(mv.dx || mv.dy); else navigate(mv.dx, mv.dy) }
        if (p.pressed(PAD.A)) zoom(true)
        if (p.pressed(PAD.B)) zoom(false)
        if (p.pressed(PAD.LB)) cycle(-1)
        if (p.pressed(PAD.RB)) cycle(1)
      }

      world.update(dt, t, s.focus, s.zoomed)
      world.scene.updateMatrixWorld()

      // カメラの行き先
      let amp = 0.3
      if (s.zoomed) {
        const it = world.items[s.focus]
        const m = it.css.matrixWorld
        tTarget.setFromMatrixPosition(m)
        v1.setFromMatrixColumn(m, 2).normalize() // 面の法線
        v2.setFromMatrixColumn(m, 1).normalize() // 面の上方向
        let d: number
        if (s.narrow) {
          d = Math.max(it.w / 2 / (tanH * aspect) * 1.12, it.h / 2 / (tanH * 0.36))
          tTarget.addScaledVector(v2, -d * tanH * 0.6) // 物を画面の上側へ寄せ、下にシートを出す
        } else {
          d = Math.max(it.h / 2 / tanH, it.w / 2 / (tanH * aspect)) * 1.22
          tTarget.addScaledVector(v2, -d * tanH * 0.075)
        }
        v3.copy(v1).multiplyScalar(Math.cos(it.tilt)).addScaledVector(v2, -Math.sin(it.tilt))
        tPos.copy(tTarget).addScaledVector(v3, d)
        upv.copy(v2)
        amp = d * 0.018
      } else {
        overview(tPos, tTarget)
        upv.copy(UP)
      }
      // マウスに合わせて少しだけ覗き込む
      m4.lookAt(tPos, tTarget, upv)
      right.setFromMatrixColumn(m4, 0)
      v3.setFromMatrixColumn(m4, 1)
      // 止まっているときも、息をするようにわずかに揺れる
      const swayX = s.mx + Math.sin(t * 0.31) * 0.22, swayY = s.my + Math.sin(t * 0.23 + 1.3) * 0.2
      tPos.addScaledVector(right, swayX * amp).addScaledVector(v3, -swayY * amp * 0.6)
      m4.lookAt(tPos, tTarget, upv)
      tQuat.setFromRotationMatrix(m4)
      const k = 1 - Math.exp(-4.2 * dt)
      const tv = [tPos.x, tPos.y, tPos.z]
      if (!camInit) { camS.forEach((sp, i) => sp.snap(tv[i])); camInit = true }
      let speed = 0
      camS.forEach((sp, i) => { sp.target = tv[i]; let rest = dt; while (rest > 0) { sp.step(Math.min(rest, 0.06)); rest -= 0.06 } speed += sp.v * sp.v })
      camera.position.set(camS[0].x, camS[1].x, camS[2].x)
      camera.quaternion.slerp(tQuat, k)
      fovNow += (FOV + Math.min(9, Math.sqrt(speed) * 0.9) - fovNow) * Math.min(1, dt * 8)
      if (Math.abs(camera.fov - fovNow) > 0.01) { camera.fov = fovNow; camera.updateProjectionMatrix() }
      camera.updateMatrixWorld()

      renderer.render(world.scene, camera)
      cssRenderer.render(world.scene, camera)

      // 照準の位置
      const br = brRef.current
      if (br) {
        const it = world.items[s.focus]
        const geo = it.pick.geometry as THREE.BoxGeometry
        const { width, height, depth } = geo.parameters
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const [cx, cy, cz] of corners) {
          v1.set(cx * width / 2, cy * height / 2, cz * depth / 2).applyMatrix4(it.pick.matrixWorld).project(camera)
          const sx = (v1.x * 0.5 + 0.5) * W, sy = (-v1.y * 0.5 + 0.5) * H
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy)
        }
        const breathe = Math.sin(t * 2.6) * 2.5 + 8
        bx.target = (x0 + x1) / 2; by.target = (y0 + y1) / 2
        const squeeze = s.zoomed ? 0.78 : 1 // 決定した瞬間、括弧は握り込むように縮む
        bw.target = (x1 - x0 + breathe * 2) * squeeze; bh.target = (y1 - y0 + breathe * 2) * squeeze
        if (first) { bx.snap(bx.target); by.snap(by.target); bw.snap(bw.target); bh.snap(bh.target); first = false }
        if (s.bump.x || s.bump.y) { shakeX.v += s.bump.x * 700; shakeY.v += s.bump.y * 700; s.bump.x = 0; s.bump.y = 0 }
        bx.step(dt); by.step(dt); bw.step(dt); bh.step(dt); shakeX.step(dt); shakeY.step(dt)
        brOpacity = damp(brOpacity, s.zoomed ? 0 : 1, 9, dt)
        const w = Math.max(30, bw.x), h = Math.max(30, bh.x)
        br.style.transform = `translate(${(bx.x - w / 2 + shakeX.x).toFixed(1)}px, ${(by.x - h / 2 + shakeY.x).toFixed(1)}px)`
        br.style.width = `${w.toFixed(1)}px`
        br.style.height = `${h.toFixed(1)}px`
        br.style.opacity = brOpacity.toFixed(3)
        // 物ごとの名札 (ページの名前)。選んでいる物は括弧の札が出るので隠す
        world.items.forEach((item, i) => {
          const pin = pinEls.current[i]
          if (!pin) return
          const { height } = (item.pick.geometry as THREE.BoxGeometry).parameters
          v1.set(0, item.flat ? height / 2 + 0.12 : height / 2 + 0.02, 0).applyMatrix4(item.pick.matrixWorld).project(camera)
          let px = (v1.x * 0.5 + 0.5) * W, py = (-v1.y * 0.5 + 0.5) * H
          // 左上の名前と肩書きに重なるときは、物の下側に出す
          const below = py < 128 && px < 470
          if (below) { v1.set(0, -height / 2, 0).applyMatrix4(item.pick.matrixWorld).project(camera); px = (v1.x * 0.5 + 0.5) * W; py = (-v1.y * 0.5 + 0.5) * H }
          if (pin.dataset.below !== String(below)) pin.dataset.below = String(below)
          pin.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, ${below ? '8px' : '-100%'})`
          pin.style.opacity = (brOpacity * (i === s.focus ? 0 : 1)).toFixed(2)
        })
        const side = bx.x > W * 0.56 ? 'r' : 'l'
        if (br.dataset.side !== side) br.dataset.side = side
      }
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      api.current = null
      world.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
      cssRenderer.domElement.remove()
      sfx.dispose()
    }
  }, [cycle, focusItem, zoom])

  // --- キーボード ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const s = st.current
      if (e.key === 'Escape') { if (s.zoomed) { zoom(false); e.preventDefault() } return }
      if (isTyping(e)) return
      const dir: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] }
      const d = dir[e.key]
      if (d) { e.preventDefault(); api.current?.navigate(d[0], d[1]); return }
      if (e.key === 'Enter' || e.key === ' ') {
        if (!s.zoomed) { e.preventDefault(); zoom(true) }
        return
      }
      if (e.key === 'Backspace') { if (s.zoomed) { e.preventDefault(); zoom(false) } return }
      if (e.key === 'Tab' && !s.zoomed) { e.preventDefault(); cycle(e.shiftKey ? -1 : 1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cycle, zoom])

  // --- ページ面の状態 (どれが起きていて、どれが触れるか) ---
  useEffect(() => {
    items?.forEach((it, i) => {
      const open = zoomed && focus === i
      it.el.dataset.state = open ? 'open' : focus === i ? 'focus' : 'idle'
      it.el.dataset.kind = it.id
      it.el.style.pointerEvents = open && !narrow ? 'auto' : 'none'
      it.el.style.userSelect = open ? 'text' : 'none'
    })
  }, [items, focus, zoomed, narrow])

  const onMove = (e: React.PointerEvent) => {
    const r = rootRef.current!.getBoundingClientRect()
    st.current.mx = ((e.clientX - r.left) / r.width) * 2 - 1
    st.current.my = ((e.clientY - r.top) / r.height) * 2 - 1
    if (e.pointerType !== 'mouse' || st.current.zoomed) return
    if ((e.target as Element).closest('.dk-ui')) return
    const hit = api.current?.pickAt(e.clientX, e.clientY) ?? -1
    rootRef.current!.style.cursor = hit >= 0 ? 'pointer' : ''
    if (hit >= 0) focusItem(hit)
  }
  const onClick = (e: React.MouseEvent) => {
    const target = e.target as Element
    if (target.closest('.dk-ui')) return
    if (performance.now() - swiped.current < 400) return
    if (st.current.zoomed && target.closest('.dk-surface')) return
    let hit = api.current?.pickAt(e.clientX, e.clientY) ?? -1
    if (hit < 0 && input === 'touch' && !st.current.zoomed) hit = api.current?.nearAt(e.clientX, e.clientY, 34) ?? -1
    if (st.current.zoomed) {
      if (hit >= 0 && hit !== st.current.focus) focusItem(hit)
      else if (hit < 0) zoom(false)
    } else if (hit >= 0) {
      focusItem(hit, true)
      zoom(true)
    }
  }

  // --- 指: 机の上を横に払うと照準が隣の物へ跳ぶ。下のシートは引き下ろして閉じ、横に払って隣のページへ ---
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null)
  const swiped = useRef(0)
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('.dk-ui')) return
    swipe.current = { x: e.clientX, y: e.clientY, t: performance.now() }
  }
  const onUp = (e: React.PointerEvent) => {
    const s = swipe.current
    swipe.current = null
    if (!s || st.current.zoomed) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (Math.hypot(dx, dy) < 36) return
    swiped.current = performance.now()
    if (Math.abs(dx) > Math.abs(dy)) api.current?.navigate(dx < 0 ? 1 : -1, 0)
    else api.current?.navigate(0, dy < 0 ? 1 : -1)
    buzz(8)
  }
  const sheetRef = useRef<HTMLElement>(null)
  const sheetDrag = useRef<{ x: number; y: number; t: number; dx: number; dy: number } | null>(null)
  const onSheetDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button')) return
    sheetDrag.current = { x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, dy: 0 }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (sheetRef.current) sheetRef.current.style.transition = 'none'
  }
  const onSheetMove = (e: React.PointerEvent) => {
    const d = sheetDrag.current
    if (!d || !sheetRef.current) return
    d.dx = e.clientX - d.x; d.dy = e.clientY - d.y
    const horizontal = Math.abs(d.dx) > Math.abs(d.dy) * 1.2
    // 上へは少ししか伸びない (ゴムのような抵抗)
    const y = horizontal ? 0 : d.dy > 0 ? d.dy : -Math.sqrt(-d.dy) * 2.2
    sheetRef.current.style.transform = `translate(${horizontal ? d.dx * 0.5 : 0}px, ${y}px)`
  }
  const onSheetUp = () => {
    const d = sheetDrag.current
    sheetDrag.current = null
    const el = sheetRef.current
    if (!d || !el) return
    el.style.transition = ''
    el.style.transform = ''
    const v = d.dy / Math.max(1, performance.now() - d.t)
    if (Math.abs(d.dx) > 56 && Math.abs(d.dx) > Math.abs(d.dy) * 1.2) { cycle(d.dx < 0 ? 1 : -1); buzz(8) }
    else if (d.dy > 90 || (d.dy > 24 && v > 0.55)) zoom(false)
  }

  const cur = items?.[focus]
  const info = cur ? PAGE_INFO[cur.id] : null
  const K = ({ children }: { children: React.ReactNode }) => <kbd>{children}</kbd>

  return (
    <div ref={rootRef} className={`claude-desk-site ${zoomed ? 'is-zoomed' : ''} ${narrow ? 'is-narrow' : ''}`} onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => { swipe.current = null }} onClick={onClick} onContextMenu={(e) => { if (zoomed) { e.preventDefault(); zoom(false) } }}>
      <div ref={cssHost} className="dk-css" />
      <div ref={glHost} className="dk-gl" />
      <div className="dk-vignette" />

      {items?.map((it, i) => (
        <button key={it.id} type="button" ref={(el) => { pinEls.current[i] = el }} className="dk-pin dk-ui" tabIndex={-1} onClick={() => { focusItem(i, true); zoom(true) }}>{PAGE_INFO[it.id].page}</button>
      ))}
      <div ref={brRef} className="dk-brackets" aria-hidden>
        <i /><i /><i /><i />
        {info && (
          <div className={`dk-tag ${cur?.id === 'board' ? 'is-below' : ''}`} key={focus}>
            <span>{info.thing}</span>
            <b>{info.page}</b>
            <em>{input === 'touch' ? 'たたいて近づく' : info.hint}</em>
          </div>
        )}
      </div>

      <header className="dk-top dk-ui">
        <p className="dk-name">早瀬 澪<span>Mio Hayase</span></p>
        <p className="dk-role">駅と地図のインタラクションデザイナー。<br />机の上の物が、そのままページです。</p>
      </header>
      <SoundToggle className="dk-sound dk-ui" />

      <nav className="dk-tabs dk-ui" aria-label="ページ">
        {items?.map((it, i) => (
          <button key={it.id} type="button" className={i === focus ? 'is-on' : ''} aria-current={i === focus && zoomed ? 'page' : undefined}
            onClick={() => { focusItem(i, true); zoom(true) }} onMouseEnter={() => { if (!zoomed) focusItem(i) }}>
            <span>{PAGE_INFO[it.id].thing}</span>{PAGE_INFO[it.id].page}
          </button>
        ))}
        {zoomed && <button type="button" className="dk-back" onClick={() => zoom(false)}>机に戻る</button>}
      </nav>

      <div className={`dk-prompt dk-ui ${input === 'touch' || size.w < 960 ? 'is-off' : ''}`} aria-hidden>
        {zoomed
          ? (pad ? <><span><K>B</K>机に戻る</span><span><K>LB</K><K>RB</K>隣の物へ</span></> : <><span><K>Esc</K>机に戻る</span><span><K>←</K><K>→</K>隣の物へ</span></>)
          : (pad ? <><span><K>✚</K>選ぶ</span><span><K>A</K>近づく</span></> : <><span><K>↑</K><K>↓</K><K>←</K><K>→</K>選ぶ</span><span><K>Enter</K>近づく</span></>)}
      </div>

      {narrow && zoomed && cur && info && (
        <section ref={sheetRef} className="dk-sheet dk-ui" data-kind={cur.id}>
          <header onPointerDown={onSheetDown} onPointerMove={onSheetMove} onPointerUp={onSheetUp} onPointerCancel={onSheetUp}>
            <i className="dk-grip" aria-hidden />
            <span>{info.thing}</span><b>{info.page}</b>
            <small aria-hidden>{focus + 1} / {items?.length ?? 5}</small>
            <button type="button" onClick={() => zoom(false)}>机に戻る</button>
          </header>
          <div className="dk-sheet-body"><PageFor id={cur.id} open /></div>
        </section>
      )}

      {items?.map((it, i) => createPortal(<PageFor id={it.id} open={zoomed && focus === i && !narrow} />, it.el, it.id))}
    </div>
  )
}
