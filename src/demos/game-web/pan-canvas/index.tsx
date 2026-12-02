import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { ArrowRight, Compass, Maximize2, Minimize2 } from 'lucide-react'
import { isDemoActive, useDemoActive } from '../_shared/active'
import { clamp, easeInOutCubic, easeOutBack, easeOutCubic, lerp, useReducedMotion } from '../_shared/motion'
import './pan-canvas.css'


type PageId = 'overview' | 'works' | 'philosophy' | 'team' | 'contact'
type CameraPhase = 'LOCKED' | 'PULLBACK' | 'PANNING' | 'SETTLE'

interface PageSpec {
  id: PageId
  keyNum: string
  label: string
  en: string
  x: number
  y: number
  rot: number
  coordLabel: string
}

const PAGES: PageSpec[] = [
  { id: 'overview', keyNum: '1', label: '概要', en: 'STUDIO', x: 0, y: 0, rot: 0, coordLabel: 'SEC-01 / X:+0000 Y:+0000' },
  { id: 'works', keyNum: '2', label: '実績', en: 'WORKS', x: 995, y: -70, rot: -1.0, coordLabel: 'SEC-02 / X:+0995 Y:-0070' },
  { id: 'philosophy', keyNum: '3', label: '思想', en: 'METHOD', x: 620, y: 690, rot: 1.2, coordLabel: 'SEC-03 / X:+0620 Y:+0690' },
  { id: 'team', keyNum: '4', label: '所員', en: 'MEMBERS', x: -620, y: 660, rot: -0.9, coordLabel: 'SEC-04 / X:-0620 Y:+0660' },
  { id: 'contact', keyNum: '5', label: '相談', en: 'INQUIRY', x: -995, y: -85, rot: 0.8, coordLabel: 'SEC-05 / X:-0995 Y:-0085' },
]

const WORKS_DATA = [
  {
    id: 'library',
    name: '光の階段図書館',
    place: '長野県松本市 / 2025',
    area: '1,420 ㎡',
    summary: '北側高窓から落ちる拡散光が 6 層の閲覧テラスを縦に貫く公共図書棟。',
  },
  {
    id: 'teahouse',
    name: '傾斜地の茶室「白露」',
    place: '京都府左京区 / 2024',
    area: '88 ㎡',
    summary: '18 度の竹林斜面から 4.2m 張り出した片持ち構造。低い水平窓が霧の層を切り取る。',
  },
  {
    id: 'pier',
    name: '港湾の風見展望棟',
    place: '兵庫県神戸市 / 2026',
    area: '640 ㎡',
    summary: '海風を通す木造ルーバー外皮と、潮位に合わせて影の長さが変わる中庭。',
  },
] as const

const MEMBERS = [
  { initials: 'KT', name: '黒田 透', role: '主宰 / 一級建築士', note: '構造と採光計画を担当。著書『影の寸法』。' },
  { initials: 'SM', name: '佐伯 真帆', role: 'パートナー / 空間設計', note: '公共建築・図書館の動線設計をリード。' },
  { initials: 'RH', name: '蓮見 涼太', role: 'プロジェクトリード', note: '木造ハイブリッド架構とディテール設計。' },
  { initials: 'AY', name: '安達 優衣', role: '環境シミュレーション', note: '自然換気・日照解析とランドスケープ。' },
] as const

const FORE_MARKS = [
  { x: -1650, y: -620 }, { x: -720, y: -560 }, { x: 420, y: -640 }, { x: 1780, y: -520 },
  { x: -1580, y: 340 }, { x: -240, y: 420 }, { x: 1220, y: 360 }, { x: 1860, y: 440 },
  { x: -1180, y: 1200 }, { x: 120, y: 1180 }, { x: 1420, y: 1160 },
]

interface CameraState {
  x: number
  y: number
  zoom: number
  rot: number
  velocity: number
  vx: number
  vy: number
  bankX: number
  bankY: number
  phase: CameraPhase
  progress: number
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
}

interface ShockRing {
  x: number
  y: number
  r: number
  maxR: number
  life: number
  color: string
}

function delayStyle(ms: number): CSSProperties {
  return { '--pc-delay': `${ms}ms` } as CSSProperties
}

