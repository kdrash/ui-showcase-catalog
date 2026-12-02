import { canTakeWheel, isDemoActive, useDemoActive } from '../_shared/active'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { clamp, isTyping } from '../_shared/util'
import { PAD, PadReader } from '../_shared/pad'
import { SoundToggle } from '../_shared/SoundToggle'
import { DOC_TITLE } from './data'
import { CHAPTERS, DX, DY, GH, GW, HUES, buildMaze } from './maze'
import { drawView } from './sketch'
import type { Cam } from './sketch'
import { cellAt, drawMap } from './map'
import { PaperSound } from './sound'
import './style.css'


const maze = buildMaze()
const TOTAL = maze.cells.length
type Act = 'F' | 'B' | 'L' | 'R'
interface Anim { kind: 'step' | 'turn' | 'bump'; x0: number; y0: number; x1: number; y1: number; a0: number; a1: number; t: number; dur: number; to: number; fast: boolean; back?: boolean }
interface Ui { cell: number; running: boolean; banner: null | { n: number; ch: number }; seen: boolean[]; inked: number; known: number; done: boolean; opened: number[]; dwell: boolean }
interface Api { act: (a: Act) => void; runTo: (id: number, known: boolean) => void; copy: () => void }
const dirTo = (a: number, b: number) => [0, 1, 2, 3].find((d) => maze.cells[a].x + DX[d] === maze.cells[b].x && maze.cells[a].y + DY[d] === maze.cells[b].y) ?? 0
const readTime = (id: number) => { const c = maze.cells[id]; return clamp(0.5 + (c.text.length + c.items.join('').length) * 0.018, 1.1, 3.4) }

