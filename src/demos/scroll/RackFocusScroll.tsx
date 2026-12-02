import { useEffect, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'

/**
 * ラックフォーカス・スクロール:ページ全体を被写界深度の浅い 1 カットに見立て、スクロールでピントを面から面へ送る。
 * - 各セクション(面)に撮影距離 data-depth(m)を持たせ、ジオプター(1/距離)で補間したピント位置 D を
 *   バネ(focus puller)でスクロール位置に追従させる
 * - 本文はピント位置からの距離に応じて blur / scale / opacity、巨大な装飾文字は |1/z − D| に比例した blur とパララックス
 * - 下部のレンズ目盛り(距離指標と針)がピント位置を示す
 * ウィンドウではなく内側のスクロールコンテナの scrollTop を読み、サイズはコンテナクエリ単位(cqw/cqh)で決める。
 */

type Plane = { depth: number }
const PLANES: Plane[] = [{ depth: 0.9 }, { depth: 1.5 }, { depth: 2.5 }, { depth: 4.5 }, { depth: 30 }]

// レンズの距離目盛り(m)。ジオプターで配置し、近い側が左
const MARKS = [0.5, 0.7, 1, 1.5, 2, 3, 5, 10, Infinity]
const DMAX = 2
const DMIN = 0
const pos = (d: number) => 1 - (d - DMIN) / (DMAX - DMIN)

const ease = (t: number) => t * t * (3 - 2 * t)

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .9 0'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E\")"

const CSS = `
.rkf{--paper:#ebe8e1;--ink:#16171a;--soft:#5d5f63;--hair:rgba(22,23,26,.16);--accent:#d8442a;
  --serif:"Instrument Serif",Georgia,serif;--sans:"Geist",system-ui,sans-serif;--mono:"Geist Mono",ui-monospace,monospace;
  --gut:clamp(20px,5cqw,72px);
  position:relative;overflow:hidden;width:100%;height:100%;container-type:size;container-name:rkf;
  background:var(--paper);color:var(--ink);font:400 17px/1.6 var(--sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.rkf *,.rkf *::before,.rkf *::after{box-sizing:border-box;margin:0;padding:0}
.rkf a{color:inherit}
.rkf ::selection{background:var(--ink);color:var(--paper)}
.rkf .rkf-scroller{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;outline:none}

/* ---------- chrome ---------- */
.rkf .top{position:absolute;inset:0 0 auto 0;z-index:30;display:flex;justify-content:space-between;align-items:center;padding:22px var(--gut);pointer-events:none}
.rkf .top > *{pointer-events:auto}
.rkf .logo{font:500 15px/1 var(--mono);letter-spacing:.04em;text-decoration:none;display:flex;align-items:center;gap:.5em}
.rkf .logo i{width:7px;height:7px;border-radius:50%;background:var(--accent)}
.rkf .top nav{display:flex;gap:28px}
.rkf .top nav a{font:500 11px/1 var(--mono);letter-spacing:.18em;text-decoration:none;color:var(--soft);padding:8px 0}
.rkf .top nav a:hover{color:var(--ink)}

.rkf .lens{position:absolute;left:0;right:0;bottom:0;z-index:30;display:grid;grid-template-columns:auto 1fr auto;align-items:end;gap:28px;
  padding:0 var(--gut) 18px;font:400 10.5px/1 var(--mono);letter-spacing:.14em;color:var(--soft);pointer-events:none}
.rkf .lens .read b{display:block;font:500 13px/1 var(--mono);letter-spacing:.06em;color:var(--ink);margin-top:7px;font-variant-numeric:tabular-nums}
.rkf .lens .read b em{font-style:normal;color:var(--accent)}
.rkf .scale{position:relative;height:28px;max-width:560px;justify-self:center;width:100%}
.rkf .scale .ticks{position:absolute;left:0;right:0;bottom:0;height:7px;
  background:repeating-linear-gradient(90deg,var(--hair) 0 1px,transparent 1px 2.5%)}
.rkf .scale .ticks::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:var(--hair)}
.rkf .scale span{position:absolute;bottom:13px;transform:translateX(-50%);font-size:9.5px;letter-spacing:.06em}
.rkf .scale .needle{position:absolute;bottom:0;left:0;width:1px;height:20px;background:var(--accent);will-change:transform}
.rkf .scale .needle::before{content:"";position:absolute;left:-3px;top:-5px;border:3.5px solid transparent;border-top:5px solid var(--accent)}
.rkf .lens .spec{text-align:right}
.rkf .lens .spec b{display:block;font:500 13px/1 var(--mono);letter-spacing:.06em;color:var(--ink);margin-top:7px}

.rkf .grain{position:absolute;inset:-50%;z-index:40;pointer-events:none;opacity:.075;mix-blend-mode:multiply;
  background-image:${GRAIN};animation:rkf-grain 1s steps(6) infinite}
@keyframes rkf-grain{0%{transform:translate(0,0)}20%{transform:translate(-3%,2%)}40%{transform:translate(2%,-4%)}60%{transform:translate(-4%,-1%)}80%{transform:translate(3%,3%)}100%{transform:translate(0,0)}}
.rkf .band{position:absolute;left:0;right:0;z-index:28;pointer-events:none}
.rkf .band.t{top:0;height:96px;background:linear-gradient(var(--paper) 30%,rgba(235,232,225,0))}
.rkf .band.b{bottom:0;height:120px;background:linear-gradient(rgba(235,232,225,0),var(--paper) 62%)}
.rkf .vignette{position:absolute;inset:0;z-index:29;pointer-events:none;background:radial-gradient(120% 90% at 50% 45%,transparent 55%,rgba(22,23,26,.10))}

/* ---------- planes ---------- */
.rkf .plane{position:relative;min-height:100cqh;display:flex;flex-direction:column;justify-content:center;padding:120px var(--gut) 110px}
.rkf .content{position:relative;z-index:2;width:100%;max-width:1180px;margin:0 auto;transform-origin:50% 50%}
.rkf.js .content,.rkf.js .d{will-change:filter,transform}
.rkf .d{position:absolute;z-index:1;font-family:var(--serif);line-height:.8;color:var(--ink);pointer-events:none;user-select:none;white-space:nowrap}
.rkf .d.fg{z-index:29;mix-blend-mode:multiply}
.rkf .tag{display:flex;gap:14px;align-items:baseline;font:500 11px/1 var(--mono);letter-spacing:.2em;color:var(--soft);margin-bottom:clamp(36px,6cqw,72px)}
.rkf .tag .m{color:var(--accent)}
.rkf .tag .dm{color:var(--soft);letter-spacing:.08em}
.rkf .tag .rule{flex:1;height:1px;background:var(--hair);align-self:center;max-width:220px}

/* hero */
.rkf .hero h1{font:400 clamp(70px,15.5cqw,232px)/.86 var(--serif);letter-spacing:-.025em;margin-left:-.04em}
.rkf .hero h1 em{font-style:italic}
.rkf .role{font:500 11.5px/1.5 var(--mono);letter-spacing:.22em;color:var(--soft);margin-top:clamp(22px,3cqw,34px)}
.rkf .hero .row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:40px;align-items:end;margin-top:clamp(36px,6cqw,80px)}
.rkf .lead{font:400 clamp(19px,2cqw,25px)/1.45 var(--sans);letter-spacing:-.01em;max-width:30ch}
.rkf .cta{display:flex;gap:10px;flex-wrap:wrap}
.rkf .btn{display:inline-flex;align-items:center;gap:10px;min-height:48px;padding:0 22px;border:1px solid var(--ink);border-radius:999px;font:500 13px/1 var(--mono);letter-spacing:.06em;text-decoration:none;transition:background .3s,color .3s}
.rkf .btn.dark{background:var(--ink);color:var(--paper)}
.rkf .btn:hover{background:var(--accent);border-color:var(--accent);color:#fff}

/* services */
.rkf .svc{list-style:none;border-top:1px solid var(--hair)}
.rkf .svc li{display:grid;grid-template-columns:64px minmax(0,1.15fr) minmax(0,1fr);gap:24px;padding:clamp(22px,3cqw,34px) 0;border-bottom:1px solid var(--hair);align-items:baseline}
.rkf .num{font:500 12px/1 var(--mono);color:var(--accent);letter-spacing:.1em}
.rkf .svc h3{font:400 clamp(36px,4.6cqw,66px)/1 var(--serif);letter-spacing:-.015em}
.rkf .svc p{color:var(--soft);font-size:16px;max-width:42ch}

/* how */
.rkf .how{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(40px,6cqw,88px) clamp(32px,6cqw,96px)}
.rkf .how h3{font:400 clamp(30px,3.4cqw,48px)/1.05 var(--serif);letter-spacing:-.01em;margin-bottom:14px}
.rkf .how h3 em{font-style:italic}
.rkf .how p{color:var(--soft);font-size:16px;max-width:34ch;padding-top:14px;border-top:1px solid var(--hair)}

/* about */
.rkf .about .intro{font:400 clamp(30px,3.9cqw,56px)/1.12 var(--serif);letter-spacing:-.012em;max-width:20ch}
.rkf .about ul{list-style:none;margin-top:clamp(36px,5cqw,64px);columns:2;column-gap:56px;counter-reset:li}
.rkf .about li{break-inside:avoid;padding:14px 0 16px;border-top:1px solid var(--hair);font-size:15.5px;color:#34363a;display:grid;grid-template-columns:34px 1fr}
.rkf .about li::before{content:counter(li,decimal-leading-zero);counter-increment:li;font:500 10.5px/2.2 var(--mono);color:var(--accent)}

/* contact */
.rkf .contact .big{font:400 clamp(40px,5.6cqw,84px)/1.02 var(--serif);letter-spacing:-.022em;max-width:17ch}
.rkf .contact .big em{font-style:italic}
.rkf .links{margin-top:clamp(36px,5cqw,60px);display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--ink)}
.rkf .links div{padding:18px 0;padding-right:16px}
.rkf .links span{display:block;font:500 10.5px/1 var(--mono);letter-spacing:.2em;color:var(--soft);margin-bottom:12px}
.rkf .links a{font:400 clamp(15px,1.4cqw,18px)/1.4 var(--mono);text-decoration:none;border-bottom:1px solid var(--hair);overflow-wrap:anywhere}
.rkf .links a:hover{border-color:var(--accent);color:var(--accent)}
.rkf footer{margin-top:clamp(36px,5cqw,64px);font:500 11px/1 var(--mono);letter-spacing:.16em;color:var(--soft)}

/* decorative giants (positioned per plane) */
.rkf .d-hero-k{font-size:clamp(420px,62cqw,980px);left:-7cqw;top:-22cqh;font-style:italic;color:var(--accent);opacity:.55}
.rkf .d-hero-h{font-size:clamp(360px,46cqw,760px);right:-6cqw;top:2cqh;opacity:.13}
.rkf .d-svc-num{font-family:var(--serif);font-size:clamp(380px,48cqw,800px);right:-8cqw;top:6cqh;opacity:.1}
.rkf .d-svc-amp{font-size:clamp(340px,40cqw,640px);left:-16cqw;bottom:-30cqh;opacity:.7;font-style:italic}
.rkf .d-how-dot{width:clamp(220px,24cqw,380px);aspect-ratio:1;border-radius:50%;background:var(--accent);right:-8cqw;bottom:-12cqh;opacity:.75}
.rkf .d-how-ai{font-size:clamp(380px,50cqw,820px);left:4cqw;top:10cqh;opacity:.07;font-style:italic}
.rkf .d-about-yr{font-size:clamp(300px,36cqw,600px);right:-4cqw;top:12cqh;opacity:.09}
.rkf .d-about-sl{font-size:clamp(500px,70cqw,1100px);left:-22cqw;top:-14cqh;opacity:.6;font-style:italic}
.rkf .d-con-name{font-size:clamp(190px,23cqw,400px);left:50%;bottom:6cqh;transform:translateX(-50%);opacity:.085;letter-spacing:-.03em}
.rkf .d-con-amp{font-size:clamp(420px,52cqw,860px);right:-20cqw;top:-26cqh;opacity:.4;color:var(--ink)}

@container rkf (max-width:640px){
  .rkf .top nav{display:none}
  .rkf .lens{grid-template-columns:auto 1fr;gap:18px}
  .rkf .lens .spec{display:none}
  .rkf .scale span:nth-child(even){display:none}
  .rkf .plane{padding:96px 20px 96px}
  .rkf .hero h1{font-size:30cqw;line-height:.84}
  .rkf .hero h1 em{display:block}
  .rkf .hero .row{grid-template-columns:1fr;gap:28px}
  .rkf .svc li{grid-template-columns:1fr;gap:10px}
  .rkf .how{grid-template-columns:1fr}
  .rkf .about ul{columns:1}
  .rkf .links{grid-template-columns:1fr}
  .rkf .links div{border-bottom:1px solid var(--hair)}
  .rkf .lite-hide{display:none}
  .rkf .d-hero-k{font-size:150cqw;left:-50cqw;top:-4cqh}
  .rkf .d-hero-h{font-size:110cqw;right:-30cqw;top:auto;bottom:4cqh}
  .rkf .d-svc-amp{font-size:110cqw;left:-40cqw;bottom:-14cqh}
  .rkf .d-how-dot{width:56cqw;right:-22cqw;bottom:-6cqh}
  .rkf .d-about-sl{font-size:170cqw;left:-70cqw}
  .rkf .d-con-amp{font-size:130cqw;right:-55cqw;top:-14cqh}
  .rkf .d-con-name{font-size:34cqw;bottom:12cqh}
}
.rkf.reduce .grain{animation:none}
.rkf.reduce .d{filter:blur(28px)}
.rkf.reduce .d-con-name{filter:none}
`

const stop = (e: ReactMouseEvent) => e.preventDefault()

export function RackFocusScroll() {
  useGoogleFonts('family=Instrument+Serif:ital@0;1&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500')

  const rootRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const fdRef = useRef<HTMLElement>(null)
  const plRef = useRef<HTMLElement>(null)
  const needleRef = useRef<HTMLDivElement>(null)
  const scaleRef = useRef<HTMLDivElement>(null)

  const goTo = (e: ReactMouseEvent, id: string) => {
    e.preventDefault()
    const sc = scrollerRef.current
    if (!sc) return
    const el = sc.querySelector<HTMLElement>(`[data-plane="${id}"]`)
    if (!el) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sc.scrollTo({ top: el.offsetTop, behavior: smooth ? 'smooth' : 'auto' })
  }

  useEffect(() => {
    const root = rootRef.current
    const sc = scrollerRef.current
    const fd = fdRef.current
    const pl = plRef.current
    const needle = needleRef.current
    const scale = scaleRef.current
    if (!root || !sc || !fd || !pl || !needle || !scale) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const planes = [...sc.querySelectorAll<HTMLElement>('.plane')]
    const diop = PLANES.map((p) => 1 / p.depth)
    const contents = planes.map((p) => p.querySelector<HTMLElement>('.content')!)
    const decor = [...sc.querySelectorAll<HTMLElement>('.d')].map((el) => ({
      el,
      z: parseFloat(el.dataset.z ?? '1'),
      plane: planes.indexOf(el.closest<HTMLElement>('.plane')!),
      center: el.hasAttribute('data-center'),
      last: '',
    }))
    const lastC = contents.map(() => '')

    let vh = 0
    let tops: number[] = []
    let bots: number[] = []
    let maxScroll = 0
    let lite = false
    let scaleW = 0
    let p = 0
    let v = 0
    let target = 0
    let running = false
    let onScreen = true
    let raf = 0
    let disposed = false

    const setFd = (F: number) => {
      fd!.innerHTML = F > 25 ? '<em>∞</em>' : F.toFixed(2) + ' m'
    }

    function layout() {
      if (!sc) return
      vh = sc.clientHeight
      lite = sc.clientWidth < 640
      const sy = sc.scrollTop
      const scTop = sc.getBoundingClientRect().top
      tops = planes.map((el) => el.getBoundingClientRect().top - scTop + sy)
      bots = planes.map((el, i) => tops[i] + el.offsetHeight)
      maxScroll = sc.scrollHeight - vh
      scaleW = scale!.clientWidth
    }

    // スクロールから連続的な面インデックスを求める。焦点線(ビュー中央)が面の「保持区間」にある間はその面にピント
    function computeTarget() {
      const sy = sc!.scrollTop
      if (sy >= maxScroll - 2) return planes.length - 1
      const f = sy + vh * 0.5
      const pad = vh * (lite ? 0.13 : 0.2)
      let prevEnd = -Infinity
      for (let i = 0; i < planes.length; i++) {
        let a = tops[i] + pad
        let b = bots[i] - pad
        if (b < a) a = b = (tops[i] + bots[i]) / 2
        if (i === 0) a = -Infinity
        if (f < a) {
          const t = (f - prevEnd) / Math.max(1, a - prevEnd)
          return i - 1 + Math.min(1, Math.max(0, t))
        }
        if (f <= b) return i
        prevEnd = b
      }
      return planes.length - 1
    }

    function render() {
      const n = planes.length - 1
      const i0 = Math.max(0, Math.min(n, Math.floor(p)))
      const fr = Math.max(0, Math.min(1, p - i0))
      const i1 = Math.min(n, i0 + 1)
      const D = diop[i0] + (diop[i1] - diop[i0]) * ease(fr) // ピント位置(ジオプター)
      const sy = sc!.scrollTop
      const B = lite ? 9 : 16 // 本文の最大ぼけ
      const K = lite ? 15 : 26 // 装飾:1 ジオプターあたりのぼけ(px)
      const KMAX = lite ? 38 : 64

      for (let i = 0; i <= n; i++) {
        if (bots[i] < sy - vh * 0.2 || tops[i] > sy + vh * 1.2) continue
        const dist = Math.min(1.4, Math.abs(p - i))
        const e = ease(Math.min(1, dist * 1.15))
        const blur = e * B
        // 通り過ぎた面は手前に(大きく)、これからの面は奥に
        const sgn = p > i ? 1 : -1
        const s = 1 + sgn * e * 0.045
        const op = 1 - e * 0.55
        const f = blur < 0.15 ? 'none' : 'blur(' + blur.toFixed(2) + 'px)'
        const key = f + '|' + s.toFixed(4) + '|' + op.toFixed(3)
        if (key !== lastC[i]) {
          lastC[i] = key
          const c = contents[i].style
          c.filter = f
          c.transform = 'scale(' + s.toFixed(4) + ')'
          c.opacity = op.toFixed(3)
        }
      }

      for (const d of decor) {
        const i = d.plane
        if (bots[i] + vh * 0.6 < sy || tops[i] - vh * 0.6 > sy + vh) continue
        if (lite && d.el.offsetParent === null) continue
        const dz = 1 / d.z
        const blur = Math.min(KMAX, K * Math.abs(dz - D))
        // ドリー/パララックス:近いレイヤーほど速く動く
        const rel = ((tops[i] + bots[i]) / 2 - (sy + vh / 2)) / vh
        const par = (dz - diop[i]) * rel * (lite ? 70 : 110)
        // フォーカスブリージング:ピント送りで像がわずかに伸縮
        const breathe = 1 + (D - dz) * 0.03
        const tx = d.center ? 'translateX(-50%) ' : ''
        const key = blur.toFixed(1) + '|' + par.toFixed(1) + '|' + breathe.toFixed(3)
        if (key !== d.last) {
          d.last = key
          d.el.style.filter = blur < 0.3 ? 'none' : 'blur(' + blur.toFixed(1) + 'px)'
          d.el.style.transform = tx + 'translate3d(0,' + par.toFixed(1) + 'px,0) scale(' + breathe.toFixed(3) + ')'
        }
      }

      setFd(D <= 0.0001 ? Infinity : 1 / D)
      pl!.textContent = '0' + (Math.round(p) + 1) + ' / 05'
      needle!.style.transform = 'translateX(' + (pos(Math.max(0, Math.min(DMAX, D))) * scaleW).toFixed(1) + 'px)'
    }

    // フォーカスプラー:スクロール目標にわずかなオーバーシュート付きで追従するバネ
    function tick() {
      raf = 0
      target = computeTarget()
      const a = (target - p) * 0.11 - v * 0.42
      v += a
      p += v
      if (Math.abs(target - p) < 0.0008 && Math.abs(v) < 0.0008) {
        p = target
        v = 0
        running = false
        render()
        return
      }
      render()
      if (onScreen && !document.hidden) raf = requestAnimationFrame(tick)
      else running = false
    }
    function kick() {
      if (!running && onScreen && !document.hidden && !disposed) {
        running = true
        raf = requestAnimationFrame(tick)
      }
    }

    function clearStyles() {
      contents.forEach((c) => {
        c.style.filter = c.style.transform = c.style.opacity = ''
      })
      decor.forEach((d) => {
        d.el.style.filter = ''
        d.el.style.transform = d.center ? 'translateX(-50%)' : ''
        d.last = ''
      })
      lastC.fill('')
    }

    function staticReadout() {
      p = Math.round(computeTarget())
      const D = diop[p]
      fd!.innerHTML = D < 0.04 ? '<em>∞</em>' : (1 / D).toFixed(2) + ' m'
      pl!.textContent = '0' + (p + 1) + ' / 05'
      needle!.style.transform = 'translateX(' + (pos(Math.min(DMAX, D)) * scaleW).toFixed(1) + 'px)'
    }

    function start() {
      layout()
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      running = false
      if (reduce.matches) {
        root!.classList.remove('js')
        root!.classList.add('reduce')
        clearStyles()
        staticReadout()
        return
      }
      root!.classList.add('js')
      root!.classList.remove('reduce')
      p = target = computeTarget()
      v = 0
      render()
    }

    const onScroll = () => {
      if (!reduce.matches) kick()
      else {
        layout()
        staticReadout()
      }
    }
    const onResize = () => {
      layout()
      lastC.fill('')
      decor.forEach((d) => (d.last = ''))
      if (!reduce.matches) {
        render()
        kick()
      } else staticReadout()
    }
    const onVis = () => {
      if (!document.hidden && !reduce.matches) kick()
    }

    sc.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(onResize)
    ro.observe(sc)
    ro.observe(sc.firstElementChild as Element)
    const io = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1].isIntersecting
      if (onScreen && !reduce.matches) kick()
    })
    io.observe(root)
    document.addEventListener('visibilitychange', onVis)
    reduce.addEventListener?.('change', start)
    document.fonts?.ready.then(() => {
      if (disposed) return
      layout()
      if (!reduce.matches) render()
      else staticReadout()
    })
    start()

    return () => {
      disposed = true
      if (raf) cancelAnimationFrame(raf)
      sc.removeEventListener('scroll', onScroll)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      reduce.removeEventListener?.('change', start)
    }
  }, [])

  return (
    <div ref={rootRef} className="rkf">
      <style>{CSS}</style>
      <div ref={scrollerRef} className="rkf-scroller thin-scroll" tabIndex={0} aria-label="Rack focus page">
        <main>
          <section className="plane hero" data-plane="top">
            <div className="d d-hero-h" data-z="2.6" aria-hidden="true">
              H
            </div>
            <div className="content">
              <h1>
                Noa <em>Hartwell</em>
              </h1>
              <div className="role">AI CONSULTANT &amp; ENGINEER · REMOTE</div>
              <div className="row">
                <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
                <div className="cta">
                  <a className="btn dark" href="mailto:hello@example.com" onClick={stop}>
                    Email me
                  </a>
                  <a className="btn" href="#" onClick={stop}>
                    LinkedIn
                  </a>
                </div>
              </div>
            </div>
            <div className="d fg d-hero-k" data-z="0.42" aria-hidden="true">
              N
            </div>
          </section>

          <section className="plane" data-plane="services">
            <div className="d d-svc-num lite-hide" data-z="5" aria-hidden="true">
              03
            </div>
            <div className="content">
              <h2 className="tag">
                <span className="m" aria-hidden="true">
                  02
                </span>
                WHAT I DO<span className="rule"></span>
                <span className="dm" aria-hidden="true">
                  1.5 m
                </span>
              </h2>
              <ul className="svc">
                <li>
                  <span className="num">01</span>
                  <h3>AI agents</h3>
                  <p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p>
                </li>
                <li>
                  <span className="num">02</span>
                  <h3>Generative AI apps</h3>
                  <p>
                    LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local
                    models when your data must stay in-house.
                  </p>
                </li>
                <li>
                  <span className="num">03</span>
                  <h3>AI training for teams</h3>
                  <p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p>
                </li>
              </ul>
            </div>
            <div className="d fg d-svc-amp" data-z="0.5" aria-hidden="true">
              &amp;
            </div>
          </section>

          <section className="plane" data-plane="how">
            <div className="d d-how-ai lite-hide" data-z="9" aria-hidden="true">
              ai
            </div>
            <div className="content">
              <h2 className="tag">
                <span className="m" aria-hidden="true">
                  03
                </span>
                HOW I WORK<span className="rule"></span>
                <span className="dm" aria-hidden="true">
                  2.5 m
                </span>
              </h2>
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
                  <h3>
                    <em>Start small</em>
                  </h3>
                  <p>A short consultation, then a small PoC before any big commitment.</p>
                </div>
              </div>
            </div>
            <div className="d fg d-how-dot" data-z="0.55" aria-hidden="true"></div>
          </section>

          <section className="plane about" data-plane="about">
            <div className="d d-about-yr lite-hide" data-z="14" aria-hidden="true">
              2018
            </div>
            <div className="content">
              <h2 className="tag">
                <span className="m" aria-hidden="true">
                  04
                </span>
                ABOUT<span className="rule"></span>
                <span className="dm" aria-hidden="true">
                  4.5 m
                </span>
              </h2>
              <p className="intro">Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
              <ul>
                <li>Built two multi-agent LLM apps solo</li>
                <li>Tech lead for a local-LLM desktop app</li>
                <li>LLM-based code analysis for a legacy modernization project</li>
                <li>Earlier: AIOps platform, web and mobile apps</li>
              </ul>
            </div>
            <div className="d fg d-about-sl" data-z="0.6" aria-hidden="true">
              /
            </div>
          </section>

          <section className="plane contact" data-plane="contact">
            <div className="d d-con-name" data-z="1000" data-center="" aria-hidden="true">
              Hartwell
            </div>
            <div className="content">
              <h2 className="tag">
                <span className="m" aria-hidden="true">
                  05
                </span>
                CONTACT<span className="rule"></span>
                <span className="dm" aria-hidden="true">
                  ∞
                </span>
              </h2>
              <p className="big">
                Have an idea, or not sure where AI fits in your business? <em>Let's talk.</em>
              </p>
              <div className="links">
                <div>
                  <span>EMAIL</span>
                  <a href="mailto:hello@example.com" onClick={stop}>
                    hello@example.com
                  </a>
                </div>
                <div>
                  <span>LINKEDIN</span>
                  <a href="#" onClick={stop}>
                    linkedin.com/in/example
                  </a>
                </div>
                <div>
                  <span>GITHUB</span>
                  <a href="#" onClick={stop}>
                    github.com/example
                  </a>
                </div>
              </div>
              <footer>© 2026 Noa Hartwell</footer>
            </div>
            <div className="d fg d-con-amp lite-hide" data-z="0.45" aria-hidden="true">
              &amp;
            </div>
          </section>
        </main>
      </div>

      <header className="top">
        <a className="logo" href="#" aria-label="Noa Hartwell, top" onClick={(e) => goTo(e, 'top')}>
          NH<i></i>
        </a>
        <nav aria-label="Primary">
          <a href="#" onClick={(e) => goTo(e, 'services')}>
            SERVICES
          </a>
          <a href="#" onClick={(e) => goTo(e, 'about')}>
            ABOUT
          </a>
          <a href="#" onClick={(e) => goTo(e, 'contact')}>
            CONTACT
          </a>
        </nav>
      </header>

      <div className="lens" aria-hidden="true">
        <div className="read">
          FOCUS<b ref={fdRef}>0.90 m</b>
        </div>
        <div className="scale" ref={scaleRef}>
          <div className="ticks"></div>
          <div className="needle" ref={needleRef}></div>
          {MARKS.map((m) => (
            <span key={String(m)} style={{ left: pos(m === Infinity ? 0 : 1 / m) * 100 + '%' }}>
              {m === Infinity ? '∞' : m < 1 ? m.toFixed(1) : m}
            </span>
          ))}
        </div>
        <div className="spec">
          50 MM · T1.4<b ref={plRef}>01 / 05</b>
        </div>
      </div>
      <div className="band t" aria-hidden="true"></div>
      <div className="band b" aria-hidden="true"></div>
      <div className="vignette" aria-hidden="true"></div>
      <div className="grain" aria-hidden="true"></div>
    </div>
  )
}