export default function PanCanvas() {
  const rootRef = useRef<HTMLDivElement | null>(null)
  useDemoActive(rootRef)
  const { reduced } = useReducedMotion()

  const [activeId, setActiveId] = useState<PageId>('overview')
  const [settledId, setSettledId] = useState<PageId | null>('overview')
  const [selectedWork, setSelectedWork] = useState<number>(0)
  const [sunAngle, setSunAngle] = useState<number>(38)
  const [submitted, setSubmitted] = useState(false)
  const [containerSize, setContainerSize] = useState({ w: 1280, h: 800 })
  const [overviewMode, setOverviewMode] = useState(false)
  const overviewRef = useRef(false)
  overviewRef.current = overviewMode
  const touchPtsRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const dragRef = useRef<{
    active: boolean
    startX: number
    startY: number
    lastX: number
    lastY: number
    totalMove: number
    pinchStartDist: number
    pinchStartZoom: number
    wasPinch: boolean
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    totalMove: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
    wasPinch: false,
  })

  const lastFromRef = useRef<PageId>('contact')
  const activeIdRef = useRef<PageId>('overview')
  const animRafRef = useRef<number | null>(null)

  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const pointerRef = useRef({ nx: 0, ny: 0, tx: 0, ty: 0 })
  const sparksRef = useRef<Spark[]>([])
  const ringsRef = useRef<ShockRing[]>([])

  const [cam, setCam] = useState<CameraState>({
    x: PAGES[0].x,
    y: PAGES[0].y,
    zoom: 1,
    rot: PAGES[0].rot,
    velocity: 0,
    vx: 0,
    vy: 0,
    bankX: 0,
    bankY: 0,
    phase: 'LOCKED',
    progress: 1,
  })
  const camRef = useRef<CameraState>(cam)
  camRef.current = cam

  const spawnBurst = useCallback((cx: number, cy: number, count: number, color: string, dirX = 0, dirY = 0) => {
    const arr = sparksRef.current
    for (let i = 0; i < count; i++) {
      const ang = Math.atan2(dirY, dirX) + (Math.random() - 0.5) * (dirX || dirY ? 1.3 : Math.PI * 2)
      const spd = (dirX || dirY ? 3.5 : 2.2) + Math.random() * 5.2
      arr.push({
        x: cx + (Math.random() - 0.5) * 30,
        y: cy + (Math.random() - 0.5) * 30,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        maxLife: 0.42 + Math.random() * 0.4,
        size: 1.4 + Math.random() * 2.2,
        color,
      })
    }
    if (arr.length > 180) arr.splice(0, arr.length - 180)
  }, [])

  const spawnRing = useCallback((cx: number, cy: number, maxR: number, color: string) => {
    ringsRef.current.push({ x: cx, y: cy, r: 18, maxR, life: 1, color })
  }, [])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const update = () => {
      setContainerSize({ w: el.clientWidth || 1280, h: el.clientHeight || 800 })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    return () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current)
    }
  }, [])

  // Continuous 60fps living blueprint VFX canvas (ambient motes, scanner sweep, pull-back reticle, velocity streaks & lock-in rings)
  useEffect(() => {
    const canvas = fxCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const motes = Array.from({ length: 38 }, (_, i) => ({
      x: ((i * 197) % 1000) / 1000,
      y: ((i * 353) % 1000) / 1000,
      r: 0.8 + (i % 3) * 0.7,
      depth: 0.35 + (i % 5) * 0.22,
      phase: i * 0.85,
      gold: i % 4 === 0,
    }))

    let rafId = 0
    let lastNow = performance.now()

    const render = (now: number) => {
      const dt = Math.min(0.12, Math.max(0.008, (now - lastNow) / 1000))
      lastNow = now

      const w = canvas.clientWidth || 1280
      const h = canvas.clientHeight || 800
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      const c = camRef.current
      const p = pointerRef.current
      // Smooth spring-damped pointer parallax tilt
      p.nx += (p.tx - p.nx) * Math.min(1, dt * 7.5)
      p.ny += (p.ty - p.ny) * Math.min(1, dt * 7.5)
      const rootEl = rootRef.current
      if (rootEl) {
        if (reduced) {
          rootEl.style.setProperty('--pc-rx', '0deg')
          rootEl.style.setProperty('--pc-ry', '0deg')
        } else {
          const nextRx = (-p.ny * 2.4 + c.bankX).toFixed(2)
          const nextRy = (p.nx * 3.0 + c.bankY).toFixed(2)
          rootEl.style.setProperty('--pc-rx', `${nextRx}deg`)
          rootEl.style.setProperty('--pc-ry', `${nextRy}deg`)
        }
      }

      if (reduced) {
        rafId = requestAnimationFrame(render)
        return
      }

      const t = now * 0.001

      // 1) Slow diagonal drafting light-scanner sweep while idle
      const scanPos = ((t * 0.075) % 1.4) - 0.2
      const scanX = scanPos * w
      const grad = ctx.createLinearGradient(scanX - 110, 0, scanX + 110, h * 0.35)
      grad.addColorStop(0, 'rgba(79, 195, 247, 0)')
      grad.addColorStop(0.5, 'rgba(79, 195, 247, 0.045)')
      grad.addColorStop(1, 'rgba(79, 195, 247, 0)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)

      // 2) Living ambient drafting dust motes reacting to camera pan + slow drift
      for (const m of motes) {
        const mx = (((m.x * w - c.x * m.depth * 0.28 + Math.sin(t * 0.45 + m.phase) * 18) % w) + w) % w
        const my = (((m.y * h - c.y * m.depth * 0.28 + Math.cos(t * 0.38 + m.phase) * 14) % h) + h) % h
        const alpha = (0.14 + 0.16 * Math.sin(t * 1.4 + m.phase)) * (1 + c.velocity * 0.8)
        ctx.beginPath()
        ctx.arc(mx, my, m.r, 0, Math.PI * 2)
        ctx.fillStyle = m.gold
          ? `rgba(242, 184, 75, ${alpha.toFixed(3)})`
          : `rgba(128, 196, 248, ${alpha.toFixed(3)})`
        ctx.fill()
      }

      // 3) Pull-back targeting caliper reticle (anticipation phase)
      if (c.phase === 'PULLBACK') {
        const u = clamp(c.progress / 0.16, 0, 1)
        const rad = lerp(96, 44, easeOutCubic(u))
        ctx.save()
        ctx.translate(w * 0.5, h * 0.5)
        ctx.rotate(u * 0.45)
        ctx.strokeStyle = `rgba(242, 184, 75, ${(0.25 + 0.55 * u).toFixed(3)})`
        ctx.lineWidth = 1.6
        for (let k = 0; k < 4; k++) {
          const a0 = (k * Math.PI) / 2 + 0.24
          const a1 = a0 + 0.72
          ctx.beginPath()
          ctx.arc(0, 0, rad, a0, a1)
          ctx.stroke()
        }
        // Crosshair ticks
        ctx.beginPath()
        ctx.moveTo(-rad - 12, 0); ctx.lineTo(-rad + 6, 0)
        ctx.moveTo(rad - 6, 0); ctx.lineTo(rad + 12, 0)
        ctx.moveTo(0, -rad - 12); ctx.lineTo(0, -rad + 6)
        ctx.moveTo(0, rad - 6); ctx.lineTo(0, rad + 12)
        ctx.stroke()
        ctx.restore()
      }

      // 4) Directional kinetic speed lines & velocity arc vector during whip-pan
      if (c.velocity > 0.08) {
        const mag = Math.hypot(c.vx, c.vy) || 1
        const ux = c.vx / mag
        const uy = c.vy / mag
        const lineCount = Math.round(14 + c.velocity * 22)
        ctx.save()
        for (let i = 0; i < lineCount; i++) {
          const seed = (i * 2654435761) % 10000
          const fracX = ((seed % 97) / 97)
          const fracY = (((seed >> 4) % 89) / 89)
          // Concentrate speed lines toward frame edges so content stays legible
          const sx = fracX * w
          const sy = fracY * h
          const edgeDist = Math.hypot((sx - w * 0.5) / (w * 0.5), (sy - h * 0.5) / (h * 0.5))
          if (edgeDist < 0.46) continue
          const len = (36 + (i % 5) * 26) * c.velocity
          const ox = (((sx - c.x * 0.75) % w) + w) % w
          const oy = (((sy - c.y * 0.75) % h) + h) % h
          const lgrad = ctx.createLinearGradient(ox, oy, ox - ux * len, oy - uy * len)
          const isGold = i % 3 === 0
          lgrad.addColorStop(0, isGold ? `rgba(242,184,75,${(0.42 * c.velocity).toFixed(3)})` : `rgba(79,195,247,${(0.36 * c.velocity).toFixed(3)})`)
          lgrad.addColorStop(1, 'rgba(79,195,247,0)')
          ctx.strokeStyle = lgrad
          ctx.lineWidth = isGold ? 1.6 : 1.1
          ctx.beginPath()
          ctx.moveTo(ox, oy)
          ctx.lineTo(ox - ux * len, oy - uy * len)
          ctx.stroke()
        }
        ctx.restore()

        // Emit subtle drafting sparks along flight wake
        if (Math.random() < c.velocity * 0.55) {
          sparksRef.current.push({
            x: w * 0.5 + (Math.random() - 0.5) * w * 0.5,
            y: h * 0.5 + (Math.random() - 0.5) * h * 0.4,
            vx: -ux * (4 + Math.random() * 5),
            vy: -uy * (4 + Math.random() * 5),
            life: 1,
            maxLife: 0.32 + Math.random() * 0.25,
            size: 1.5 + Math.random() * 1.5,
            color: Math.random() < 0.55 ? '#f2b84b' : '#4fc3f7',
          })
        }
      }

      // 5) Shockwave rings (launch & arrival lock-in)
      const rings = ringsRef.current
      for (let i = rings.length - 1; i >= 0; i--) {
        const rg = rings[i]
        rg.life -= dt * 2.9
        if (rg.life <= 0) {
          rings.splice(i, 1)
          continue
        }
        const prog = 1 - rg.life
        const curR = lerp(140, rg.maxR, easeOutCubic(prog))
        ctx.save()
        ctx.strokeStyle = rg.color
        ctx.globalAlpha = rg.life * 0.55
        ctx.lineWidth = 1.8 * rg.life + 0.5
        ctx.beginPath()
        ctx.arc(rg.x, rg.y, curR, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 6) Active sparks
      const sparks = sparksRef.current
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i]
        sp.life -= dt / sp.maxLife
        if (sp.life <= 0) {
          sparks.splice(i, 1)
          continue
        }
        sp.x += sp.vx
        sp.y += sp.vy
        sp.vx *= 0.94
        sp.vy *= 0.94
        ctx.save()
        ctx.globalAlpha = Math.max(0, sp.life)
        ctx.fillStyle = sp.color
        ctx.beginPath()
        ctx.arc(sp.x, sp.y, sp.size * sp.life + 0.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }

      rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafId)
  }, [reduced])

  const isNarrow = containerSize.w <= 640
  const fitScale = useMemo(() => {
    if (isNarrow) {
      const availW = Math.max(300, containerSize.w - 24)
      const availH = Math.max(380, containerSize.h - 168)
      return clamp(Math.min(availW / 356, availH / 510), 0.82, 1.0)
    }
    const availW = Math.max(300, containerSize.w - 40)
    const availH = Math.max(360, containerSize.h - 142)
    return clamp(Math.min(availW / 1100, availH / 560), 0.55, 1.72)
  }, [containerSize, isNarrow])

  const overviewZoom = useMemo(() => {
    const availW = Math.max(280, containerSize.w - 32)
    const availH = Math.max(340, containerSize.h - 180)
    const eff = Math.min(availW / (isNarrow ? 2680 : 3080), availH / (isNarrow ? 1560 : 1620))
    return clamp(eff / Math.max(0.2, fitScale), 0.11, 0.38)
  }, [containerSize, fitScale, isNarrow])

  const flyTo = useCallback(
    (targetId: PageId, forceFromId?: PageId) => {
      const target = PAGES.find((p) => p.id === targetId)
      if (!target) return

      const fromId = forceFromId ?? activeIdRef.current
      if (fromId !== targetId) {
        lastFromRef.current = fromId
      }
      setOverviewMode(false)
      overviewRef.current = false
      activeIdRef.current = targetId
      setActiveId(targetId)

      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current)
        animRafRef.current = null
      }

      if (reduced) {
        setCam({
          x: target.x,
          y: target.y,
          zoom: 1,
          rot: target.rot,
          velocity: 0,
          vx: 0,
          vy: 0,
          bankX: 0,
          bankY: 0,
          phase: 'LOCKED',
          progress: 1,
        })
        setSettledId(targetId)
        return
      }

      const originPage = forceFromId ? PAGES.find((p) => p.id === forceFromId) : null
      const startX = originPage ? originPage.x : camRef.current.x
      const startY = originPage ? originPage.y : camRef.current.y
      const startZoom = originPage ? 1 : camRef.current.zoom
      const startRot = originPage ? originPage.rot : camRef.current.rot

      // Detach active content immediately (fast exit, zero stagger)
      setSettledId(null)

      const dx = target.x - startX
      const dy = target.y - startY
      const dist = Math.hypot(dx, dy)
      // Arc control point offset perpendicular to travel vector so camera sweeps in a graceful curve
      const arcMag = clamp(dist * 0.16, 80, 260) * (dx >= 0 ? -1 : 1)
      const nx = dist > 1 ? -dy / dist : 0
      const ny = dist > 1 ? dx / dist : -1
      const ctrlX = (startX + target.x) * 0.5 + nx * arcMag
      const ctrlY = (startY + target.y) * 0.5 + ny * arcMag

      const baseDuration = clamp(620 + dist * 0.12, 660, 840)
      const duration = baseDuration
      const t0 = performance.now()
      let settledTriggered = false
      let launchBurstFired = false
      const vw = containerSize.w
      const vh = containerSize.h
      const normDist = Math.max(1, dist)
      const dirX = dx / normDist
      const dirY = dy / normDist

      // Launch anticipation pulse ring
      spawnRing(vw * 0.5, vh * 0.5, 160, '#f2b84b')
      let prevX = startX
      let prevY = startY

      const tick = (now: number) => {
        const p = clamp((now - t0) / duration, 0, 1)

        // 3-phase timing breakdown:
        // 0.00 -> 0.16 : Pull-back anticipation (camera zooms out slightly before launching)
        // 0.16 -> 0.78 : Curved whip-pan across blueprint plane
        // 0.78 -> 1.00 : Arrival lock-in with subtle easeOutBack settle + content cascade
        let x = startX
        let y = startY
        let zoom = 1
        let rot = startRot
        let velocity = 0
        let phase: CameraPhase = 'PULLBACK'

        if (p < 0.16) {
          const u = p / 0.16
          const e = easeOutCubic(u)
          zoom = lerp(startZoom, 0.87, e)
          // Tiny pre-lean along path
          const moveT = 0.03 * e
          const inv = 1 - moveT
          x = inv * inv * startX + 2 * inv * moveT * ctrlX + moveT * moveT * target.x
          y = inv * inv * startY + 2 * inv * moveT * ctrlY + moveT * moveT * target.y
          rot = lerp(startRot, startRot * 0.5, e)
          velocity = 0.18 * e
          phase = 'PULLBACK'
        } else if (p < 0.78) {
          const u = (p - 0.16) / 0.62
          const moveT = 0.03 + 0.94 * easeInOutCubic(u)
          const inv = 1 - moveT
          x = inv * inv * startX + 2 * inv * moveT * ctrlX + moveT * moveT * target.x
          y = inv * inv * startY + 2 * inv * moveT * ctrlY + moveT * moveT * target.y
          // Mid-flight pull-out dips slightly deeper at peak speed
          const speedBell = Math.sin(Math.PI * u)
          zoom = 0.87 - 0.05 * speedBell + 0.04 * u
          // Subtle camera bank into turn
          const bank = (dx >= 0 ? 1 : -1) * 2.1 * speedBell
          rot = lerp(startRot, target.rot, easeInOutCubic(u)) + bank
          velocity = speedBell
          phase = 'PANNING'
        } else {
          const u = (p - 0.78) / 0.22
          const moveT = 0.97 + 0.03 * easeOutCubic(u)
          const inv = 1 - moveT
          x = inv * inv * startX + 2 * inv * moveT * ctrlX + moveT * moveT * target.x
          y = inv * inv * startY + 2 * inv * moveT * ctrlY + moveT * moveT * target.y
          zoom = lerp(0.91, 1.0, easeOutBack(u, 1.35))
          rot = lerp(target.rot + (dx >= 0 ? 0.35 : -0.35), target.rot, easeOutCubic(u))
          velocity = (1 - u) * 0.2
          phase = p >= 1 ? 'LOCKED' : 'SETTLE'
        }

        if (!launchBurstFired && phase === 'PANNING') {
          launchBurstFired = true
          spawnBurst(vw * 0.5, vh * 0.5, 16, '#4fc3f7', -dirX, -dirY)
        }
        if (!settledTriggered && p >= 0.72) {
          settledTriggered = true
          setSettledId(targetId)
          spawnRing(vw * 0.5, vh * 0.5, 560, '#4fc3f7')
          const rx = Math.min(vw * 0.36, 440)
          const ry = Math.min(vh * 0.31, 245)
          spawnBurst(vw * 0.5 - rx, vh * 0.5 - ry, 6, '#f2b84b', -1, -1)
          spawnBurst(vw * 0.5 + rx, vh * 0.5 - ry, 6, '#f2b84b', 1, -1)
          spawnBurst(vw * 0.5 - rx, vh * 0.5 + ry, 6, '#4fc3f7', -1, 1)
          spawnBurst(vw * 0.5 + rx, vh * 0.5 + ry, 6, '#4fc3f7', 1, 1)
        }

        const vx = x - prevX
        const vy = y - prevY
        prevX = x
        prevY = y
        // 3D perspective banking physically leaning into travel vector
        const bankX = clamp(-dirY * velocity * 5.2, -6, 6)
        const bankY = clamp(dirX * velocity * 6.5, -7, 7)

        setCam({ x, y, zoom, rot, velocity, vx, vy, bankX, bankY, phase, progress: p })

        if (p < 1) {
          animRafRef.current = requestAnimationFrame(tick)
        } else {
          animRafRef.current = null
          setSettledId(targetId)
          setCam({
            x: target.x,
            y: target.y,
            zoom: 1,
            rot: target.rot,
            velocity: 0,
            vx: 0,
            vy: 0,
            bankX: 0,
            bankY: 0,
            phase: 'LOCKED',
            progress: 1,
          })
        }
      }

      animRafRef.current = requestAnimationFrame(tick)
    },
    [reduced, containerSize.w, containerSize.h, spawnBurst, spawnRing],
  )

  const replayLast = useCallback(() => {
    const current = activeIdRef.current
    const prev = lastFromRef.current === current
      ? PAGES[(PAGES.findIndex((p) => p.id === current) + 1) % PAGES.length].id
      : lastFromRef.current
    flyTo(current, prev)
  }, [flyTo])

  const enterOverview = useCallback(() => {
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current)
      animRafRef.current = null
    }
    setOverviewMode(true)
    overviewRef.current = true
    setSettledId(null)

    const targetX = 0
    const targetY = 275
    const targetZ = overviewZoom

    if (reduced) {
      setCam({
        x: targetX,
        y: targetY,
        zoom: targetZ,
        rot: 0,
        velocity: 0,
        vx: 0,
        vy: 0,
        bankX: 0,
        bankY: 0,
        phase: 'LOCKED',
        progress: 1,
      })
      return
    }

    const startX = camRef.current.x
    const startY = camRef.current.y
    const startZ = camRef.current.zoom
    const startRot = camRef.current.rot
    const dur = 520
    const t0 = performance.now()

    const step = (now: number) => {
      const p = clamp((now - t0) / dur, 0, 1)
      const e = 1 - Math.pow(1 - p, 3)
      setCam({
        x: lerp(startX, targetX, e),
        y: lerp(startY, targetY, e),
        zoom: lerp(startZ, targetZ, e),
        rot: lerp(startRot, 0, e),
        velocity: Math.sin(p * Math.PI) * 0.45,
        vx: 0,
        vy: 0,
        bankX: 0,
        bankY: 0,
        phase: p < 1 ? 'PULLBACK' : 'LOCKED',
        progress: p,
      })
      if (p < 1) {
        animRafRef.current = requestAnimationFrame(step)
      } else {
        animRafRef.current = null
      }
    }
    animRafRef.current = requestAnimationFrame(step)
  }, [overviewZoom, reduced])

  const toggleOverview = useCallback(() => {
    if (overviewRef.current) {
      flyTo(activeIdRef.current)
    } else {
      enterOverview()
    }
  }, [enterOverview, flyTo])

  // Direct 1-finger pan/swipe & 2-finger pinch zoom on the blueprint viewport
  const onViewportPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    if (target && target.closest('button, input, textarea, select, a, label')) return
    touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const pts = Array.from(touchPtsRef.current.values())
    if (pts.length === 1) {
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        totalMove: 0,
        pinchStartDist: 0,
        pinchStartZoom: camRef.current.zoom,
        wasPinch: false,
      }
    } else if (pts.length === 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      dragRef.current.pinchStartDist = Math.max(20, dist)
      dragRef.current.pinchStartZoom = camRef.current.zoom
      dragRef.current.wasPinch = true
    }
  }, [])

  const onViewportPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!touchPtsRef.current.has(e.pointerId)) return
      touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const pts = Array.from(touchPtsRef.current.values())
      const d = dragRef.current

      if (pts.length >= 2) {
        if (animRafRef.current !== null) {
          cancelAnimationFrame(animRafRef.current)
          animRafRef.current = null
        }
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
        const ratio = dist / Math.max(20, d.pinchStartDist)
        const nextZoom = clamp(d.pinchStartZoom * ratio, overviewZoom * 0.85, 1.08)
        setCam((prev) => ({ ...prev, zoom: nextZoom, phase: 'PANNING' }))
        return
      }

      if (!d.active || d.wasPinch) return
      const dx = e.clientX - d.lastX
      const dy = e.clientY - d.lastY
      d.lastX = e.clientX
      d.lastY = e.clientY
      d.totalMove += Math.hypot(dx, dy)
      if (d.totalMove < 6) return
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
      }

      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current)
        animRafRef.current = null
      }
      const scale = Math.max(0.12, camRef.current.zoom * fitScale)
      setCam((prev) => ({
        ...prev,
        x: clamp(prev.x - dx / scale, -2100, 2200),
        y: clamp(prev.y - dy / scale, -900, 1500),
        phase: 'PANNING',
      }))
    },
    [fitScale, overviewZoom],
  )

  const onViewportPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      touchPtsRef.current.delete(e.pointerId)
      const d = dragRef.current
      if (touchPtsRef.current.size > 0) return

      if (d.wasPinch) {
        d.active = false
        d.wasPinch = false
        if (camRef.current.zoom < 0.56) {
          enterOverview()
        } else {
          // Snap into nearest board
          const cx = camRef.current.x
          const cy = camRef.current.y
          let best = PAGES[0]
          let bestD = Infinity
          for (const p of PAGES) {
            const dist = Math.hypot(p.x - cx, p.y - cy)
            if (dist < bestD) {
              bestD = dist
              best = p
            }
          }
          flyTo(best.id)
        }
        return
      }

      if (!d.active) return
      d.active = false
      const totalDx = e.clientX - d.startX
      if (d.totalMove < 10) return

      if (overviewRef.current) {
        setCam((prev) => ({ ...prev, phase: 'LOCKED' }))
        return
      }

      const curIdx = PAGES.findIndex((p) => p.id === activeIdRef.current)
      if (totalDx <= -48) {
        flyTo(PAGES[(curIdx + 1) % PAGES.length].id)
      } else if (totalDx >= 48) {
        flyTo(PAGES[(curIdx - 1 + PAGES.length) % PAGES.length].id)
      } else {
        flyTo(activeIdRef.current)
      }
    },
    [enterOverview, flyTo],
  )

  // Keyboard shortcuts: 1-5 direct jump, ArrowLeft/Right cycle, R replay
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isDemoActive(rootRef.current)) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const idx = PAGES.findIndex((p) => p.keyNum === e.key)
      if (idx >= 0) {
        e.preventDefault()
        flyTo(PAGES[idx].id)
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        const cur = PAGES.findIndex((p) => p.id === activeIdRef.current)
        flyTo(PAGES[(cur + 1) % PAGES.length].id)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        const cur = PAGES.findIndex((p) => p.id === activeIdRef.current)
        flyTo(PAGES[(cur - 1 + PAGES.length) % PAGES.length].id)
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        replayLast()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flyTo, replayLast])

  const effectiveZoom = cam.zoom * fitScale
  const deepTransform = `scale(${effectiveZoom * 0.95}) translate3d(${-cam.x * 0.38}px, ${-cam.y * 0.38}px, -40px)`
  const worldTransform = `scale(${effectiveZoom}) rotateX(var(--pc-rx, 0deg)) rotateY(var(--pc-ry, 0deg)) rotate(${-cam.rot}deg) translate3d(${-cam.x}px, ${-cam.y}px, 0)`
  const foreTransform = `scale(${effectiveZoom * 1.05}) translate3d(${-cam.x * 1.38}px, ${-cam.y * 1.38}px, 32px)`

  const handleInquiry = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
  }

  // Minimap coordinate mapping
  const toRadar = (wx: number, wy: number) => ({
    rx: ((wx + 1580) / 3160) * 184 + 4,
    ry: ((wy + 520) / 1680) * 92 + 4,
  })

  const camRadar = toRadar(cam.x, cam.y)

  return (
    <div
      ref={rootRef}
      className={`antigravity-pan-canvas${reduced ? ' is-reduced' : ''}${isNarrow ? ' is-narrow' : ''}${overviewMode ? ' is-overview' : ''}`}
      onPointerMove={(e) => {
        const r = rootRef.current?.getBoundingClientRect()
        if (!r) return
        pointerRef.current.tx = ((e.clientX - r.left) / r.width - 0.5) * 2
        pointerRef.current.ty = ((e.clientY - r.top) / r.height - 0.5) * 2
      }}
      onPointerLeave={() => {
        pointerRef.current.tx = 0
        pointerRef.current.ty = 0
      }}
    >
      {/* Top navigation & choreography controls */}
      <header className="pc-topbar">
        <div className="pc-brand">
          <div className="pc-brand-mark" aria-hidden="true" />
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em' }}>白線建築設計</div>
            <div className="pc-brand-sub" style={{ fontSize: 10, opacity: 0.6, letterSpacing: '0.12em' }}>
              HAKUSEN ARCHITECTS
            </div>
          </div>
        </div>

        <nav className="pc-nav" aria-label="ページ移動">
          {PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`pc-nav-btn${activeId === p.id ? ' is-active' : ''}`}
              onClick={() => flyTo(p.id)}
            >
              <span className="pc-nav-key">{p.keyNum}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </nav>

        <div className="pc-tools">
          <button
            type="button"
            className={`pc-tool-btn pc-tool-overview${overviewMode ? ' is-on' : ''}`}
            onClick={toggleOverview}
            title="全5枚の図面ボードを俯瞰する"
          >
            {overviewMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{overviewMode ? 'ボードに戻る' : '全体図'}</span>
          </button>
        </div>
      </header>

      {/* Continuous 3-layer spatial blueprint viewport */}
      <div
        className="pc-viewport"
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={onViewportPointerUp}
      >
        {/* Layer 1: Deep drafting grid (0.38x parallax) */}
        <div className="pc-layer-deep" style={{ transform: deepTransform }}>
          <div className="pc-deep-grid" />
        </div>

        {/* Layer 2: World plane with connecting leader lines + all 5 pages (1.0x) */}
        <div className="pc-layer-world" style={{ transform: worldTransform }}>
          <svg className="pc-routes-svg" viewBox="-2200 -1200 4400 2800" aria-hidden="true">
            {/* Blueprint sightlines linking adjacent pages */}
            {[
              [PAGES[0], PAGES[1]],
              [PAGES[1], PAGES[2]],
              [PAGES[2], PAGES[3]],
              [PAGES[3], PAGES[4]],
              [PAGES[4], PAGES[0]],
              [PAGES[0], PAGES[2]],
            ].map(([a, b], idx) => {
              const dist = Math.round(Math.hypot(b.x - a.x, b.y - a.y))
              const mx = (a.x + b.x) / 2
              const my = (a.y + b.y) / 2
              const isHighlighted =
                (a.id === activeId || b.id === activeId) &&
                (a.id === lastFromRef.current || b.id === lastFromRef.current)
              return (
                <g key={idx}>
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={isHighlighted ? 'rgba(242,184,75,0.65)' : 'rgba(130,178,225,0.2)'}
                    strokeWidth={isHighlighted ? 2 : 1.2}
                    className={isHighlighted ? "pc-route-active" : undefined}
                    strokeDasharray="8 8"
                  />
                  <text
                    x={mx}
                    y={my - 10}
                    textAnchor="middle"
                    fill={isHighlighted ? '#f2b84b' : 'rgba(148,194,238,0.45)'}
                    fontSize="13"
                    fontFamily="ui-monospace, monospace"
                  >
                    {dist}mm
                  </text>
                </g>
              )
            })}
          </svg>

          {/* Page 1: STUDIO OVERVIEW */}
          <article
            className={`pc-board${activeId === 'overview' ? ' is-active' : ''}${settledId === 'overview' ? ' is-settled' : ''}`}
            style={{ left: PAGES[0].x, top: PAGES[0].y, transform: `rotate(${PAGES[0].rot}deg)` }}
            onClick={() => (overviewMode || activeId !== 'overview') && flyTo('overview')}
          >
            <div className="pc-board-coord">
              <span>{PAGES[0].coordLabel}</span>
              <span>SCALE 1:100</span>
            </div>
            <span className="pc-corner tl" /><span className="pc-corner tr" />
            <span className="pc-corner bl" /><span className="pc-corner br" />

            <div className="pc-overview-split">
              <div>
                <div className="pc-kicker pc-cascade" style={delayStyle(0)}>01 — ARCHITECTURAL PRACTICE</div>
                <h1 className="pc-h2 pc-cascade" style={{ ...delayStyle(50), fontSize: 32 }}>
                  線一本で、光の居場所を<br />設計する建築事務所。
                </h1>
                <p className="pc-lead pc-cascade" style={delayStyle(105)}>
                  白線建築設計は東京・長野を拠点に、公共施設・図書館・小規模住宅を手がける設計チームです。
                  すべてのページを一枚の設計図面に配置し、視点を移動しながら空間のつながりをご覧いただけます。
                </p>
                <div className="pc-cascade" style={{ ...delayStyle(160), display: 'flex', gap: 10, marginTop: 22 }}>
                  <button
                    type="button"
                    className="pc-cta"
                    onClick={(e) => {
                      e.stopPropagation()
                      flyTo('works')
                    }}
                  >
                    <span>代表実績を見る</span>
                    <ArrowRight size={15} />
                  </button>
                  <button
                    type="button"
                    className="pc-cta-ghost"
                    onClick={(e) => {
                      e.stopPropagation()
                      flyTo('contact')
                    }}
                  >
                    設計の相談へ
                  </button>
                </div>
                <div className="pc-grid-3 pc-cascade" style={{ ...delayStyle(215), marginTop: 24 }}>
                  <div className="pc-card">
                    <div style={{ fontSize: 22, fontWeight: 700, color: '#f2b84b' }}>42</div>
                    <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>竣工プロジェクト</div>
                  </div>
                  <div className="pc-card">
                    <div style={{ fontSize: 22, fontWeight: 700, color: '#4fc3f7' }}>11年</div>
                    <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>設立からの歩み</div>
                  </div>
                  <div className="pc-card">
                    <div style={{ fontSize: 22, fontWeight: 700 }}>8賞</div>
                    <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>国内外建築賞</div>
                  </div>
                </div>
              </div>

              {/* Code-drawn architectural elevation wireframe */}
              <div className="pc-cascade pc-svg-hide-sm" style={delayStyle(140)}>
                <svg viewBox="0 0 340 320" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="建築立面図">
                  <rect x="10" y="10" width="320" height="300" fill="rgba(79,195,247,0.03)" stroke="rgba(140,184,228,0.22)" />
                  {/* Elevation lines */}
                  <line x1="28" y1="262" x2="312" y2="262" stroke="#f2b84b" strokeWidth="1.5" />
                  <polygon className="pc-elev-beam" points="162,78 28,262 110,262" fill="rgba(242,184,75,0.08)" />
                  <polygon points="58,262 58,130 162,78 278,118 278,262" fill="rgba(79,195,247,0.08)" stroke="#9ac5ef" strokeWidth="1.5" />
                  <line x1="162" y1="78" x2="162" y2="262" stroke="rgba(154,197,239,0.5)" strokeDasharray="4 4" />
                  {/* Louver facade */}
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <line
                      key={i}
                      x1={178 + i * 14}
                      y1={126 + i * 2}
                      x2={178 + i * 14}
                      y2={262}
                      stroke="rgba(242,184,75,0.55)"
                      strokeWidth="1.2"
                    />
                  ))}
                  {/* Staircase terrace cutout */}
                  <polyline points="72,262 72,226 100,226 100,192 128,192 128,158 156,158" fill="none" stroke="#e7eef6" strokeWidth="1.6" />
                  {/* Sun beam */}
                  <line x1="126" y1="54" x2="152" y2="146" stroke="#f2b84b" strokeWidth="1" strokeDasharray="3 3" />
                  <circle cx="124" cy="48" r="6" fill="none" stroke="#f2b84b" strokeWidth="1.3" />
                  {/* Dimension annotations */}
                  <text x="22" y="28" fill="#9ac5ef" fontSize="10" fontFamily="ui-monospace, monospace">ELEVATION A-A&apos;</text>
                  <text x="242" y="284" fill="#f2b84b" fontSize="10" fontFamily="ui-monospace, monospace">GL +0.00</text>
                  <text x="26" y="284" fill="rgba(231,238,246,0.55)" fontSize="10" fontFamily="ui-monospace, monospace">H = 11,400mm</text>
                </svg>
              </div>
            </div>
          </article>

          {/* Page 2: WORKS */}
          <article
            className={`pc-board${activeId === 'works' ? ' is-active' : ''}${settledId === 'works' ? ' is-settled' : ''}`}
            style={{ left: PAGES[1].x, top: PAGES[1].y, transform: `rotate(${PAGES[1].rot}deg)` }}
            onClick={() => (overviewMode || activeId !== 'works') && flyTo('works')}
          >
            <div className="pc-board-coord">
              <span>{PAGES[1].coordLabel}</span>
              <span>ARCHIVE 2024–2026</span>
            </div>
            <span className="pc-corner tl" /><span className="pc-corner tr" />
            <span className="pc-corner bl" /><span className="pc-corner br" />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
              <div>
                <div className="pc-kicker pc-cascade" style={delayStyle(0)}>02 — SELECTED WORKS</div>
                <h2 className="pc-h2 pc-cascade" style={delayStyle(50)}>代表実績と断面構成</h2>
              </div>
              <button
                type="button"
                className="pc-cta-ghost pc-cascade"
                style={delayStyle(80)}
                onClick={(e) => {
                  e.stopPropagation()
                  flyTo('philosophy')
                }}
              >
                設計思想へ移動 →
              </button>
            </div>

            <div className="pc-grid-3">
              {WORKS_DATA.map((w, i) => (
                <button
                  key={w.id}
                  type="button"
                  className={`pc-card pc-cascade${selectedWork === i ? ' is-selected' : ''}`}
                  style={{ ...delayStyle(110 + i * 55), textAlign: 'left', color: 'inherit', cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedWork(i)
                  }}
                >
                  <svg viewBox="0 0 220 96" style={{ width: '100%', height: 92, marginBottom: 10 }} aria-hidden="true">
                    <rect x="2" y="2" width="216" height="92" fill="rgba(7,11,17,0.7)" stroke="rgba(140,184,228,0.22)" />
                    {i === 0 && (
                      <>
                        <polyline points="20,76 62,76 62,56 104,56 104,36 146,36 146,20 198,20 198,76" fill="rgba(79,195,247,0.12)" stroke="#4fc3f7" strokeWidth="1.5" />
                        <line x1="150" y1="12" x2="96" y2="76" stroke="#f2b84b" strokeDasharray="3 3" />
                      </>
                    )}
                    {i === 1 && (
                      <>
                        <line x1="14" y1="84" x2="196" y2="30" stroke="rgba(140,184,228,0.5)" />
                        <rect x="82" y="24" width="108" height="28" fill="rgba(242,184,75,0.14)" stroke="#f2b84b" strokeWidth="1.5" />
                        <line x1="112" y1="52" x2="112" y2="62" stroke="#e7eef6" strokeWidth="2" />
                      </>
                    )}
                    {i === 2 && (
                      <>
                        <rect x="28" y="26" width="164" height="44" fill="rgba(79,195,247,0.08)" stroke="#9ac5ef" strokeWidth="1.4" />
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((j) => (
                          <line key={j} x1={42 + j * 19} y1="26" x2={42 + j * 19} y2="70" stroke="#f2b84b" strokeWidth="1.2" />
                        ))}
                        <line x1="14" y1="78" x2="206" y2="78" stroke="#4fc3f7" strokeDasharray="5 4" />
                      </>
                    )}
                  </svg>
                  <div style={{ fontSize: 11, color: '#f2b84b', fontFamily: 'ui-monospace, monospace' }}>{w.place}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{w.name}</div>
                  <div style={{ fontSize: 12, opacity: 0.72, marginTop: 6, lineHeight: 1.6 }}>{w.summary}</div>
                  <div style={{ fontSize: 11, opacity: 0.55, marginTop: 8 }}>延床面積: {w.area}</div>
                </button>
              ))}
            </div>

            <div className="pc-card pc-cascade" style={{ ...delayStyle(290), marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: 11, color: '#4fc3f7', fontFamily: 'ui-monospace, monospace' }}>SELECTED SPEC // </span>
                <strong>{WORKS_DATA[selectedWork].name}</strong>
                <span style={{ marginLeft: 10, fontSize: 12, opacity: 0.75 }}>{WORKS_DATA[selectedWork].place}・{WORKS_DATA[selectedWork].area}</span>
              </div>
              <span style={{ fontSize: 12, color: '#f2b84b' }}>断面図クリックで切替</span>
            </div>
          </article>

          {/* Page 3: PHILOSOPHY */}
          <article
            className={`pc-board${activeId === 'philosophy' ? ' is-active' : ''}${settledId === 'philosophy' ? ' is-settled' : ''}`}
            style={{ left: PAGES[2].x, top: PAGES[2].y, transform: `rotate(${PAGES[2].rot}deg)` }}
            onClick={() => (overviewMode || activeId !== 'philosophy') && flyTo('philosophy')}
          >
            <div className="pc-board-coord">
              <span>{PAGES[2].coordLabel}</span>
              <span>DAYLIGHT & STRUCTURE</span>
            </div>
            <span className="pc-corner tl" /><span className="pc-corner tr" />
            <span className="pc-corner bl" /><span className="pc-corner br" />

            <div className="pc-kicker pc-cascade" style={delayStyle(0)}>03 — DESIGN METHOD</div>
            <h2 className="pc-h2 pc-cascade" style={delayStyle(50)}>時間とともに変わる「影の断面」から組む</h2>
            <p className="pc-lead pc-cascade" style={delayStyle(100)}>
              図面は静止して見えますが、実際の建築は太陽高度と人の歩行速度で刻々と姿を変えます。
              角度スライダーで高窓からの光線と室内照度の変化を確認できます。
            </p>

            <div className="pc-method-split">
              <div className="pc-card pc-cascade" style={delayStyle(150)}>
                <svg viewBox="0 0 360 190" style={{ width: '100%', height: 'auto', display: 'block' }} aria-label="採光シミュレーション">
                  <rect x="20" y="34" width="320" height="132" fill="rgba(7,11,17,0.75)" stroke="#9ac5ef" strokeWidth="1.4" />
                  {/* Roof clerestory gap */}
                  <line x1="20" y1="34" x2="120" y2="34" stroke="#e7eef6" strokeWidth="3" />
                  <line x1="172" y1="34" x2="340" y2="34" stroke="#e7eef6" strokeWidth="3" />
                  {/* Light cone driven by sunAngle */}
                  {(() => {
                    const rad = ((90 - sunAngle) * Math.PI) / 180
                    const dx = Math.tan(rad) * 132
                    const x1 = clamp(120 + dx, 22, 336)
                    const x2 = clamp(172 + dx, 24, 338)
                    return (
                      <polygon
                        points={`120,34 172,34 ${x2},166 ${x1},166`}
                        fill="rgba(242, 184, 75, 0.24)"
                        stroke="rgba(242, 184, 75, 0.7)"
                        strokeDasharray="4 4"
                      />
                    )
                  })()}
                  <text x="28" y="182" fill="#9ac5ef" fontSize="11" fontFamily="ui-monospace, monospace">
                    SOLAR ALTITUDE: {sunAngle}°
                  </text>
                </svg>
                <label
                  style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, fontSize: 12 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span style={{ opacity: 0.8 }}>太陽高度</span>
                  <input
                    type="range"
                    min={22}
                    max={74}
                    value={sunAngle}
                    onChange={(e) => setSunAngle(Number(e.target.value))}
                    style={{ flex: 1, accentColor: '#f2b84b' }}
                  />
                  <span style={{ fontFamily: 'ui-monospace, monospace', color: '#f2b84b' }}>{sunAngle}°</span>
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  { n: '01', t: '余白を構造で支える', d: '柱の位置を最小化し、視線の抜けを空間の軸に据える。' },
                  { n: '02', t: '地元の材と気候を読む', d: '県産杉の含水率や積雪荷重から断面プロポーションを決定。' },
                  { n: '03', t: '動線にリズムを置く', d: '低い軒下から高い吹抜けへ抜ける「溜めと解放」の連続。' },
                ].map((item, idx) => (
                  <div key={item.n} className="pc-card pc-cascade" style={delayStyle(185 + idx * 55)}>
                    <div style={{ fontSize: 11, color: '#f2b84b', fontFamily: 'ui-monospace, monospace' }}>PRINCIPLE {item.n}</div>
                    <div style={{ fontSize: 15, fontWeight: 700, marginTop: 3 }}>{item.t}</div>
                    <div style={{ fontSize: 12, opacity: 0.74, marginTop: 4 }}>{item.d}</div>
                  </div>
                ))}
              </div>
            </div>
          </article>

          {/* Page 4: TEAM */}
          <article
            className={`pc-board${activeId === 'team' ? ' is-active' : ''}${settledId === 'team' ? ' is-settled' : ''}`}
            style={{ left: PAGES[3].x, top: PAGES[3].y, transform: `rotate(${PAGES[3].rot}deg)` }}
            onClick={() => (overviewMode || activeId !== 'team') && flyTo('team')}
          >
            <div className="pc-board-coord">
              <span>{PAGES[3].coordLabel}</span>
              <span>STUDIO ROSTER</span>
            </div>
            <span className="pc-corner tl" /><span className="pc-corner tr" />
            <span className="pc-corner bl" /><span className="pc-corner br" />

            <div className="pc-kicker pc-cascade" style={delayStyle(0)}>04 — ARCHITECTS</div>
            <h2 className="pc-h2 pc-cascade" style={delayStyle(50)}>設計を担当する 4 名の所員</h2>
            <p className="pc-lead pc-cascade" style={delayStyle(95)}>
              全案件を少人数チームで一貫担当し、基本構想から現場監理まで責任を持って向き合います。
            </p>

            <div className="pc-grid-2">
              {MEMBERS.map((m, idx) => (
                <div key={m.initials} className="pc-card pc-cascade" style={{ ...delayStyle(135 + idx * 55), display: 'flex', gap: 14, alignItems: 'center' }}>
                  <div
                    style={{
                      width: 54,
                      height: 54,
                      borderRadius: 4,
                      border: '1px solid rgba(242,184,75,0.65)',
                      background: 'rgba(242,184,75,0.08)',
                      display: 'grid',
                      placeItems: 'center',
                      fontFamily: 'ui-monospace, monospace',
                      fontWeight: 700,
                      fontSize: 17,
                      color: '#f2b84b',
                      flexShrink: 0,
                    }}
                  >
                    {m.initials}
                  </div>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>{m.name}</div>
                    <div style={{ fontSize: 11, color: '#4fc3f7', marginTop: 2 }}>{m.role}</div>
                    <div style={{ fontSize: 12, opacity: 0.74, marginTop: 5, lineHeight: 1.5 }}>{m.note}</div>
                  </div>
                </div>
              ))}
            </div>
          </article>

          {/* Page 5: CONTACT */}
          <article
            className={`pc-board${activeId === 'contact' ? ' is-active' : ''}${settledId === 'contact' ? ' is-settled' : ''}`}
            style={{ left: PAGES[4].x, top: PAGES[4].y, transform: `rotate(${PAGES[4].rot}deg)` }}
            onClick={() => (overviewMode || activeId !== 'contact') && flyTo('contact')}
          >
            <div className="pc-board-coord">
              <span>{PAGES[4].coordLabel}</span>
              <span>NEW PROJECT</span>
            </div>
            <span className="pc-corner tl" /><span className="pc-corner tr" />
            <span className="pc-corner bl" /><span className="pc-corner br" />

            <div className="pc-contact-split">
              <div>
                <div className="pc-kicker pc-cascade" style={delayStyle(0)}>05 — INQUIRY</div>
                <h2 className="pc-h2 pc-cascade" style={delayStyle(50)}>設計のご相談</h2>
                <p className="pc-lead pc-cascade" style={delayStyle(100)}>
                  新築・改修・公共空間のプロポーザルなど、敷地の検討段階からお気軽にご相談ください。
                  初回面談はオンライン・松本スタジオのどちらでも対応しています。
                </p>
                <div className="pc-card pc-cascade" style={{ ...delayStyle(155), marginTop: 18, fontSize: 12, lineHeight: 1.8 }}>
                  <div style={{ color: '#f2b84b', fontFamily: 'ui-monospace, monospace' }}>MATSUMOTO OFFICE</div>
                  <div>長野県松本市大手 2-4-18 白線ビル 3F</div>
                  <div style={{ opacity: 0.7 }}>受付: 平日 10:00 – 18:30</div>
                </div>
              </div>

              <form
                className="pc-card pc-cascade"
                style={{ ...delayStyle(130), display: 'flex', flexDirection: 'column', gap: 11 }}
                onSubmit={handleInquiry}
                onClick={(e) => e.stopPropagation()}
              >
                {submitted ? (
                  <div style={{ padding: '24px 8px', textAlign: 'center' }}>
                    <div style={{ fontSize: 12, color: '#4fc3f7', fontFamily: 'ui-monospace, monospace' }}>DISPATCHED</div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 8 }}>ご相談を受け付けました</div>
                    <p style={{ fontSize: 13, opacity: 0.76, marginTop: 8 }}>2 営業日以内に担当所員より図面打合せの日程をご案内します。</p>
                    <button type="button" className="pc-cta-ghost" style={{ marginTop: 12 }} onClick={() => setSubmitted(false)}>
                      別の内容を送る
                    </button>
                  </div>
                ) : (
                  <>
                    <label style={{ fontSize: 12 }}>
                      <span style={{ display: 'block', marginBottom: 4, opacity: 0.8 }}>お名前 / 法人名</span>
                      <input className="pc-input" required placeholder="例: 山田 太郎" />
                    </label>
                    <label style={{ fontSize: 12 }}>
                      <span style={{ display: 'block', marginBottom: 4, opacity: 0.8 }}>ご検討の用途</span>
                      <input className="pc-input" defaultValue="個人住宅・別荘の新築" />
                    </label>
                    <label style={{ fontSize: 12 }}>
                      <span style={{ display: 'block', marginBottom: 4, opacity: 0.8 }}>敷地・ご要望メモ</span>
                      <textarea className="pc-textarea" rows={3} placeholder="予定地や希望時期などをお書きください" />
                    </label>
                    <button type="submit" className="pc-cta" style={{ justifyContent: 'center', marginTop: 4 }}>
                      相談リクエストを送信
                    </button>
                  </>
                )}
              </form>
            </div>
          </article>
        </div>

        {/* Layer 3: Foreground registration marks (1.38x parallax) */}
        <div className="pc-layer-fore" style={{ transform: foreTransform }}>
          {FORE_MARKS.map((m, idx) => (
            <div key={idx} className="pc-fore-mark" style={{ left: m.x, top: m.y }} />
          ))}
        </div>

        {/* 60fps Canvas VFX: living blueprint motes, scanner beam, pull-back reticle, directional speed lines & lock-in rings */}
        <canvas ref={fxCanvasRef} className="pc-fx-canvas" aria-hidden="true" />

        {/* Dynamic velocity vignette */}
        <div className="pc-speed-overlay" style={{ opacity: reduced ? 0 : cam.velocity * 0.9 }} />
      </div>

      {/* Bottom-left subtle architectural drawing sheet stamp */}
      <div className="pc-telemetry" aria-live="polite">
        <Compass size={13} color="#f2b84b" />
        <span className={`pc-phase-pill${cam.phase !== 'LOCKED' ? ' is-moving' : ''}`}>
          {overviewMode
            ? 'SHEET INDEX'
            : cam.phase === 'LOCKED'
              ? `FIG.0${PAGES.find((p) => p.id === activeId)?.keyNum ?? '1'}`
              : 'MOVING'}
        </span>
        <span>
          {overviewMode
            ? '全5図面 · 俯瞰'
            : `${PAGES.find((p) => p.id === activeId)?.label ?? '概要'} · ${PAGES.find((p) => p.id === activeId)?.en ?? 'STUDIO'}`}
        </span>
        <span className="pc-telemetry-hide-sm">S = 1:100</span>
      </div>

      {/* Bottom-right spatial radar minimap */}
      <div className="pc-radar" aria-label="全体マップ">
        <div className="pc-radar-title">
          <span>PLANE RADAR</span>
          <span>5 BOARDS</span>
        </div>
        <svg viewBox="0 0 192 100" style={{ width: '100%', height: 'auto', display: 'block' }}>
          <rect x="1" y="1" width="190" height="98" rx="3" fill="rgba(6,10,16,0.9)" stroke="rgba(140,184,228,0.22)" />
          {/* Sightlines */}
          {PAGES.map((p, i) => {
            const next = PAGES[(i + 1) % PAGES.length]
            const a = toRadar(p.x, p.y)
            const b = toRadar(next.x, next.y)
            return <line key={p.id} x1={a.rx} y1={a.ry} x2={b.rx} y2={b.ry} stroke="rgba(140,184,228,0.2)" strokeDasharray="2 2" />
          })}
          {/* Page markers */}
          {PAGES.map((p) => {
            const pos = toRadar(p.x, p.y)
            const isAct = p.id === activeId
            return (
              <g key={p.id} style={{ cursor: 'pointer' }} onClick={() => flyTo(p.id)}>
                <rect
                  x={pos.rx - 14}
                  y={pos.ry - 8}
                  width="28"
                  height="16"
                  rx="2"
                  fill={isAct ? 'rgba(242,184,75,0.28)' : 'rgba(140,184,228,0.14)'}
                  stroke={isAct ? '#f2b84b' : 'rgba(140,184,228,0.45)'}
                  strokeWidth={isAct ? 1.4 : 0.9}
                />
                <text x={pos.rx} y={pos.ry + 3} textAnchor="middle" fontSize="7" fill={isAct ? '#f2b84b' : '#b8d0e8'} fontFamily="ui-monospace, monospace">
                  {p.keyNum}
                </text>
              </g>
            )
          })}
          {/* Live camera frustum */}
          <rect
            x={camRadar.rx - 18 / cam.zoom}
            y={camRadar.ry - 11 / cam.zoom}
            width={36 / cam.zoom}
            height={22 / cam.zoom}
            rx="2"
            fill="none"
            stroke="#4fc3f7"
            strokeWidth="1.5"
          />
        </svg>
      </div>

      {/* Mobile / Narrow Bottom Thumb Dock (zero overlap with center board) */}
      <div className="pc-mobile-dock" role="navigation" aria-label="ボード切替ドック">
        <div className="pc-mobile-hint">
          {overviewMode ? '見たい図面をタップしてズームイン' : '← スワイプで次へ · ピンチで全5枚を俯瞰 →'}
        </div>
        <div className="pc-mobile-tabs">
          {PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`pc-mobile-tab${!overviewMode && activeId === p.id ? ' is-active' : ''}`}
              onClick={() => flyTo(p.id)}
            >
              <span className="pc-mobile-tab-num">0{p.keyNum}</span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
