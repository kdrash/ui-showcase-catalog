import { canTakeWheel, isDemoActive, isSolo, useDemoActive } from '../_shared/active'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Spring, buzz, clamp, damp, setInputKind, useInputKind, useSize } from '../_shared/util'
import { DirRepeater, PAD, PadReader } from '../_shared/pad'
import { sfx } from '../_shared/sfx'
import { SoundToggle } from '../_shared/SoundToggle'
import { drawArt } from './art'
import { CHIPS, SHELVES } from './data'
import type { Video } from './data'
import './style.css'


interface Focus { row: number; col: number }
const key = (f: Focus) => `${f.row}:${f.col}`
const countOf = (row: number) => (row === 0 ? CHIPS.length : SHELVES[row - 1].items.length)
const videoAt = (f: Focus): Video | null => (f.row === 0 ? null : SHELVES[f.row - 1].items[f.col])
const ROWS = SHELVES.length + 1

export default function LivingCursor() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const cursorRef = useRef<HTMLDivElement>(null)
  const ghostA = useRef<HTMLDivElement>(null)
  const ghostB = useRef<HTMLDivElement>(null)
  const tailRef = useRef<HTMLDivElement>(null)
  const heroCanvas = useRef<HTMLCanvasElement>(null)
  const playerCanvas = useRef<HTMLCanvasElement>(null)
  const playBar = useRef<HTMLElement>(null)
  const shelvesRef = useRef<HTMLDivElement>(null)
  const els = useRef(new Map<string, HTMLElement>())
  const canvases = useRef(new Map<number, HTMLCanvasElement>())
  const rowEls = useRef<(HTMLElement | null)[]>([])
  const sparkEls = useRef<(HTMLElement | null)[]>([])
  const trackEls = useRef<(HTMLDivElement | null)[]>([])
  const size = useSize(rootRef)
  const narrow = size.w < 760
  const input = useInputKind()
  const [traced, setTraced] = useState(false)

  const [focus, setFocusState] = useState<Focus>({ row: 1, col: 0 })
  const [chip, setChip] = useState(0)
  const [subject, setSubject] = useState<Video>(SHELVES[0].items[0])
  const [playing, setPlaying] = useState<Video | null>(null)
  const [offsets, setOffsets] = useState<number[]>(() => SHELVES.map(() => 0))
  const [shelfY, setShelfY] = useState(0)
  const [pad, setPad] = useState(false)
  const [origin, setOrigin] = useState({ x: 50, y: 50 })

  const live = useRef({
    focus, playing: null as Video | null, kick: { x: 0, y: 0 }, bite: 0, lastMouse: 0, held: '' as string, retarget: null as null | { dx: number; dy: number; dash: boolean },
    coast: null as null | { dx: number; dy: number; left: number; wait: number; gap: number },
  })
  live.current.playing = playing

  const setFocus = useCallback((f: Focus, dx: number, dy: number, repeat = 0, silent = false) => {
    const L = live.current
    if (L.focus.row === f.row && L.focus.col === f.col) return
    L.focus = f
    L.retarget = { dx, dy, dash: repeat >= 3 }
    setFocusState(f)
    const v = videoAt(f)
    if (v) {
      setSubject(v)
      heroCanvas.current?.animate([{ opacity: 0.2, transform: 'scale(1.07)' }, { opacity: 0.9, transform: 'scale(1)' }], { duration: 560, easing: 'cubic-bezier(.2, .8, .2, 1)' })
    }
    if (!silent) sfx.move(f.col - 2)
    // 蹴り出した場所に火花が残る
    const cur = cursorRef.current, root = rootRef.current
    if (cur && root && (dx || dy)) {
      const cr = cur.getBoundingClientRect(), rr = root.getBoundingClientRect()
      const ox = (dx > 0 ? cr.left : dx < 0 ? cr.right : cr.left + cr.width / 2) - rr.left, oy = (dy > 0 ? cr.top : dy < 0 ? cr.bottom : cr.top + cr.height / 2) - rr.top
      sparkEls.current.forEach((sp, i) => {
        if (!sp) return
        const spread = (i / 7 - 0.5) * (dx ? cr.height : cr.width) * 0.9, back = 30 + ((i * 37) % 50)
        const x0 = ox + (dy ? spread : 0), y0 = oy + (dx ? spread : 0)
        sp.animate([{ transform: `translate(${x0}px, ${y0}px) scale(1)`, opacity: 1 }, { transform: `translate(${x0 - dx * back}px, ${y0 - dy * back + (dx ? (i % 2 ? -14 : 14) : 0)}px) scale(0)`, opacity: 0 }], { duration: 380 + i * 30, easing: 'cubic-bezier(.1, .8, .3, 1)' })
      })
    }
    const el = els.current.get(key(f))
    if (el) {
      if (document.activeElement !== el) el.focus({ preventScroll: true })
      // 着地: カーソルに押されてタイルが少し動く
      const inner = el.querySelector('.lc-thumb') ?? el
      inner.animate([{ transform: `translate(${dx * 12}px, ${dy * 12}px)` }, { transform: 'translate(0, 0)' }], { duration: 380, easing: 'cubic-bezier(.2, 1.9, .4, 1)' })
    }
  }, [])

  const bump = useCallback((dx: number, dy: number) => {
    const L = live.current
    L.kick = { x: dx, y: dy }
    L.coast = null
    sfx.bump()
    buzz(22)
    const target = dx ? rowEls.current[L.focus.row] : shelvesRef.current
    target?.animate([{ transform: 'translate(0, 0)' }, { transform: `translate(${dx * 16}px, ${dy * 12}px)` }, { transform: 'translate(0, 0)' }], { duration: 300, easing: 'cubic-bezier(.3, 1.6, .5, 1)' })
  }, [])

  const move = useCallback((dx: number, dy: number, repeat = 0) => {
    const L = live.current
    if (L.playing) return
    const { row, col } = L.focus
    if (dx) {
      const nc = col + dx
      if (nc < 0 || nc >= countOf(row)) { if (!repeat) bump(dx, 0); return }
      setFocus({ row, col: nc }, dx, 0, repeat)
    } else if (dy) {
      const nr = row + dy
      if (nr < 0 || nr >= ROWS) { if (!repeat) bump(0, dy); return }
      const cur = els.current.get(key(L.focus))?.getBoundingClientRect()
      const cx = cur ? cur.left + cur.width / 2 : 0
      let best = 0, bd = Infinity
      for (let c = 0; c < countOf(nr); c++) {
        const r = els.current.get(key({ row: nr, col: c }))?.getBoundingClientRect()
        if (!r) continue
        const d = Math.abs(r.left + r.width / 2 - cx)
        if (d < bd) { bd = d; best = c }
      }
      setFocus({ row: nr, col: best }, 0, dy, repeat)
    }
  }, [bump, setFocus])

  const confirm = useCallback(() => {
    const L = live.current
    if (L.playing) return
    L.bite = 1
    const el = els.current.get(key(L.focus))
    el?.animate([{ transform: 'scale(.93)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.2, 2, .4, 1)', composite: 'add' })
    if (L.focus.row === 0) {
      setChip(L.focus.col); sfx.confirm()
      el?.animate([{ boxShadow: '0 0 0 0 rgba(255,210,74,.9)' }, { boxShadow: '0 0 0 22px rgba(255,210,74,0)' }], { duration: 520, easing: 'ease-out' })
      return
    }
    const v = videoAt(L.focus)
    const root = rootRef.current
    if (el && root) {
      const r = el.getBoundingClientRect(), rr = root.getBoundingClientRect()
      setOrigin({ x: ((r.left + r.width / 2 - rr.left) / rr.width) * 100, y: ((r.top + r.height * 0.4 - rr.top) / rr.height) * 100 })
    }
    sfx.success()
    window.setTimeout(() => setPlaying(v), 140)
  }, [])
  const back = useCallback(() => {
    if (!live.current.playing) return
    sfx.cancel()
    setPlaying(null)
    els.current.get(key(live.current.focus))?.focus({ preventScroll: true })
  }, [])

  // --- 棚の送り: 選んだタイルが必ず見える位置へ ---
  useLayoutEffect(() => {
    if (focus.row === 0) { setShelfY(0); return }
    const s = focus.row - 1
    const row = rowEls.current[focus.row], track = trackEls.current[s], el = els.current.get(key(focus))
    if (!row || !track || !el) return
    const vw = row.clientWidth, pad0 = parseFloat(getComputedStyle(track).paddingLeft) || 0
    const left = el.offsetLeft, right = left + el.offsetWidth
    setOffsets((o) => {
      let off = o[s]
      const peek = Math.min(90, vw * 0.16)
      if (left - off < pad0) off = left - pad0
      if (right - off > vw - peek) off = right - (vw - peek)
      off = clamp(off, 0, Math.max(0, track.scrollWidth - vw))
      if (off === o[s]) return o
      const n = o.slice(); n[s] = off; return n
    })
    setShelfY(row.offsetTop)
  }, [focus, size.w, size.h])

  // --- 最初に全サムネイルを 1 枚ずつ描く ---
  useEffect(() => {
    for (const shelf of SHELVES) for (const v of shelf.items) {
      const c = canvases.current.get(v.id)
      if (c) drawArt(c, v.style, v.id, v.id * 1.37)
    }
    // 一覧に並んでいるときは、表示されただけでページのフォーカスを奪わない
    if (isSolo) els.current.get(key(live.current.focus))?.focus({ preventScroll: true })
  }, [])

  // --- 毎フレーム: カーソルの体、選ばれた絵のアニメーション、入力 ---
  useEffect(() => {
    const root = rootRef.current!
    const L = new Spring(0, 0, 300, 22), T = new Spring(0, 0, 300, 22), R = new Spring(0, 0, 300, 22), B = new Spring(0, 0, 300, 22)
    const tailX = new Spring(0, 0, 110, 9.5), tailY = new Spring(0, 0, 110, 9.5)
    const tune = (s: Spring, k: number, zeta: number) => { s.stiffness = k; s.damping = 2 * zeta * Math.sqrt(k) }
    const ga = { l: 0, t: 0, r: 0, b: 0 }, gb = { l: 0, t: 0, r: 0, b: 0 }
    let first = true, radius = 16, blink = 2.5, frame = 0, raf = 0, last = performance.now()
    const t0 = last
    const padReader = new PadReader(() => rootRef.current), padRep = new DirRepeater(0.3, 0.13, 0.055), keyRep = new DirRepeater(0.3, 0.13, 0.055)
    let padSeen = false
    const KEYDIR: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000
      last = now
      frame++
      const S = live.current

      // 入力 (押しっぱなしの加速はここで作る)
      const kd = KEYDIR[S.held]
      const km = kd ? keyRep.step(kd[0], kd[1], dt) : keyRep.step(0, 0, dt)
      if (km) move(km.dx, km.dy, km.repeat)
      // はじいたあとの惰性: 間隔を伸ばしながら数歩走って止まる
      const co = S.coast
      if (co) {
        co.wait -= dt
        if (co.wait <= 0) {
          move(co.dx, co.dy, 0)
          co.left--
          co.gap *= 1.32
          co.wait = co.gap
          if (co.left <= 0) S.coast = null
        }
      }
      const p = padReader.poll()
      if (p.connected !== padSeen) { padSeen = p.connected; setPad(p.connected) }
      if (p.connected) {
        const pm = padRep.step(p.dx, p.dy, dt)
        if (pm) { setInputKind('pad'); move(pm.dx, pm.dy, pm.repeat) }
        if (p.pressed(PAD.A)) confirm()
        if (p.pressed(PAD.B)) back()
        if (S.kick.x || S.kick.y) padReader.rumble(70, 0.5, 0.3)
      }

      // カーソルの体: 進む側の辺は硬く速く、後ろの辺は柔らかく遅い
      if (S.retarget) {
        const { dx, dy, dash } = S.retarget
        const lead = dash ? 950 : 600, trail = dash ? 300 : 150, side = 330
        tune(L, dx < 0 ? lead : dx > 0 ? trail : side, dx < 0 ? 0.8 : dx > 0 ? 0.46 : 0.6)
        tune(R, dx > 0 ? lead : dx < 0 ? trail : side, dx > 0 ? 0.8 : dx < 0 ? 0.46 : 0.6)
        tune(T, dy < 0 ? lead : dy > 0 ? trail : side, dy < 0 ? 0.8 : dy > 0 ? 0.46 : 0.6)
        tune(B, dy > 0 ? lead : dy < 0 ? trail : side, dy > 0 ? 0.8 : dy < 0 ? 0.46 : 0.6)
        S.retarget = null
      }
      const el = els.current.get(key(S.focus))
      const cur = cursorRef.current
      if (el && cur) {
        const rr = root.getBoundingClientRect(), r = el.getBoundingClientRect()
        const isChip = S.focus.row === 0
        const padPx = isChip ? 5 : 8
        const breathe = Math.sin(t * 2.3) * 1.6
        const bite = S.bite > 0 ? -9 * S.bite : 0
        S.bite = Math.max(0, S.bite - dt * 7)
        L.target = r.left - rr.left - padPx - breathe - bite
        T.target = r.top - rr.top - padPx - breathe - bite
        R.target = r.right - rr.left + padPx + breathe + bite
        B.target = (isChip ? r.bottom : r.top + (el.querySelector('.lc-thumb') as HTMLElement).offsetHeight * (r.height / el.offsetHeight)) - rr.top + padPx + breathe + bite
        if (first) { L.snap(L.target); T.snap(T.target); R.snap(R.target); B.snap(B.target); tailX.snap(R.target); tailY.snap(B.target); Object.assign(ga, { l: L.x, t: T.x, r: R.x, b: B.x }); Object.assign(gb, ga); first = false }
        // 端にぶつかった: 体ごと突っ込んで戻る
        if (S.kick.x || S.kick.y) {
          L.v += S.kick.x * 1500; R.v += S.kick.x * 1500; T.v += S.kick.y * 1300; B.v += S.kick.y * 1300
          if (S.kick.x > 0) L.v += 900; if (S.kick.x < 0) R.v -= 900
          if (S.kick.y > 0) T.v += 800; if (S.kick.y < 0) B.v -= 800
          S.kick = { x: 0, y: 0 }
        }
        // ときどき身じろぎする
        blink -= dt
        if (blink <= 0) { blink = 3 + Math.random() * 3; L.v += 130; R.v -= 130; T.v -= 70; B.v += 70 }
        L.step(dt); T.step(dt); R.step(dt); B.step(dt)
        const w = Math.max(14, R.x - L.x), h = Math.max(14, B.x - T.x)
        const vx = (L.v + R.v) / 2, vy = (T.v + B.v) / 2, speed = Math.hypot(vx, vy)
        radius = damp(radius, isChip ? 22 : 18, 12, dt)
        cur.style.transform = `translate(${L.x.toFixed(1)}px, ${T.x.toFixed(1)}px) skewX(${clamp(-vx * 0.006, -9, 9).toFixed(2)}deg)`
        cur.style.width = `${w.toFixed(1)}px`
        cur.style.height = `${h.toFixed(1)}px`
        cur.style.borderRadius = `${radius.toFixed(1)}px`
        cur.style.setProperty('--speed', clamp(speed / 1400, 0, 1).toFixed(3))
        // 残像
        const lag = (g: typeof ga, rate: number, ref: HTMLDivElement | null, op: number) => {
          const k = 1 - Math.exp(-rate * dt)
          g.l += (L.x - g.l) * k; g.t += (T.x - g.t) * k; g.r += (R.x - g.r) * k; g.b += (B.x - g.b) * k
          if (!ref) return
          ref.style.transform = `translate(${g.l.toFixed(1)}px, ${g.t.toFixed(1)}px)`
          ref.style.width = `${Math.max(10, g.r - g.l).toFixed(1)}px`
          ref.style.height = `${Math.max(10, g.b - g.t).toFixed(1)}px`
          ref.style.borderRadius = `${radius.toFixed(1)}px`
          ref.style.opacity = (clamp(speed / 900, 0, 1) * op).toFixed(3)
        }
        lag(ga, 17, ghostA.current, 0.5)
        lag(gb, 9, ghostB.current, 0.28)
        // しっぽ (操作の札) は遅れてついてくる
        // 狭い画面では題名を隠さないよう、絵の右上の内側に置く
        const inside = root.clientWidth < 760
        tailX.target = R.x - (inside ? 14 : 6); tailY.target = inside ? T.x + 14 : B.x + 8
        tailX.step(dt); tailY.step(dt)
        if (tailRef.current) tailRef.current.style.transform = `translate(${tailX.x.toFixed(1)}px, ${tailY.x.toFixed(1)}px) translateX(-100%) rotate(${clamp((tailX.v) * 0.012, -14, 14).toFixed(1)}deg)`
      }

      // 絵は選ばれたものだけ動かす (交互に描いて負荷を半分にする)
      const v = videoAt(S.focus)
      if (S.playing) {
        const pc = playerCanvas.current
        if (pc) {
          const w = Math.round(root.clientWidth / 2), h = Math.round(root.clientHeight / 2)
          if (pc.width !== w || pc.height !== h) { pc.width = w; pc.height = h }
          drawArt(pc, S.playing.style, S.playing.id, S.playing.id * 1.37 + t)
        }
        if (playBar.current) playBar.current.style.transform = `scaleX(${(((S.playing.progress ?? 0.04) + t * 0.004) % 1).toFixed(4)})`
      } else if (frame % 2 === 0) {
        if (v) { const c = canvases.current.get(v.id); if (c) drawArt(c, v.style, v.id, v.id * 1.37 + t) }
      } else if (heroCanvas.current) {
        const sv = v ?? subjectRef.current
        drawArt(heroCanvas.current, sv.style, sv.id, sv.id * 1.37 + t)
      }
    }
    raf = requestAnimationFrame(loop)

    const down = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (KEYDIR[e.key]) {
        e.preventDefault()
        // 最初の一歩はすぐ動かす。押しっぱなしの連続はループ側で作る
        if (!e.repeat) { const [dx, dy] = KEYDIR[e.key]; live.current.held = e.key; keyRep.prime(dx, dy); move(dx, dy, 0) }
        return
      }
      if (e.key === 'Escape' || e.key === 'Backspace') { if (live.current.playing) { e.preventDefault(); back() } }
    }
    const up = (e: KeyboardEvent) => { if (live.current.held === e.key) live.current.held = '' }
    const blur = () => { live.current.held = '' }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); sfx.dispose() }
  }, [back, confirm, move])
  const subjectRef = useRef(subject)
  subjectRef.current = subject

  // --- マウス・ホイール・スワイプ ---
  const hover = (f: Focus) => (e: React.MouseEvent) => {
    if (e.movementX === 0 && e.movementY === 0) return
    const c = live.current.focus
    if (c.row === f.row && c.col === f.col) return
    const a = els.current.get(key(c))?.getBoundingClientRect(), b = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const ddx = a ? b.left - a.left : 0, ddy = a ? b.top - a.top : 0
    setFocus(f, Math.abs(ddx) >= Math.abs(ddy) ? Math.sign(ddx) : 0, Math.abs(ddy) > Math.abs(ddx) ? Math.sign(ddy) : 0)
  }
  const wheelAcc = useRef({ v: 0, t: 0 })
  const onWheel = (e: React.WheelEvent) => {
    if (!canTakeWheel(rootRef.current)) return
    const now = performance.now(), a = wheelAcc.current
    if (now - a.t < 170) return
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    a.v += d
    if (Math.abs(a.v) < 50) return
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) move(Math.sign(a.v), 0); else move(0, Math.sign(a.v))
    a.v = 0; a.t = now
  }
  // --- 指: なぞった分だけカーソルが 1 枚ずつ進み (指を離す前から動く)、はじくと惰性で走る ---
  const STEP_X = 58, STEP_Y = 78
  const trace = useRef<{ x: number; y: number; ax: number; ay: number; t: number; vx: number; vy: number; moved: boolean } | null>(null)
  const suppressClick = useRef(0)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || live.current.playing) return
    live.current.coast = null
    trace.current = { x: e.clientX, y: e.clientY, ax: 0, ay: 0, t: performance.now(), vx: 0, vy: 0, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const tr = trace.current
    if (!tr || e.pointerType === 'mouse') return
    const now = performance.now(), dx = e.clientX - tr.x, dy = e.clientY - tr.y, dtm = Math.max(1, now - tr.t)
    tr.x = e.clientX; tr.y = e.clientY; tr.t = now
    tr.vx = tr.vx * 0.6 + (dx / dtm) * 0.4; tr.vy = tr.vy * 0.6 + (dy / dtm) * 0.4
    // その瞬間に大きく動いた軸だけを数える (斜めにずれても行が変わらない)
    if (Math.abs(dx) >= Math.abs(dy)) tr.ax += dx; else tr.ay += dy
    let guard = 0
    while (Math.abs(tr.ax) >= STEP_X && guard++ < 6) { const sg = Math.sign(tr.ax); tr.ax -= sg * STEP_X; tr.ay = 0; tr.moved = true; move(-sg, 0); buzz(5) }
    while (Math.abs(tr.ay) >= STEP_Y && guard++ < 6) { const sg = Math.sign(tr.ay); tr.ay -= sg * STEP_Y; tr.ax = 0; tr.moved = true; move(0, -sg); buzz(5) }
    if (tr.moved && !traced) setTraced(true)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const tr = trace.current
    trace.current = null
    if (!tr || e.pointerType === 'mouse' || !tr.moved) return
    suppressClick.current = performance.now()
    const horizontal = Math.abs(tr.vx) >= Math.abs(tr.vy)
    const v = horizontal ? tr.vx : tr.vy // px / ms
    if (performance.now() - tr.t < 90 && Math.abs(v) > (horizontal ? 0.55 : 0.9)) {
      const n = clamp(Math.round(Math.abs(v) * (horizontal ? 2.6 : 1.1)), 1, horizontal ? 6 : 2)
      live.current.coast = { dx: horizontal ? -Math.sign(v) : 0, dy: horizontal ? 0 : -Math.sign(v), left: n, wait: 0.05, gap: 0.07 }
    }
  }
  const onActivate = (f: Focus) => (e: React.MouseEvent) => {
    if (performance.now() - suppressClick.current < 350) return
    const c = live.current.focus
    const same = c.row === f.row && c.col === f.col
    if (same) { confirm(); return }
    const a = els.current.get(key(c))?.getBoundingClientRect(), b = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const ddx = a ? b.left - a.left : 0, ddy = a ? b.top - a.top : 0
    setFocus(f, Math.abs(ddx) >= Math.abs(ddy) ? Math.sign(ddx) : 0, Math.abs(ddy) > Math.abs(ddx) ? Math.sign(ddy) : 0)
    // 指には「乗せるだけ」が無いので、たたいた札へカーソルが跳び、着地したらそのまま決まる
    const viaTouch = (e.nativeEvent as PointerEvent).pointerType === 'touch' || (e.nativeEvent as PointerEvent).pointerType === 'pen'
    if (!viaTouch) { confirm(); return }
    window.setTimeout(() => { const n = live.current.focus; if (n.row === f.row && n.col === f.col) confirm() }, f.row === 0 ? 120 : 300)
  }

  const heroV = subject
  const tailLabel = focus.row === 0 ? '絞り込む' : '再生'
  const touchUi = input === 'touch'

  return (
    <div ref={rootRef} className={`claude-living-cursor ${playing ? 'is-playing' : ''} ${narrow ? 'is-narrow' : ''}`} onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { trace.current = null }}>
      <section className="lc-hero">
        <canvas ref={heroCanvas} width={800} height={360} className="lc-hero-art" />
        <div className="lc-hero-text" key={heroV.id}>
          <p className="lc-hero-ch">{heroV.ch}<span>{heroV.len}</span><span>{heroV.views}</span></p>
          <h2>{heroV.title}</h2>
          <p className="lc-hero-desc">{heroV.desc}</p>
        </div>
      </section>

      <header className="lc-bar" ref={(el) => { rowEls.current[0] = el }}>
        <b className="lc-logo"><i />ともしび</b>
        <nav className="lc-chips">
          {CHIPS.map((c, i) => {
            const f = { row: 0, col: i }
            return (
              <button key={c} type="button" className={`lc-chip ${chip === i ? 'is-set' : ''} ${focus.row === 0 && focus.col === i ? 'is-focus' : ''}`}
                ref={(el) => { if (el) els.current.set(key(f), el); else els.current.delete(key(f)) }}
                onFocus={() => setFocus(f, 0, 0, 0, true)} onMouseMove={hover(f)} onClick={onActivate(f)}>{c}</button>
            )
          })}
        </nav>
        <span className={`lc-pad ${pad ? 'is-on' : ''}`}>{pad ? 'ゲームパッド接続中' : touchUi ? 'タッチ操作' : 'キーボード操作'}</span>
        <SoundToggle className="lc-sound" />
      </header>

      <div className="lc-shelves" ref={shelvesRef}>
        <div className="lc-shelves-inner" style={{ transform: `translateY(${-shelfY}px)` }}>
          {SHELVES.map((shelf, s) => (
            <div key={shelf.name} className={`lc-row ${focus.row === s + 1 ? 'is-current' : ''} ${focus.row > s + 1 ? 'is-past' : ''}`} ref={(el) => { rowEls.current[s + 1] = el }}>
              <h3>{shelf.name}<span>{shelf.note}</span></h3>
              <div className="lc-track" ref={(el) => { trackEls.current[s] = el }} style={{ transform: `translateX(${-offsets[s]}px)` }}>
                {shelf.items.map((v, i) => {
                  const f = { row: s + 1, col: i }
                  const on = focus.row === f.row && focus.col === i
                  const d = focus.row === f.row ? i - focus.col : 0
                  return (
                    <button key={v.id} type="button" className={`lc-tile ${on ? 'is-focus' : ''}`} style={{ ['--push' as string]: d === 0 ? 0 : Math.sign(d) * (Math.abs(d) === 1 ? 1 : 0.45) }}
                      ref={(el) => { if (el) els.current.set(key(f), el); else els.current.delete(key(f)) }}
                      onFocus={() => setFocus(f, 0, 0, 0, true)} onMouseMove={hover(f)} onClick={onActivate(f)}>
                      <span className="lc-thumb">
                        <canvas width={320} height={180} ref={(el) => { if (el) canvases.current.set(v.id, el); else canvases.current.delete(v.id) }} />
                        <i className="lc-len">{v.len}</i>
                        {v.progress != null && <i className="lc-prog"><i style={{ width: `${v.progress * 100}%` }} /></i>}
                      </span>
                      <span className="lc-title">{v.title}</span>
                      <span className="lc-meta">{v.ch} ・ {v.views}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="lc-sparks" aria-hidden>{Array.from({ length: 8 }, (_, i) => <i key={i} ref={(el) => { sparkEls.current[i] = el }} />)}</div>
      <div ref={ghostB} className="lc-ghost" aria-hidden />
      <div ref={ghostA} className="lc-ghost" aria-hidden />
      <div ref={cursorRef} className="lc-cursor" aria-hidden><i /><i /><i /><i /></div>
      <div ref={tailRef} className="lc-tail" aria-hidden><span>{touchUi ? <i className="lc-tap" /> : <kbd>{pad ? 'A' : 'Enter'}</kbd>}{touchUi ? `たたいて${tailLabel}` : tailLabel}</span></div>

      {touchUi
        ? !traced && !playing && <div className="lc-prompt is-touch" aria-hidden><span><i className="lc-swipe" />なぞると 1 枚ずつ進む ・ はじくと走る</span></div>
        : <div className="lc-prompt" aria-hidden><span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd>動かす (押しっぱなしで加速)</span></div>}

      <section className="lc-player" style={{ ['--ox' as string]: `${origin.x}%`, ['--oy' as string]: `${origin.y}%` }} aria-hidden={!playing}>
        <canvas ref={playerCanvas} />
        {playing && (
          <div className="lc-player-ui">
            <p>{playing.ch} ・ {playing.len}</p>
            <h2>{playing.title}</h2>
            <div className="lc-player-bar"><i ref={playBar} /></div>
            <button type="button" onClick={back}>{!touchUi && <kbd>{pad ? 'B' : 'Esc'}</kbd>}一覧に戻る</button>
          </div>
        )}
      </section>
    </div>
  )
}
