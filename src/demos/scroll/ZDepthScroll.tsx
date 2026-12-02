import { useEffect, useRef } from 'react'
import { useGoogleFonts } from '../_shared/fonts'

/**
 * Z-Depth Scroll:スクロールすると「下」ではなく「奥」へ進むポートフォリオ。
 * - WebGL なし。sticky なステージに perspective をかけ、各セクション(plate)と装飾(decor)を
 *   translate3d(0,0,z) で奥行き方向に並べる。z = カメラ位置 − 置き場所 × S。
 * - スクロール量は「静止区間(hold)」と「移動区間(travel, easeInOutCubic)」の列に変換され、深さ s(0〜6)になる。
 *   スナップや自動送りはなく、スクロール位置がそのまま深さに対応する(rAF で軽く追従させるだけ)。
 * - 霧(fog)の関数で、遠いものは薄く、カメラを通り過ぎるものはフェードアウト。
 * - 右上のナビと右端の深さ目盛りから、内側のスクロールコンテナを各セクションの静止位置までスムーズスクロール。
 * - prefers-reduced-motion では 3D をやめ、普通の縦スクロールのページとして表示する。
 */

const CSS = String.raw`
.zds-root{
  --paper:#efebe2; --ink:#111110; --soft:#55524b; --faint:#8d887d; --hair:#cfc9bc; --accent:#ff4b1f;
  --serif:"Instrument Serif",Georgia,"Times New Roman",serif;
  --sans:"Inter Tight",system-ui,-apple-system,"Segoe UI",sans-serif;
  --mono:"JetBrains Mono",ui-monospace,Menlo,monospace;
  --gx:clamp(22px,7.5cqw,120px);
  position:relative;overflow:hidden;width:100%;height:100%;
  container:zds / size;
  background:var(--paper);color:var(--ink);
}
.zds-root *{box-sizing:border-box;margin:0;padding:0}
.zds-root a{color:inherit}
.zds-root ::selection{background:var(--accent);color:var(--paper)}
.zds-root :focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.zds-scroll{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;background:var(--paper);color:var(--ink);font:400 17px/1.6 var(--sans);-webkit-font-smoothing:antialiased;outline:none}

/* ---------- chrome (sticky overlay inside the scroller) ---------- */
.zds-chrome{position:relative;height:0;z-index:50}
.zds-root.z3d .zds-chrome{position:sticky;top:0}
.zds-root .bar{position:absolute;left:0;right:0;top:0;display:flex;justify-content:space-between;align-items:center;padding:22px var(--gx);pointer-events:none;transition:color .5s}
.zds-root .bar a{pointer-events:auto}
.zds-root .logo{font:400 30px/1 var(--serif);text-decoration:none;letter-spacing:-.01em;display:inline-flex;align-items:baseline}
.zds-root .logo i{display:inline-block;width:.2em;height:.2em;border-radius:50%;background:var(--accent);margin-left:.06em}
.zds-root .bar nav{display:flex;gap:6px;pointer-events:auto}
.zds-root .bar nav a{position:relative;font:600 13px/1 var(--mono);letter-spacing:.14em;text-decoration:none;color:var(--ink);opacity:.62;padding:12px 14px;border-radius:99px;transition:opacity .3s,background .3s}
.zds-root .bar nav a::after{content:"";position:absolute;left:14px;right:14px;bottom:5px;height:2px;background:var(--accent);transform:scaleX(0);transform-origin:0 50%;transition:transform .45s cubic-bezier(.6,0,.2,1)}
.zds-root .bar nav a:hover{opacity:1;background:rgba(20,20,18,.06)}
.zds-root .bar nav a[aria-current]{opacity:1}
.zds-root .bar nav a[aria-current]::after{transform:scaleX(1)}
.zds-root.on-ink .bar{color:var(--paper)}
.zds-root.on-ink .bar nav a{color:var(--paper)}
.zds-root.on-ink .bar nav a:hover{background:rgba(255,255,255,.1)}

/* ---------- base (flat, reduced motion) ---------- */
.zds-root .stage{position:relative}
.zds-root .plate{position:relative;padding:120px var(--gx) 96px;border-top:1px solid var(--hair)}
.zds-root .p-hero{border-top:0}
.zds-root .decor,.zds-root .depth{display:none}
.zds-root .kicker{font:500 11px/1.4 var(--mono);letter-spacing:.2em;color:var(--soft);text-transform:uppercase;display:flex;gap:14px;align-items:center}
.zds-root .kicker::before{content:"";width:26px;height:1px;background:currentColor;opacity:.6}

/* hero */
.zds-root .p-hero{min-height:100cqh;display:flex;flex-direction:column;justify-content:flex-end;gap:0}
.zds-root .role{font:500 11px/1.5 var(--mono);letter-spacing:.22em;color:var(--accent)}
.zds-root .p-hero h1{font:400 clamp(72px,16.5cqw,260px)/.82 var(--serif);letter-spacing:-.035em;margin:18px 0 0 -.04em}
.zds-root .p-hero h1 em{font-style:italic;letter-spacing:-.045em}
.zds-root .hero-foot{display:flex;justify-content:space-between;align-items:flex-end;gap:32px 48px;flex-wrap:wrap;margin-top:clamp(28px,5cqh,56px);padding-top:22px;border-top:1px solid var(--ink)}
.zds-root .lead{font:400 clamp(17px,1.6cqw,21px)/1.45 var(--sans);max-width:30ch;color:var(--ink)}
.zds-root .cta{display:flex;gap:12px;flex-wrap:wrap}
.zds-root .btn{display:inline-flex;align-items:center;gap:10px;min-height:48px;padding:0 22px;border:1px solid var(--ink);border-radius:999px;font:500 14px/1 var(--sans);text-decoration:none;transition:background .25s,color .25s}
.zds-root .btn.dark{background:var(--ink);color:var(--paper)}
.zds-root .btn.dark::after{content:"";width:6px;height:6px;border-radius:50%;background:var(--accent)}
.zds-root .btn:hover{background:var(--accent);border-color:var(--accent);color:var(--ink)}
.zds-root .hint{display:none}

/* services */
.zds-root .svc .nn{font:400 13px/1 var(--mono);color:var(--accent);letter-spacing:.1em}
.zds-root .svc h3{font:400 clamp(56px,8.4cqw,128px)/.9 var(--serif);letter-spacing:-.03em;margin:22px 0 26px}
.zds-root .svc h3 em{font-style:italic}
.zds-root .svc p{font:400 clamp(16px,1.35cqw,19px)/1.55 var(--sans);color:var(--soft);max-width:36ch}
.zds-root .svc .body{display:flex;flex-direction:column}
.zds-root .svc .meta{display:flex;justify-content:space-between;align-items:center;gap:20px;padding-bottom:16px;border-bottom:1px solid var(--ink)}

/* how */
.zds-root .how-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 clamp(28px,5cqw,80px);margin-top:28px}
.zds-root .how-grid div{padding:22px 0 26px;border-top:1px solid var(--ink)}
.zds-root .how-grid h3{font:400 clamp(30px,3.3cqw,50px)/1 var(--serif);letter-spacing:-.02em;margin-bottom:12px}
.zds-root .how-grid p{font:400 16px/1.5 var(--sans);color:var(--soft);max-width:34ch}

/* about */
.zds-root .about-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:clamp(28px,5cqw,88px);align-items:start;margin-top:30px}
.zds-root .about-lede{font:400 clamp(30px,3.4cqw,52px)/1.08 var(--serif);letter-spacing:-.015em}
.zds-root .about-lede::first-letter{color:var(--accent)}
.zds-root .about ul{list-style:none;counter-reset:a}
.zds-root .about li{counter-increment:a;display:grid;grid-template-columns:42px 1fr;padding:12px 0;border-top:1px solid var(--hair);font:400 15.5px/1.45 var(--sans);color:var(--ink)}
.zds-root .about li:last-child{border-bottom:1px solid var(--hair)}
.zds-root .about li::before{content:counter(a,decimal-leading-zero);font:400 11px/2.1 var(--mono);color:var(--accent)}

/* contact */
.zds-root .p-contact{background:var(--ink);color:var(--paper);border-top:0;display:flex;flex-direction:column;justify-content:flex-end}
.zds-root .p-contact .kicker{color:#9b978d}
.zds-root .big{font:400 clamp(44px,6.6cqw,104px)/.95 var(--serif);letter-spacing:-.025em;max-width:13ch;margin:24px 0 clamp(28px,5cqh,56px)}
.zds-root .big em{font-style:italic;color:var(--accent)}
.zds-root .links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 32px;border-top:1px solid #3a3935}
.zds-root .links div{padding:18px 0 4px}
.zds-root .links span{display:block;font:500 10.5px/1 var(--mono);letter-spacing:.2em;color:#8a867c;margin-bottom:12px}
.zds-root .links a{font:400 clamp(15px,1.35cqw,19px)/1.4 var(--mono);text-decoration:none;border-bottom:1px solid #4a4943;padding-bottom:3px;word-break:break-word;transition:border-color .25s,color .25s}
.zds-root .links a:hover{border-color:var(--accent);color:#fff}
.zds-root .p-contact footer{margin-top:clamp(28px,6cqh,64px);font:400 11px/1 var(--mono);letter-spacing:.16em;color:#8a867c;display:flex;justify-content:space-between}

/* ---------- 3D mode ---------- */
.zds-root.z3d .track{position:relative}
.zds-root.z3d .stage{position:sticky;top:0;height:100cqh;overflow:hidden;perspective:1100px;perspective-origin:50% 50%;pointer-events:none}
.zds-root.z3d .plate,.zds-root.z3d .decor{position:absolute;inset:0;border:0;transform-origin:50% 50%;backface-visibility:hidden;opacity:0}
.zds-root.z3d .plate{padding:clamp(96px,15cqh,150px) calc(var(--gx) + 34px) clamp(40px,8cqh,90px) var(--gx);display:flex;flex-direction:column;justify-content:flex-end}
.zds-root.z3d .plate.live{pointer-events:auto}
.zds-root.z3d .decor{display:block;pointer-events:none;visibility:hidden}
.zds-root.z3d .hint{display:flex;position:absolute;right:calc(var(--gx) + 34px);top:clamp(96px,15cqh,150px);font:500 10.5px/1 var(--mono);letter-spacing:.2em;color:var(--soft);align-items:center;gap:12px}
.zds-root.z3d .hint::after{content:"";width:9px;height:9px;border-radius:50%;border:1px solid var(--soft);animation:zds-pulse 2.4s cubic-bezier(.6,0,.3,1) infinite}
@keyframes zds-pulse{0%{transform:scale(.4);opacity:0}40%{opacity:1}100%{transform:scale(1.8);opacity:0}}
.zds-root.z3d .p-hero{min-height:0;justify-content:flex-end}
.zds-root.z3d .p-contact{padding-top:clamp(110px,17cqh,170px)}

/* composition per hold */
.zds-root.z3d .s1 .body{max-width:min(58cqw,760px)}
.zds-root.z3d .s2{align-items:flex-end;justify-content:flex-start}
.zds-root.z3d .s2 .body{max-width:min(54cqw,700px);margin-top:clamp(0px,4cqh,40px)}
.zds-root.z3d .s3{align-items:flex-end}
.zds-root.z3d .s3 .body{max-width:min(50cqw,660px)}

/* decor */
.zds-root .word{position:absolute;font:400 italic 22cqw/.8 var(--serif);letter-spacing:-.04em;color:var(--ink);white-space:nowrap}
.zds-root .num{position:absolute;font:400 82cqh/.74 var(--serif);letter-spacing:-.06em;color:transparent;-webkit-text-stroke:1.4px var(--ink);white-space:nowrap}
.zds-root .frame{position:absolute;inset:11cqh 6cqw}
.zds-root .frame i{position:absolute;width:28px;height:28px;border:0 solid var(--ink)}
.zds-root .frame i:nth-child(1){left:0;top:0;border-width:1px 0 0 1px}
.zds-root .frame i:nth-child(2){right:0;top:0;border-width:1px 1px 0 0}
.zds-root .frame i:nth-child(3){left:0;bottom:0;border-width:0 0 1px 1px}
.zds-root .frame i:nth-child(4){right:0;bottom:0;border-width:0 1px 1px 0}
.zds-root .frame span{position:absolute;left:40px;top:-6px;font:500 12px/1 var(--mono);letter-spacing:.18em;color:var(--ink)}
.zds-root .frame span:last-child{left:auto;right:40px;top:auto;bottom:-6px}
.zds-root .vp{position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:var(--accent)}

/* depth indicator */
.zds-root.z3d .depth{display:flex;position:absolute;right:calc(var(--gx) - 2px);top:50cqh;transform:translateY(-50%);flex-direction:column;align-items:flex-end;gap:14px;transition:color .5s}
.zds-root .depth ol{list-style:none;position:relative;height:min(42cqh,320px);width:14px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end}
.zds-root .depth ol::before{content:"";position:absolute;right:6px;top:0;bottom:0;width:1px;background:currentColor;opacity:.25}
.zds-root .depth li{position:relative;height:1px;width:14px}
.zds-root .depth button{all:unset;cursor:pointer;position:absolute;right:0;top:-10px;height:21px;width:34px;display:flex;align-items:center;justify-content:flex-end}
.zds-root .depth button::after{content:"";width:7px;height:1px;background:currentColor;opacity:.55;margin-right:3px;transition:width .3s,opacity .3s}
.zds-root .depth button:hover::after,.zds-root .depth button[aria-current]::after{width:13px;opacity:1;margin-right:0}
.zds-root .depth button span{position:absolute;right:24px;font:500 10px/1 var(--mono);letter-spacing:.16em;white-space:nowrap;opacity:0;transform:translateX(6px);transition:opacity .3s,transform .3s}
.zds-root .depth button:hover span,.zds-root .depth button:focus-visible span{opacity:1;transform:none}
.zds-root .depth button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.zds-root .depth .bead{position:absolute;right:3.5px;top:0;width:6px;height:6px;margin-top:-3px;border-radius:50%;background:var(--accent);pointer-events:none}
.zds-root .depth .z{font:500 10px/1 var(--mono);letter-spacing:.14em;writing-mode:vertical-rl;transform:rotate(180deg);opacity:.7;font-variant-numeric:tabular-nums;white-space:pre}
.zds-root.on-ink .depth{color:var(--paper)}

/* ---------- narrow containers ---------- */
@container zds (max-width:720px){
  .zds-scroll{font-size:16px}
  .zds-root .bar{padding:18px 20px}
  .zds-root .bar nav{gap:0;margin-right:-8px}
  .zds-root .bar nav a{font-size:10.5px;letter-spacing:.1em;padding:10px 7px}
  .zds-root .bar nav a::after{left:7px;right:7px;bottom:4px}
  .zds-root .bar nav a .lg{display:none}
  .zds-root .plate{padding:96px 20px 72px}
  .zds-root .p-hero h1{font-size:clamp(70px,22cqw,140px);line-height:.84}
  .zds-root .p-hero h1 em{display:block}
  .zds-root .hero-foot{flex-direction:column;align-items:flex-start}
  .zds-root .btn{flex:1 1 auto;justify-content:center}
  .zds-root .cta{width:100%}
  .zds-root .svc h3{font-size:clamp(46px,14cqw,72px);margin:18px 0 18px}
  .zds-root .how-grid{grid-template-columns:1fr;margin-top:18px}
  .zds-root .how-grid div{padding:13px 0 14px}
  .zds-root .how-grid h3{font-size:27px;margin-bottom:6px}
  .zds-root .how-grid p{font-size:14.5px}
  .zds-root .about-grid{grid-template-columns:1fr;gap:20px;margin-top:16px}
  .zds-root .about-lede{font-size:clamp(25px,7cqw,34px)}
  .zds-root .about li{grid-template-columns:30px 1fr;padding:8px 0;font-size:14px;line-height:1.4}
  .zds-root .links{grid-template-columns:1fr}
  .zds-root .links div{padding:14px 0 2px}
  .zds-root .big{font-size:clamp(42px,12.5cqw,64px)}
  .zds-root.z3d .plate{padding:88px 34px 34px 20px}
  .zds-root.z3d .p-hero{padding-bottom:40px}
  .zds-root.z3d .s1 .body,.zds-root.z3d .s2 .body,.zds-root.z3d .s3 .body{max-width:none}
  .zds-root.z3d .s2{justify-content:flex-start;padding-top:22cqh}
  .zds-root.z3d .s3{justify-content:flex-end;padding-left:20px}
  .zds-root.z3d .p-contact{padding-top:96px}
  .zds-root.z3d .hint{right:34px;top:92px}
  .zds-root.z3d .depth{right:9px}
  .zds-root .depth .z,.zds-root .depth button span{display:none}
  .zds-root .depth ol{height:30cqh}
  .zds-root .word{font-size:34cqw}
  .zds-root .num{font-size:62cqh}
  .zds-root .frame{inset:12cqh 5cqw}
  .zds-root .frame span{font-size:10px}
  .zds-root .vp{width:60px;height:60px;margin:-30px 0 0 -30px}
  .zds-root [data-m="0"]{display:none!important}
}
@container zds (max-height:620px) and (min-width:721px){
  .zds-root .svc h3{font-size:clamp(48px,7cqw,96px)}
  .zds-root .about li{padding:7px 0}
  .zds-root .big{font-size:clamp(36px,min(6.6cqw,8.4cqh),104px);max-width:16ch}
}
`