export default function CompassReader() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const viewRef = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<HTMLCanvasElement>(null)
  const miniRef = useRef<HTMLCanvasElement>(null)
  const roseRef = useRef<SVGSVGElement>(null)
  const scrapRef = useRef<HTMLElement>(null)
  const api = useRef<Api | null>(null)
  const mapGeo = useRef({ cell: 48, ox: 0, oy: 0 })
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null)
  const walkT = useRef(0)
  const [ui, setUi] = useState<Ui>({ cell: 0, running: false, banner: null, seen: CHAPTERS.map(() => false), inked: 0, known: 1, done: false, opened: [], dwell: false })
  const [mapOpen, setMapOpen] = useState(false)

  useEffect(() => {
    const root = rootRef.current!, view = viewRef.current!, mapC = mapRef.current!, mini = miniRef.current!
    const vc = view.getContext('2d')!, mc = mapC.getContext('2d')!, nc = mini.getContext('2d')!
    const snd = new PaperSound()
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    let RM = mq.matches
    const onMq = () => { RM = mq.matches }
    mq.addEventListener('change', onMq)

    const f0 = dirTo(0, 1)
    const E = {
      pos: 0, face: f0, heading: 1, cam: { x: maze.cells[0].x + 0.5, y: maze.cells[0].y + 0.5, yaw: (f0 * Math.PI) / 2, bob: 0 } as Cam,
      anim: null as Anim | null, queue: [] as Act[], run: [] as number[], running: false, goal: -1,
      state: new Uint8Array(TOTAL), pen: new Float32Array(TOTAL), ink: new Float32Array(TOTAL), chap: new Float32Array(CHAPTERS.length),
      dwell: 0, manual: false, autoTurn: -1, opened: new Set<number>(), banner: null as null | { n: number; ch: number; t: number }, n: 0, done: false,
    }
    E.state[0] = 1; E.pen[0] = 1

    function arrive(id: number, passing: boolean, back: boolean) {
      E.pos = id; E.dwell = 0; E.manual = false
      const c = maze.cells[id]
      // 着いたら、道の続く方を向く (角を曲がるたびに壁と向き合わないように)。後ずさりのときは向きを変えない
      if (!passing && !back && c.main >= 0) { const d = [0, 1, 2, 3].find((q) => c.open[q] && maze.cells[maze.neighbor(c, q)].main === c.main + E.heading); if (d != null && d !== E.face) E.autoTurn = d }
      if (!E.state[id]) { E.state[id] = 1; E.pen[id] = 0.001; if (!passing) snd.pencil() }
      if (c.kind !== 'title' && !E.chap[c.chapter]) { E.chap[c.chapter] = 0.001; E.banner = { n: ++E.n, ch: c.chapter, t: 0 }; snd.found() }
    }
    const yawOf = (f: number) => (f * Math.PI) / 2
    function turnTo(f: number, fast: boolean) {
      let a1 = yawOf(f)
      while (a1 - E.cam.yaw > Math.PI) a1 -= Math.PI * 2
      while (a1 - E.cam.yaw < -Math.PI) a1 += Math.PI * 2
      E.face = f
      E.anim = { kind: 'turn', x0: E.cam.x, y0: E.cam.y, x1: E.cam.x, y1: E.cam.y, a0: E.cam.yaw, a1, t: 0, dur: RM ? 0.001 : fast ? 0.1 : 0.24, to: -1, fast }
    }
    function stepTo(id: number, fast: boolean, back = false) {
      const c = maze.cells[id]
      E.anim = { kind: 'step', x0: E.cam.x, y0: E.cam.y, x1: c.x + 0.5, y1: c.y + 0.5, a0: E.cam.yaw, a1: E.cam.yaw, t: 0, dur: RM ? 0.001 : fast ? 0.12 : 0.34, to: id, fast, back }
      snd.step(fast)
    }
    /** 道なりに進む先: 正面が開いていればそこ。行き止まりなら、来た道以外で開いている方へ曲がる */
    function forward() {
      const c = maze.cells[E.pos]
      // 自分で向きを変えていなければ、分かれ道では本筋を選ぶ (脇の小部屋へは、そちらを向いてから進む)
      if (!E.manual && c.main >= 0) {
        const m = [0, 1, 2, 3].find((q) => c.open[q] && maze.cells[maze.neighbor(c, q)].main === c.main + E.heading)
        if (m != null && m !== E.face) { turnTo(m, false); E.queue.unshift('F'); return }
      }
      const ahead = maze.neighbor(c, E.face)
      if (ahead >= 0) { if (maze.cells[ahead].main >= 0 && c.main >= 0) E.heading = maze.cells[ahead].main > c.main ? 1 : -1; stepTo(ahead, false); return }
      const back = (E.face + 2) % 4
      const opts = [0, 1, 2, 3].filter((d) => d !== back && c.open[d])
      const want = c.main >= 0 ? opts.find((q) => maze.cells[maze.neighbor(c, q)].main === c.main + E.heading) : undefined
      const d = want ?? (opts.length ? opts[0] : c.open[back] ? back : -1)
      if (d < 0) { E.anim = { kind: 'bump', x0: E.cam.x, y0: E.cam.y, x1: E.cam.x, y1: E.cam.y, a0: E.cam.yaw, a1: E.cam.yaw, t: 0, dur: 0.22, to: -1, fast: false }; snd.bump(); return }
      turnTo(d, false); E.queue.unshift('F')
    }
    /** 読んできた順に 1 マス戻る (向きはそのまま、後ずさり) */
    function backward() {
      const c = maze.cells[E.pos]
      const prev = c.main < 0 ? c.host : c.main > 0 ? c.main - 1 : -1
      if (prev < 0) { E.anim = { kind: 'bump', x0: E.cam.x, y0: E.cam.y, x1: E.cam.x, y1: E.cam.y, a0: E.cam.yaw, a1: E.cam.yaw, t: 0, dur: 0.22, to: -1, fast: false }; snd.bump(); return }
      const want = (dirTo(E.pos, prev) + 2) % 4
      if (E.face !== want) { turnTo(want, false); E.queue.unshift('B'); return }
      E.heading = 1
      stepTo(prev, false, true)
    }
    api.current = {
      act: (a) => { E.autoTurn = a === 'L' || a === 'R' ? -1 : E.autoTurn; if (E.running) { E.run = []; E.running = false; E.goal = -1 } if (E.queue.length < 2) E.queue.push(a) },
      runTo: (id, known) => {
        if (maze.cells[id].main < 0 && !E.state[id]) return // 下絵に載っていない小部屋へは、見つけるまで走れない
        if (id === E.pos) return
        const r = maze.route(E.pos, id, known ? (k) => E.state[k] > 0 : undefined)
        if (!r) return
        E.run = r; E.running = true; E.goal = id; E.queue = []
      },
      copy: () => {
        const c = maze.cells[E.pos]
        if (c.kind !== 'code') return
        E.opened.add(c.id); snd.chest()
        try { navigator.clipboard?.writeText(c.text).catch(() => {}) } catch { /* 写せなくても宝箱は開く */ }
      },
    }

    const onKey = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return
      const k = e.key.toLowerCase(), a = api.current!
      if (k === 'arrowup' || k === 'w') { e.preventDefault(); a.act('F') }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); a.act('B') }
      else if (k === 'arrowleft' || k === 'a') { e.preventDefault(); a.act('L') }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); a.act('R') }
      else if (k === 'c') a.copy()
      else if (k === 'm') setMapOpen((v) => !v)
      else if (k === 'escape') setMapOpen(false)
      else if (k >= '1' && k <= '9') a.runTo(maze.firstOf[Number(k) - 1], false)
    }
    window.addEventListener('keydown', onKey)
    // ホイール = 読み進める。紙片の中がまだ送れるときは、先にそちらを送る
    let wheelAt = 0
    const onWheel = (e: WheelEvent) => {
      if (!canTakeWheel(rootRef.current)) return
      if ((e.target as Element | null)?.closest?.('.cr-map')) return
      const sc = scrapRef.current, down = e.deltaY > 0
      if (sc && (e.target as Element | null)?.closest?.('.cr-scrap') && (down ? sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2 : sc.scrollTop > 0)) return
      e.preventDefault()
      const now = performance.now()
      if (now - wheelAt < 380 || Math.abs(e.deltaY) < 4) return
      wheelAt = now
      api.current?.act(down ? 'F' : 'B')
    }
    root.addEventListener('wheel', onWheel, { passive: false })

    const pad = new PadReader(() => rootRef.current)
    let raf = 0, last = performance.now(), lastSig = '', boil = 0, vw = 0, vh = 0, mw = 0, mh = 0, nw = 0, viewDirty = true, mapDirty = true, mapTick = 0, fw = 0, fh = 0, SC = 1
    const grid = { g: 16, bx: 0, by: 0, ready: false }
    const t0 = last
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = clamp((now - last) / 1000, 0.001, 0.05), t = Math.max(0, (now - t0) / 1000)
      last = now
      // 枠の大きさから全体の倍率を決める (ノートごと拡大する。キャンバスはその分だけ細かく描く)
      const rw = root.clientWidth, rh = root.clientHeight
      if (rw !== fw || rh !== fh) { fw = rw; fh = rh; if (rw && rh) { SC = rw < 640 ? clamp(Math.min(rw / 390, rh / 800), 0.8, 1.3) : clamp(Math.min(rw / 1280, rh / 800), 0.7, 1.8); root.style.setProperty('--s', SC.toFixed(3)); vw = 0; mw = 0; nw = 0 } }
      const dpr = Math.min((window.devicePixelRatio || 1) * SC, 3)
      if (view.clientWidth !== vw || view.clientHeight !== vh) { vw = view.clientWidth; vh = view.clientHeight; view.width = Math.round(vw * dpr); view.height = Math.round(vh * dpr); viewDirty = true }
      if (mapC.clientWidth !== mw || mapC.clientHeight !== mh) {
        mw = mapC.clientWidth; mh = mapC.clientHeight; mapC.width = Math.round(mw * dpr); mapC.height = Math.round(mh * dpr); mapDirty = true
        // 地図のマス目を、ページに刷ってある方眼の線に合わせる
        const g = parseFloat(getComputedStyle(root).getPropertyValue('--g')) || 16
        const page = mapC.closest('.cr-page')!.getBoundingClientRect(), r = mapC.getBoundingClientRect()
        const sc = r.width / (mapC.offsetWidth || 1) || 1
        const offX = (r.left - page.left) / sc, offY = (r.top - page.top) / sc
        grid.g = g; grid.bx = (g - (offX % g)) % g; grid.by = (g - (offY % g)) % g; grid.ready = false
      }
      // 地図は、描けている範囲がページいっぱいになる大きさで描く。歩いて範囲が広がると、一段ずつ引いていく
      if (mw && mh) {
        // 迷宮ぜんたいがページいっぱいに入る大きさ (下絵が最初から全部見えている)
        const x0 = 0, y0 = 0, x1 = GW - 1, y1 = GH - 1
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, g = grid.g
        const n = clamp(Math.floor(Math.min(mw / g / bw, mh / g / bh)), 2, 8), cell = n * g
        const snap = (want: number, base: number) => base + Math.round((want - base) / g) * g
        const tx = snap((mw - bw * cell) / 2 - x0 * cell, grid.bx), ty = snap((mh - bh * cell) / 2 - y0 * cell, grid.by)
        const G = mapGeo.current
        if (!grid.ready || RM) { grid.ready = true; G.cell = cell; G.ox = tx; G.oy = ty; mapDirty = true }
        else if (G.cell !== cell || G.ox !== tx || G.oy !== ty) {
          const k = 1 - Math.exp(-dt * 7)
          G.cell += (cell - G.cell) * k; G.ox += (tx - G.ox) * k; G.oy += (ty - G.oy) * k
          if (Math.abs(G.cell - cell) < 0.2 && Math.abs(G.ox - tx) < 0.5 && Math.abs(G.oy - ty) < 0.5) { G.cell = cell; G.ox = tx; G.oy = ty }
          mapDirty = true
        }
      }
      if (mini.clientWidth !== nw) { nw = mini.clientWidth; mini.width = mini.height = Math.round(nw * dpr); mapDirty = true }
      if (!vw || !vh) return

      const p = pad.poll()
      if (p.connected) {
        if (p.pressed(PAD.UP) || p.pressed(PAD.A)) api.current?.act('F')
        if (p.pressed(PAD.DOWN) || p.pressed(PAD.B)) api.current?.act('B')
        if (p.pressed(PAD.LEFT) || p.pressed(PAD.LB)) api.current?.act('L')
        if (p.pressed(PAD.RIGHT) || p.pressed(PAD.RB)) api.current?.act('R')
        if (p.pressed(PAD.X)) api.current?.copy()
      }

      // 動き: 1 マス進む・向きを変える・壁にぶつかる
      const A = E.anim
      if (A) {
        A.t = Math.min(1, A.t + dt / A.dur)
        const e = A.fast ? A.t : A.t < 0.5 ? 2 * A.t * A.t : 1 - Math.pow(-2 * A.t + 2, 2) / 2
        if (A.kind === 'bump') { const k = Math.sin(A.t * Math.PI) * 0.13; E.cam.x = A.x0 + DX[E.face] * k; E.cam.y = A.y0 + DY[E.face] * k }
        else { E.cam.x = A.x0 + (A.x1 - A.x0) * e; E.cam.y = A.y0 + (A.y1 - A.y0) * e; E.cam.yaw = A.a0 + (A.a1 - A.a0) * e }
        E.cam.bob = A.kind === 'step' && !RM ? Math.sin(A.t * Math.PI) * (A.fast ? 0.02 : 0.035) : 0
        if (A.t >= 1) { E.anim = null; E.cam.yaw = ((E.cam.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); if (A.kind === 'step') arrive(A.to, A.fast && E.run.length > 0, !!A.back) }
        viewDirty = true; mapDirty = true
      }
      if (!E.anim) {
        if (E.running) {
          const nx = E.run[0]
          if (nx == null) {
            // 走り終えたら、読む向き (先へ進む方) を向き直す
            E.running = false; E.goal = -1; E.heading = 1; snd.pencil()
            const c = maze.cells[E.pos], d = c.main >= 0 ? [0, 1, 2, 3].find((q) => c.open[q] && maze.cells[maze.neighbor(c, q)].main === c.main + 1) : undefined
            if (d != null && d !== E.face) E.autoTurn = d
          }
          else { const d = dirTo(E.pos, nx); if (d !== E.face) turnTo(d, true); else { E.run.shift(); const a = maze.cells[E.pos], b = maze.cells[nx]; if (a.main >= 0 && b.main >= 0) E.heading = b.main > a.main ? 1 : -1; stepTo(nx, true) } }
        } else if (E.autoTurn >= 0) { turnTo(E.autoTurn, false); E.autoTurn = -1 }
        else {
          const a = E.queue.shift()
          if (a === 'F') forward(); else if (a === 'B') backward(); else if (a === 'L') { E.manual = true; turnTo((E.face + 3) % 4, false) } else if (a === 'R') { E.manual = true; turnTo((E.face + 1) % 4, false) }
        }
      }
      // 立ち止まって読んだマスは、ペンでなぞられる
      if (!E.anim && !E.running && E.state[E.pos] === 1) {
        E.dwell += dt
        if (E.dwell > readTime(E.pos)) {
          E.state[E.pos] = 2; E.ink[E.pos] = 0.001; snd.ink()
          if (!E.done && E.state.every((s) => s === 2)) { E.done = true; snd.stamp() }
        }
      }
      for (let i = 0; i < TOTAL; i++) {
        if (E.pen[i] > 0 && E.pen[i] < 1) { E.pen[i] = RM ? 1 : Math.min(1, E.pen[i] + dt / 0.45); mapDirty = true }
        if (E.ink[i] > 0 && E.ink[i] < 1) { E.ink[i] = RM ? 1 : Math.min(1, E.ink[i] + dt / 0.6); mapDirty = true; viewDirty = true }
      }
      for (let i = 0; i < E.chap.length; i++) if (E.chap[i] > 0 && E.chap[i] < 1) { E.chap[i] = RM ? 1 : Math.min(1, E.chap[i] + dt / 0.9); mapDirty = true }
      if (E.banner) { E.banner.t += dt; if (E.banner.t > 2.6) E.banner = null }

      // 線は 1 秒に 3 回だけ引き直す (止まっていても、手描きの線がかすかに揺れる)
      const b = RM ? 0 : Math.floor(t * 3)
      if (b !== boil) { boil = b; viewDirty = true }
      if (viewDirty) {
        viewDirty = false
        vc.setTransform(dpr, 0, 0, dpr, 0, 0)
        drawView(vc, vw, vh, maze, E.cam, { read: E.state, boil: boil % 3, rm: RM, here: E.anim ? -1 : E.pos })
      }
      mapTick += dt
      if (mapDirty || mapTick > 0.5) {
        mapDirty = false; mapTick = 0
        const ms = { state: E.state, pen: E.pen, ink: E.ink, chap: E.chap, cam: E.cam, goal: E.goal, t, rm: RM }
        if (mw && mh) drawMap(mc, mw, mh, maze, ms, { ...mapGeo.current, dpr })
        if (nw) { const k = 26; drawMap(nc, nw, nw, maze, ms, { cell: k, ox: nw / 2 - E.cam.x * k, oy: nw / 2 - E.cam.y * k, dpr, paper: true }) }
      }
      if (roseRef.current) roseRef.current.style.transform = `rotate(${(-E.cam.yaw * 180) / Math.PI}deg)`
      if (scrapRef.current) scrapRef.current.style.setProperty('--dwell', E.state[E.pos] === 2 ? '1' : clamp(E.dwell / readTime(E.pos), 0, 1).toFixed(3))

      let inked = 0, known = 0
      for (let i = 0; i < TOTAL; i++) { if (E.state[i]) known++; if (E.state[i] === 2) inked++ }
      const u: Ui = { cell: E.pos, running: E.running, banner: E.banner && { n: E.banner.n, ch: E.banner.ch }, seen: Array.from(E.chap, (v) => v > 0), inked, known, done: E.done, opened: [...E.opened], dwell: E.state[E.pos] === 2 }
      const sig = JSON.stringify(u)
      if (sig !== lastSig) { lastSig = sig; setUi(u) }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      mq.removeEventListener('change', onMq)
      window.removeEventListener('keydown', onKey)
      root.removeEventListener('wheel', onWheel)
      window.clearInterval(walkT.current)
      api.current = null
      snd.dispose()
    }
  }, [])

  const cell = maze.cells[ui.cell]
  const hue = HUES[cell.chapter]
  const kindName = { title: '入口の貼り紙', p: '紙片', code: '宝箱の写し', note: '脇道の立て札', list: '板書き' }[cell.kind]
  const act = (a: Act) => api.current?.act(a)
  const tapMap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), sc = r.width / (e.currentTarget.offsetWidth || 1) || 1
    const id = cellAt(maze, (e.clientX - r.left) / sc, (e.clientY - r.top) / sc, mapGeo.current)
    if (id >= 0) { api.current?.runTo(id, false); setMapOpen(false) }
  }

  return (
    <div ref={rootRef} className={`claude-compass-reader ${mapOpen ? 'is-map' : ''} ${ui.running ? 'is-running' : ''}`} style={{ ['--hue' as string]: hue } as CSSProperties}>
      <div className="cr-stage">
      <div className="cr-book">
        <section className="cr-page cr-view">
          <header className="cr-head">
            <h1>{DOC_TITLE}</h1><span>迷宮の覚え書き</span>
            <SoundToggle className="cr-sound" />
          </header>
          <div className="cr-sketch" role="img" aria-label="迷宮の中の眺め"
            onPointerDown={(e) => { swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY } }}
            onPointerUp={(e) => {
              const s = swipe.current
              swipe.current = null
              if (!s || s.id !== e.pointerId) return
              const dx = e.clientX - s.x, dy = e.clientY - s.y
              if (Math.hypot(dx, dy) < 22) act('F'); else if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? 'L' : 'R'); else act(dy < 0 ? 'F' : 'B')
            }}
            onPointerCancel={() => { swipe.current = null }}>
            <canvas ref={viewRef} />
            <svg ref={roseRef} className="cr-rose" viewBox="-50 -50 100 100" aria-hidden>
              <circle r="40" /><path d="M0 -38 L8 0 L0 38 L-8 0 Z" /><path className="n" d="M0 -38 L8 0 L-8 0 Z" /><path d="M-38 0 L0 -6 L38 0 L0 6 Z" /><text y="-41">北</text>
            </svg>
            {ui.banner && (
              <p className="cr-found" key={ui.banner.n} style={{ ['--hue' as string]: HUES[ui.banner.ch] } as CSSProperties}>
                <small>第 {ui.banner.ch + 1} 章を見つけた</small>{CHAPTERS[ui.banner.ch]}
                <svg viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden><path d="M4 8 C60 2, 120 13, 180 6 S260 4, 296 9" /></svg>
              </p>
            )}
            {ui.running && <p className="cr-run">走り抜け中 — 鉛筆で道だけ写している</p>}
          </div>

          <article ref={scrapRef} className={`cr-scrap k-${cell.kind} ${ui.dwell ? 'is-read' : ''}`} key={cell.id} aria-live="polite">
            <i className="cr-tape" aria-hidden />
            <p className="cr-meta"><b>{cell.kind === 'title' ? '入口' : `第 ${cell.chapter + 1} 章 ${CHAPTERS[cell.chapter]}`}</b><span>{kindName}{cell.kind !== 'title' && ` ${cell.nth} / ${cell.of}`}</span>
              {cell.kind === 'code' && <button type="button" className="cr-copy" onClick={() => api.current?.copy()}>{ui.opened.includes(cell.id) ? '写した ✓' : '写す'}</button>}</p>
            {cell.kind === 'title' && <h2>{cell.items[0]}</h2>}
            {cell.kind === 'code'
              ? <pre>{cell.text}</pre>
              : cell.kind === 'list'
                ? <ul>{cell.items.map((t) => <li key={t}>{t}</li>)}</ul>
                : <p className="cr-text">{cell.text}</p>}
            <span className="cr-pen" aria-hidden><i /><em>{ui.dwell ? 'ペンでなぞった' : '立ち止まって読むと、ペンでなぞる'}</em></span>
          </article>

          <nav className="cr-pad" aria-label="歩く">
            <button type="button" className="l" aria-label="左を向く" onClick={() => act('L')}>↰</button>
            <button type="button" className="f" aria-label="1 マス進む (押し続けると歩き続ける)" onClick={() => act('F')}
              onPointerDown={() => { window.clearInterval(walkT.current); walkT.current = window.setInterval(() => act('F'), 420) }}
              onPointerUp={() => window.clearInterval(walkT.current)} onPointerLeave={() => window.clearInterval(walkT.current)} onPointerCancel={() => window.clearInterval(walkT.current)}>▲<small>進む</small></button>
            <button type="button" className="r" aria-label="右を向く" onClick={() => act('R')}>↱</button>
            <button type="button" className="b" aria-label="1 マス戻る" onClick={() => act('B')}>▼<small>戻る</small></button>
          </nav>
          <button type="button" className="cr-mini" onClick={() => setMapOpen(true)} aria-label="地図をひらく">
            <canvas ref={miniRef} /><span>地図をひらく</span>
          </button>
          <p className="cr-keys" aria-hidden><kbd>ホイール</kbd><kbd>↑</kbd>進む<kbd>↓</kbd>戻る<kbd>←</kbd><kbd>→</kbd>向き<kbd>1</kbd>–<kbd>9</kbd>章へ走る<kbd>C</kbd>写す</p>
        </section>

        <div className="cr-spine" aria-hidden />

        <section className="cr-page cr-map" aria-label="踏破図">
          <header className="cr-maphead">
            <h2>踏破図</h2>
            <p><b className="ink">ペン {ui.inked}</b><b className="pencil">鉛筆 {ui.known - ui.inked}</b><span>白紙 {TOTAL - ui.known}</span></p>
            <button type="button" className="cr-close" onClick={() => setMapOpen(false)}>もどる</button>
          </header>
          <div className="cr-mapwrap">
            <canvas ref={mapRef} onPointerUp={tapMap} />
            {ui.done && <b className="cr-stamp" aria-label="全踏破">踏破</b>}
          </div>
          <p className="cr-legend"><span><i className="d" />まだ歩いていない道 (押すと走る)</span><span><i className="a" />通っただけ (鉛筆)</span><span><i className="b" />読んだ (ペンと色鉛筆)</span><span><i className="c">？</i>見つけた脇道</span></p>
          <nav className="cr-tabs" aria-label="章へ走る">
            {CHAPTERS.map((name, i) => (
              <button key={name} type="button" className={`${ui.seen[i] ? 'is-seen' : ''} ${cell.chapter === i && cell.kind !== 'title' ? 'is-here' : ''}`} style={{ ['--c' as string]: HUES[i] } as CSSProperties} onClick={() => { api.current?.runTo(maze.firstOf[i], false); setMapOpen(false) }}>
                <b>{i + 1}</b><span>{name}</span>
              </button>
            ))}
          </nav>
        </section>
      </div>
      </div>
    </div>
  )
}