const PLATE_LABELS = ['Index', '01 Agents', '02 Apps', '03 Training', 'How I work', 'About', 'Contact']
const NAV = [
  { label: 'SERVICES', lg: '', go: 1, lo: 1, hi: 3 },
  { label: 'HOW', lg: ' I WORK', go: 4, lo: 4, hi: 4 },
  { label: 'ABOUT', lg: '', go: 5, lo: 5, hi: 5 },
  { label: 'CONTACT', lg: '', go: 6, lo: 6, hi: 6 },
]

const noNav = (e: React.MouseEvent) => e.preventDefault()

function Frame({ a, b }: { a: string; b: string }) {
  return (
    <div className="frame">
      <i />
      <i />
      <i />
      <i />
      <span>{a}</span>
      <span>{b}</span>
    </div>
  )
}

type Obj = {
  el: HTMLElement
  at: number
  plate: boolean
  far: number
  pw: number
  noFog: boolean
  card: boolean
  mobileOff: boolean
  vis: boolean | null
  z: number
  o: number
  live: boolean
}

export function ZDepthScroll() {
  useGoogleFonts('family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600')
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const sc = scrollRef.current
    if (!root || !sc) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const track = root.querySelector<HTMLElement>('.track')!
    const stage = root.querySelector<HTMLElement>('.stage')!
    const plates = Array.from(root.querySelectorAll<HTMLElement>('.plate'))
    const objs: Obj[] = Array.from(root.querySelectorAll<HTMLElement>('.plate,.decor')).map((el) => {
      const plate = el.classList.contains('plate')
      return {
        el,
        at: parseFloat(el.dataset.at ?? '0'),
        plate,
        far: el.dataset.far ? parseFloat(el.dataset.far) : plate ? 1.3 : 1.25,
        pw: el.dataset.pw ? parseFloat(el.dataset.pw) : 1.6,
        noFog: el.dataset.fog === 'none',
        card: el.dataset.fog === 'card',
        mobileOff: el.dataset.m === '0',
        vis: null,
        z: NaN,
        o: NaN,
        live: false,
      }
    })
    const N = plates.length
    const labels = PLATE_LABELS.map((l) => l.toUpperCase())
    const ol = root.querySelector<HTMLElement>('.depth ol')!
    const zOut = root.querySelector<HTMLElement>('.depth .z')!
    const bead = root.querySelector<HTMLElement>('.depth .bead')!
    const buttons = Array.from(root.querySelectorAll<HTMLElement>('.depth button'))
    const navLinks = Array.from(root.querySelectorAll<HTMLElement>('.bar nav a[data-lo]')).map((el) => ({
      el,
      lo: Number(el.dataset.lo),
      hi: Number(el.dataset.hi),
    }))

    let on = false
    let vh = 0
    let S = 2400
    let P = 1100
    let mobile = false
    let segs: { type: 0 | 1; i: number; y0: number; len: number }[] = []
    const holdMid = new Array<number>(N).fill(0)
    let target = 0
    let cur = 0
    let raf = 0
    let curStop = -1
    let inked = false
    let sNow = 0
    let inView = true

    const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
    const smooth = (t: number) => t * t * (3 - 2 * t)
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) // easeInOutCubic
    const CREEP = 0.025

    function layout() {
      vh = root!.clientHeight
      mobile = root!.clientWidth <= 720
      S = mobile ? 1700 : 2400
      P = mobile ? 760 : 1100
      stage.style.perspective = P + 'px'
      const hold = vh * (mobile ? 0.55 : 0.6)
      const travel = vh * (mobile ? 1.0 : 1.15)
      segs = []
      let y = 0
      for (let i = 0; i < N; i++) {
        const h = i === 0 ? hold * 0.6 : i === N - 1 ? hold * 0.9 : hold
        segs.push({ type: 0, i, y0: y, len: h })
        holdMid[i] = i === 0 ? 0 : y + h * 0.5
        y += h
        if (i < N - 1) {
          segs.push({ type: 1, i, y0: y, len: travel })
          y += travel
        }
      }
      track.style.height = y + vh + 'px'
      for (const o of objs) {
        o.vis = null
        o.z = NaN
        o.o = NaN
      }
    }

    // scroll position -> depth s (0..N-1): holds creep slowly, travels ease in and out
    function progressFromScroll() {
      const y = Math.max(0, sc!.scrollTop)
      for (let k = 0; k < segs.length; k++) {
        const g = segs[k]
        if (y < g.y0 + g.len || k === segs.length - 1) {
          const u = clamp((y - g.y0) / g.len, 0, 1)
          if (g.type === 0) {
            return g.i === 0 ? CREEP * u : g.i === N - 1 ? g.i - CREEP * (1 - clamp(2 * u, 0, 1)) : g.i - CREEP + 2 * CREEP * u
          }
          const a = g.i + CREEP
          const b = g.i + 1 - CREEP
          return a + (b - a) * ease(u)
        }
      }
      return 0
    }

    function fog(o: Obj, z: number) {
      if (o.noFog) {
        const d = Math.abs(sNow - Math.round(sNow))
        return z > P * 0.5 ? 0 : smooth(clamp((d - 0.04) / 0.16, 0, 1))
      }
      if (o.card) return smooth(clamp((z + 0.94 * S) / (0.14 * S), 0, 1))
      const far = o.far * S
      const near = 420
      if (z <= -far) return 0
      if (z < -near) return Math.pow(smooth((z + far) / (far - near)), o.pw)
      if (z <= 0) return 1
      return 1 - smooth(clamp(z / (P * 0.62), 0, 1))
    }

    function render(s: number) {
      sNow = s
      const cam = s * S
      for (const o of objs) {
        if (o.mobileOff && mobile) continue
        const z = cam - o.at * S
        let op = fog(o, z)
        if (z > P * 0.8) op = 0
        const vis = op > 0.003
        if (vis !== o.vis) {
          o.vis = vis
          if (o.plate) {
            if (!vis) {
              o.el.style.transform = 'translate3d(0,0,-30000px)'
              o.el.style.opacity = '0'
            }
          } else o.el.style.visibility = vis ? 'visible' : 'hidden'
        }
        if (!vis) continue
        const zr = Math.round(z * 10) / 10
        if (zr !== o.z) {
          o.z = zr
          o.el.style.transform = 'translate3d(0,0,' + zr + 'px)'
        }
        const orr = Math.round(op * 1000) / 1000
        if (orr !== o.o) {
          o.o = orr
          o.el.style.opacity = String(orr)
        }
        if (o.plate) {
          const live = Math.abs(z) < S * 0.12
          if (live !== o.live) {
            o.live = live
            o.el.classList.toggle('live', live)
          }
        }
      }
      const stop = clamp(Math.round(s), 0, N - 1)
      if (stop !== curStop) {
        if (curStop >= 0) buttons[curStop].removeAttribute('aria-current')
        buttons[stop].setAttribute('aria-current', 'step')
        curStop = stop
        for (const a of navLinks) {
          if (stop >= a.lo && stop <= a.hi) a.el.setAttribute('aria-current', 'true')
          else a.el.removeAttribute('aria-current')
        }
      }
      bead.style.transform = 'translateY(' + ((s / (N - 1)) * ol.clientHeight).toFixed(1) + 'px)'
      zOut.textContent = 'Z ' + String(Math.round(cam)).padStart(5, '0') + '  ·  ' + labels[stop]
      const ink = s > N - 1 - 0.035
      if (ink !== inked) {
        inked = ink
        root!.classList.toggle('on-ink', ink)
      }
    }

    function tick() {
      raf = 0
      const d = target - cur
      cur = Math.abs(d) < 0.0004 ? target : cur + d * (Math.abs(d) > 1.5 ? 0.12 : 0.16)
      render(cur)
      if (cur !== target && !document.hidden && inView) raf = requestAnimationFrame(tick)
    }
    function kick() {
      if (!on) return
      target = progressFromScroll()
      if (!raf && !document.hidden && inView) raf = requestAnimationFrame(tick)
    }

    // Navigation: smooth-scroll the inner scroller to a stop. Free scrolling otherwise; nothing auto-advances.
    function go(i: number, smoothScroll: boolean) {
      i = clamp(i, 0, N - 1)
      const behavior: ScrollBehavior = smoothScroll && !mq.matches ? 'smooth' : 'auto'
      if (!on) {
        const top = plates[i].getBoundingClientRect().top - sc!.getBoundingClientRect().top + sc!.scrollTop
        sc!.scrollTo({ top, behavior })
        return
      }
      sc!.scrollTo({ top: holdMid[i], behavior })
    }

    function enable() {
      on = true
      root!.classList.add('z3d')
      layout()
      target = cur = progressFromScroll()
      render(cur)
    }
    function disable() {
      on = false
      cancelAnimationFrame(raf)
      raf = 0
      root!.classList.remove('z3d', 'on-ink')
      inked = false
      track.style.height = ''
      stage.style.perspective = ''
      for (const o of objs) {
        o.el.style.transform = ''
        o.el.style.opacity = ''
        o.el.style.visibility = ''
        o.el.classList.remove('live')
        o.vis = null
        o.live = false
      }
      for (const a of navLinks) a.el.removeAttribute('aria-current')
      curStop = -1
    }
    const setMode = () => {
      sc.scrollTop = 0
      if (mq.matches) disable()
      else enable()
    }

    const goEls = Array.from(root.querySelectorAll<HTMLElement>('[data-go]'))
    const onGo = (e: Event) => {
      e.preventDefault()
      go(Number((e.currentTarget as HTMLElement).dataset.go), true)
    }
    goEls.forEach((el) => el.addEventListener('click', onGo))

    // keyboard: when focus moves into a section, bring it to its resting depth
    const onFocusIn = (e: FocusEvent) => {
      if (!on) return
      const p = (e.target as HTMLElement).closest<HTMLElement>('.plate')
      if (!p) return
      const i = plates.indexOf(p)
      if (Math.abs(cur - i) > 0.05) {
        go(i, false)
        target = cur = progressFromScroll()
        render(cur)
      }
    }
    stage.addEventListener('focusin', onFocusIn)
    sc.addEventListener('scroll', kick, { passive: true })

    // relayout on size change, keeping the same depth
    let rt = 0
    let lastW = root.clientWidth
    let lastH = root.clientHeight
    const ro = new ResizeObserver(() => {
      window.clearTimeout(rt)
      rt = window.setTimeout(() => {
        if (!on) return
        if (root.clientWidth === lastW && root.clientHeight === lastH) return
        lastW = root.clientWidth
        lastH = root.clientHeight
        const s = cur
        layout()
        let y = 0
        for (const g of segs) {
          if (g.type === 0 && Math.abs(g.i - s) <= CREEP) {
            y = g.y0 + g.len * 0.5
            break
          }
          if (g.type === 1 && s > g.i && s < g.i + 1) y = g.y0 + g.len * 0.5
        }
        if (s <= 0.001) y = 0
        sc.scrollTop = y
        target = cur = progressFromScroll()
        render(cur)
      }, 120)
    })
    ro.observe(root)

    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      if (inView) kick()
    })
    io.observe(root)
    const onVis = () => {
      if (!document.hidden) kick()
    }
    document.addEventListener('visibilitychange', onVis)
    mq.addEventListener('change', setMode)
    setMode()
    let alive = true
    document.fonts?.ready.then(() => {
      if (alive && on) render(cur)
    })

    return () => {
      alive = false
      cancelAnimationFrame(raf)
      window.clearTimeout(rt)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      mq.removeEventListener('change', setMode)
      sc.removeEventListener('scroll', kick)
      stage.removeEventListener('focusin', onFocusIn)
      goEls.forEach((el) => el.removeEventListener('click', onGo))
      disable()
    }
  }, [])

  return (
    <div ref={rootRef} className="zds-root">
      <style>{CSS}</style>
      <div ref={scrollRef} className="zds-scroll thin-scroll" tabIndex={0} aria-label="Noa Hartwell portfolio">
        <div className="zds-chrome">
          <header className="bar">
            <a className="logo" href="#" data-go="0" aria-label="Noa Hartwell, home">
              NH<i />
            </a>
            <nav aria-label="Sections">
              {NAV.map((n) => (
                <a key={n.label} href="#" data-go={n.go} data-lo={n.lo} data-hi={n.hi}>
                  {n.label}
                  {n.lg && <span className="lg">{n.lg}</span>}
                </a>
              ))}
            </nav>
          </header>
          <nav className="depth" aria-label="Depth">
            <ol>
              {PLATE_LABELS.map((l, i) => (
                <li key={l}>
                  <button type="button" data-go={i} aria-label={'Go to ' + l}>
                    <span>{l}</span>
                  </button>
                </li>
              ))}
              <span className="bead" />
            </ol>
            <span className="z" aria-hidden="true">
              Z 00000
            </span>
          </nav>
        </div>

        <main className="track">
          <div className="stage">
            {/* decorative depth objects */}
            <div className="decor" data-at="6.75" data-fog="none" aria-hidden="true">
              <div className="vp" />
            </div>
            <div className="decor" data-at="0.5" aria-hidden="true">
              <Frame a="Z 01200" b="01 / 03" />
            </div>
            <div className="decor" data-at="0.7" data-far="1" data-pw="2" aria-hidden="true">
              <div className="word" style={{ left: '-3cqw', top: '10cqh' }}>
                What I do
              </div>
            </div>
            <div className="decor" data-at="1.32" aria-hidden="true">
              <div className="num" style={{ right: '-2cqw', top: '4cqh' }}>
                01
              </div>
            </div>
            <div className="decor" data-at="1.6" aria-hidden="true" data-m="0">
              <Frame a="Z 03840" b="02 / 03" />
            </div>
            <div className="decor" data-at="2.3" aria-hidden="true">
              <div className="num" style={{ left: '-3cqw', bottom: '-6cqh' }}>
                02
              </div>
            </div>
            <div className="decor" data-at="2.6" aria-hidden="true" data-m="0">
              <Frame a="Z 06240" b="03 / 03" />
            </div>
            <div className="decor" data-at="3.34" aria-hidden="true">
              <div className="num" style={{ left: 0, bottom: '-10cqh' }}>
                03
              </div>
            </div>
            <div className="decor" data-at="3.66" data-far="0.95" data-pw="2" aria-hidden="true">
              <div className="word" style={{ left: '-4cqw', top: '4cqh' }}>
                How I work
              </div>
            </div>
            <div className="decor" data-at="4.5" aria-hidden="true">
              <Frame a="Z 10800" b="About" />
            </div>
            <div className="decor" data-at="4.66" data-far="0.95" data-pw="2" aria-hidden="true">
              <div className="word" style={{ left: '-2cqw', top: '8cqh' }}>
                About
              </div>
            </div>
            <div className="decor" data-at="5.55" aria-hidden="true" data-m="0">
              <Frame a="Z 13320" b="Contact" />
            </div>

            {/* 00 · hero */}
            <section className="plate p-hero" data-at="0">
              <p className="role">AI CONSULTANT &amp; ENGINEER · REMOTE</p>
              <h1>
                Noa <em>Hartwell</em>
              </h1>
              <div className="hero-foot">
                <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
                <div className="cta">
                  <a className="btn dark" href="mailto:hello@example.com" onClick={noNav}>
                    Email me
                  </a>
                  <a className="btn" href="#" onClick={noNav}>
                    LinkedIn
                  </a>
                </div>
              </div>
              <div className="hint" aria-hidden="true">
                SCROLL TO GO IN
              </div>
            </section>

            {/* 01-03 · what I do */}
            <section className="plate svc s1" data-at="1" aria-labelledby="zds-h-svc">
              <div className="body">
                <div className="meta">
                  <h2 className="kicker" id="zds-h-svc">
                    WHAT I DO
                  </h2>
                  <span className="nn">01 / 03</span>
                </div>
                <h3>
                  AI <em>agents</em>
                </h3>
                <p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p>
              </div>
            </section>
            <section className="plate svc s2" data-at="2" aria-label="Generative AI apps">
              <div className="body">
                <div className="meta">
                  <span className="kicker" aria-hidden="true">
                    WHAT I DO
                  </span>
                  <span className="nn">02 / 03</span>
                </div>
                <h3>
                  Generative <em>AI apps</em>
                </h3>
                <p>
                  LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local
                  models when your data must stay in-house.
                </p>
              </div>
            </section>
            <section className="plate svc s3" data-at="3" aria-label="AI training for teams">
              <div className="body">
                <div className="meta">
                  <span className="kicker" aria-hidden="true">
                    WHAT I DO
                  </span>
                  <span className="nn">03 / 03</span>
                </div>
                <h3>
                  AI training <em>for teams</em>
                </h3>
                <p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p>
              </div>
            </section>

            {/* how I work */}
            <section className="plate how" data-at="4" aria-labelledby="zds-h-how">
              <h2 className="kicker" id="zds-h-how">
                HOW I WORK
              </h2>
              <div className="how-grid">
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
            </section>

            {/* about */}
            <section className="plate about" data-at="5" aria-labelledby="zds-h-about">
              <h2 className="kicker" id="zds-h-about">
                ABOUT
              </h2>
              <div className="about-grid">
                <p className="about-lede">Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
                <ul>
                  <li>Built two multi-agent LLM apps solo</li>
                  <li>Tech lead for a local-LLM desktop app</li>
                  <li>LLM-based code analysis for a legacy modernization project</li>
                  <li>Earlier: AIOps platform, web and mobile apps</li>
                </ul>
              </div>
            </section>

            {/* contact */}
            <section className="plate p-contact" data-at="6" data-fog="card" aria-labelledby="zds-h-contact">
              <h2 className="kicker" id="zds-h-contact">
                CONTACT
              </h2>
              <p className="big">
                Have an idea, or not sure where AI fits in your business? <em>Let's talk.</em>
              </p>
              <div className="links">
                <div>
                  <span>EMAIL</span>
                  <a href="mailto:hello@example.com" onClick={noNav}>
                    hello@example.com
                  </a>
                </div>
                <div>
                  <span>LINKEDIN</span>
                  <a href="#" onClick={noNav}>
                    linkedin.com/in/example
                  </a>
                </div>
                <div>
                  <span>GITHUB</span>
                  <a href="#" onClick={noNav}>
                    github.com/example
                  </a>
                </div>
              </div>
              <footer>
                <span>© 2026 Noa Hartwell</span>
                <span aria-hidden="true">Z 14400</span>
              </footer>
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}
