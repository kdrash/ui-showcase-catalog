import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'
import { startTextUnrolls } from './TextUnrolls.scene'

/**
 * Text Unrolls: ページの文章を1行ずつ帯にして球に巻き付け、ゆっくり回す。
 * スクロールすると各行が行頭から球をはがれ、手前に浮いてから本文の位置へ平らに着地する。
 * - 本文は普通の HTML。行の位置は Range で測り、着地したブロックだけ HTML の文字を表示する
 * - WebGL 部分は TextUnrolls.scene.ts。スクロールはカード内のスクロールコンテナの scrollTop を読む
 * - 動きを減らす設定 / WebGL なしでは、SVG の静止した文字の球と普通のページを表示する
 */

const NARROW = 640

const RING_PATHS = [
  'M -42.08 81.11 A 42.08 13.47 0 1 0 42.08 81.11 A 42.08 13.47 0 1 0 -42.08 81.11',
  'M -64.24 67.06 A 64.24 20.56 0 1 0 64.24 67.06 A 64.24 20.56 0 1 0 -64.24 67.06',
  'M -81.41 47.82 A 81.41 26.05 0 1 0 81.41 47.82 A 81.41 26.05 0 1 0 -81.41 47.82',
  'M -92.28 24.87 A 92.28 29.53 0 1 0 92.28 24.87 A 92.28 29.53 0 1 0 -92.28 24.87',
  'M -96.00 0.00 A 96.00 30.72 0 1 0 96.00 0.00 A 96.00 30.72 0 1 0 -96.00 0.00',
  'M -92.28 -24.87 A 92.28 29.53 0 1 0 92.28 -24.87 A 92.28 29.53 0 1 0 -92.28 -24.87',
  'M -81.41 -47.82 A 81.41 26.05 0 1 0 81.41 -47.82 A 81.41 26.05 0 1 0 -81.41 -47.82',
  'M -64.24 -67.06 A 64.24 20.56 0 1 0 64.24 -67.06 A 64.24 20.56 0 1 0 -64.24 -67.06',
  'M -42.08 -81.11 A 42.08 13.47 0 1 0 42.08 -81.11 A 42.08 13.47 0 1 0 -42.08 -81.11',
]
const RING_TEXT: [string, boolean][] = [
  ['Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.', false],
  ['LLM apps and content pipelines that generate text, images, and video.', true],
  ['Practical workshops so your staff can use AI tools safely and effectively in their daily work.', false],
  ['A short consultation, then a small PoC before any big commitment.', false],
  ['Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.', true],
  ['Kickoffs and workshops in person. Async by default, with a weekly call.', false],
  ['From a quick proof of concept to a working tool — cloud, or local models when your data must stay in-house.', false],
  ["Have an idea, or not sure where AI fits in your business? Let's talk.", true],
  ['WHAT I DO · HOW I WORK · ABOUT · CONTACT · AI agents · Generative AI apps · AI training for teams', false],
]

const SERVICES = [
  {
    n: '01',
    t: 'AI agents',
    d: 'Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.',
  },
  {
    n: '02',
    t: 'Generative AI apps',
    d: 'LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local models when your data must stay in-house.',
  },
  { n: '03', t: 'AI training for teams', d: 'Practical workshops so your staff can use AI tools safely and effectively in their daily work.' },
]
const HOW = [
  { t: 'Remote-first', d: 'Async by default, with a weekly call.' },
  { t: 'On-site when it matters', d: 'Kickoffs and workshops in person.' },
  { t: 'Plain language', d: 'No jargon. You always know what is being built and why.' },
  { t: 'Start small', d: 'A short consultation, then a small PoC before any big commitment.' },
]
const ABOUT = [
  'Built two multi-agent LLM apps solo',
  'Tech lead for a local-LLM desktop app',
  'LLM-based code analysis for a legacy modernization project',
  'Earlier: AIOps platform, web and mobile apps',
]

const CSS = `
.tu-root{
  --paper:#f0ede6;--ink:#151413;--mute:#66625b;--faint:#b4ada1;--rule:#d8d2c7;--accent:#e8482a;
  --serif:"Instrument Serif","Times New Roman",serif;
  --sans:"Geist",system-ui,sans-serif;
  --mono:"Geist Mono",ui-monospace,monospace;
  --gx:7cqw;
  --col:min(640px,calc(58cqw - var(--gx) - 48px));
  position:relative;overflow:hidden;container:tu / size;
  background:var(--paper);color:var(--ink);font:400 17px/1.6 var(--sans);-webkit-font-smoothing:antialiased;
}
.tu-root *{box-sizing:border-box;margin:0;padding:0}
.tu-root a{color:inherit}
.tu-root ::selection{background:var(--accent);color:var(--paper)}
.tu-scroll{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;outline:none}
.tu-gl{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;display:none}
.tu-root[data-gl] .tu-gl{display:block}

/* bar (sticky inside the scroller; negative margin keeps it out of the flow like a fixed bar) */
.tu-root .bar{position:sticky;top:0;height:64px;margin-bottom:-64px;padding:0 var(--gx);display:flex;align-items:center;justify-content:space-between;background:var(--paper);z-index:4}
.tu-root .logo{font:500 15px/1 var(--mono);letter-spacing:.04em;text-decoration:none;display:inline-flex;align-items:baseline}
.tu-root .logo i{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--accent);margin-left:3px}
.tu-root .bar nav{display:flex;gap:6px}
.tu-root .bar nav a{font:400 12px/1 var(--mono);letter-spacing:.14em;text-decoration:none;color:var(--mute);padding:10px 12px}
.tu-root .bar nav a:hover{color:var(--ink)}

/* hero */
.tu-root .hero{min-height:100cqh;display:grid;grid-template-columns:1fr 1fr;align-items:end;padding:96px 0 9cqh}
.tu-root .hero-text{padding-left:var(--gx);padding-right:24px}
.tu-root .hero h1{font:400 clamp(64px,12.6cqw,196px)/.84 var(--serif);letter-spacing:-.025em;margin-left:-.04em}
.tu-root .hero h1 span{display:block}
.tu-root .hero h1 em{font-style:italic;padding-left:.42em}
.tu-root .role{font:400 12px/1.4 var(--mono);letter-spacing:.16em;color:var(--accent);margin-top:40px}
.tu-root .lead{font:400 20px/1.5 var(--sans);max-width:27ch;margin-top:18px;color:var(--ink)}
.tu-root .cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:34px}
.tu-root .btn{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border:1px solid var(--ink);border-radius:999px;font:500 15px/1 var(--sans);text-decoration:none;transition:background .25s,color .25s}
.tu-root .btn.dark{background:var(--ink);color:var(--paper)}
.tu-root .btn:hover{background:var(--accent);border-color:var(--accent);color:var(--paper)}
.tu-root .orb-slot{position:relative;justify-self:center;align-self:center;width:min(68cqh,40cqw);aspect-ratio:1}
.tu-root .orb-slot svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.tu-root[data-gl] .orb-slot svg{display:none}
.tu-root .fallback text{font:400 6.2px var(--sans);fill:var(--mute);letter-spacing:.02em}
.tu-root .fallback .k text{fill:var(--ink)}

/* sections */
.tu-root .sec{padding:30cqh var(--gx) 0;max-width:calc(var(--col) + var(--gx) + var(--gx))}
.tu-root .label{display:flex;align-items:center;font:400 12px/1.4 var(--mono);letter-spacing:.16em;color:var(--mute);margin-bottom:64px}
.tu-root .sec-head{display:flex;align-items:center;gap:16px;margin-bottom:64px}
.tu-root .sec-head .label{margin:0}
.tu-root .sec-head::after{content:"";flex:1;height:1px;background:var(--rule)}
.tu-root .svc{list-style:none;display:grid;gap:72px}
.tu-root .num{display:block;font:400 13px/1.4 var(--mono);color:var(--accent);margin-bottom:14px}
.tu-root .svc h3{font:400 clamp(40px,4cqw,54px)/1 var(--serif);letter-spacing:-.015em}
.tu-root .svc p{font:400 17px/1.6 var(--sans);color:var(--mute);margin-top:18px;max-width:46ch}
.tu-root .how{display:grid;grid-template-columns:1fr 1fr;gap:56px 36px}
.tu-root .how h3{font:400 30px/1.05 var(--serif);letter-spacing:-.01em}
.tu-root .how p{font:400 15.5px/1.55 var(--sans);color:var(--mute);margin-top:12px}
.tu-root .about .stmt{font:400 clamp(30px,2.9cqw,38px)/1.18 var(--serif);letter-spacing:-.01em}
.tu-root .about ul{list-style:none;margin-top:48px;border-top:1px solid var(--rule)}
.tu-root .about li{display:grid;grid-template-columns:28px 1fr;padding:14px 0;border-bottom:1px solid var(--rule)}
.tu-root .about li i{font:400 13px/1.6 var(--mono);color:var(--accent);font-style:normal}
.tu-root .about li span{font:400 16px/1.55 var(--sans);color:var(--ink)}

/* contact */
.tu-root .contact{padding:30cqh var(--gx) 0;min-height:100cqh}
.tu-root .contact-grid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4cqw;align-items:center}
.tu-root .big{font:400 clamp(44px,5.6cqw,84px)/1.02 var(--serif);letter-spacing:-.02em;max-width:13.5ch}
.tu-root .end-slot{width:clamp(140px,17cqw,240px);aspect-ratio:1;margin-right:4cqw}
.tu-root .links{margin-top:72px;border-top:1px solid var(--rule);max-width:760px}
.tu-root .links .row{display:grid;grid-template-columns:130px 1fr;align-items:center;min-height:58px;border-bottom:1px solid var(--rule)}
.tu-root .links .k{font:400 11px/1.4 var(--mono);letter-spacing:.16em;color:var(--mute)}
.tu-root .links a{font:400 17px/1.4 var(--mono);text-decoration:none;justify-self:start;padding:12px 0;background:linear-gradient(var(--accent),var(--accent)) 0 calc(100% - 8px)/0 1px no-repeat;transition:background-size .35s}
.tu-root .links a:hover{background-size:100% 1px}
.tu-root footer{padding:96px var(--gx) 48px}
.tu-root footer p{font:400 12px/1.4 var(--mono);letter-spacing:.06em;color:var(--mute)}

/* hidden until its ribbon has landed (WebGL only) */
.tu-root[data-gl] [data-r]{opacity:0;transition:opacity .32s linear}
.tu-root[data-gl] [data-r][data-on]{opacity:1}

@container tu (max-width:${NARROW}px){
  .tu-root .bar,.tu-root .sec,.tu-root .contact,.tu-root footer{--gx:20px}
  .tu-root .sec{max-width:none}
  .tu-root .bar{height:56px;margin-bottom:-56px}
  .tu-root .bar nav{display:none}
  .tu-root .hero{grid-template-columns:1fr;align-items:start;padding:92px 0 56px}
  .tu-root .hero-text{display:contents}
  .tu-root .hero h1{grid-row:1;padding:0 20px;font-size:clamp(60px,20cqw,120px)}
  .tu-root .role{grid-row:2;padding:0 20px;margin-top:22px}
  .tu-root .orb-slot{grid-row:3;width:min(86cqw,46cqh);margin:4cqh 0 3cqh}
  .tu-root .lead{grid-row:4;padding:0 20px;margin-top:0;font-size:18px;max-width:none}
  .tu-root .cta{grid-row:5;padding:0 20px;margin-top:26px}
  .tu-root .sec{padding-top:22cqh}
  .tu-root .svc{gap:56px}
  .tu-root .svc h3{font-size:40px}
  .tu-root .how{grid-template-columns:1fr;gap:40px}
  .tu-root .how h3{font-size:28px}
  .tu-root .about .stmt{font-size:28px}
  .tu-root .contact{padding-top:22cqh;min-height:0}
  .tu-root .contact-grid{grid-template-columns:1fr;gap:0}
  .tu-root .end-slot{order:-1;justify-self:end;width:150px;margin:0 0 20px}
  .tu-root .big{font-size:clamp(40px,11.6cqw,56px)}
  .tu-root .links .row{grid-template-columns:96px 1fr}
  .tu-root .links a{font-size:15px;overflow-wrap:anywhere}
  .tu-root footer{padding-top:72px}
}
`

function hasWebGL() {
  try {
    const c = document.createElement('canvas')
    const g = c.getContext('webgl2') || c.getContext('webgl')
    const lose = g?.getExtension('WEBGL_lose_context')
    lose?.loseContext()
    return !!g
  } catch {
    return false
  }
}

const noNav = (e: MouseEvent) => e.preventDefault()

export function TextUnrolls() {
  useGoogleFonts('family=Geist:wght@400;500&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1')
  const uid = 'tu' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const heroRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  // decided once: the catalog reloads the page when its motion switch changes
  const [useGl] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches && hasWebGL())

  useEffect(() => {
    const root = rootRef.current
    const scroller = scrollRef.current
    const canvas = canvasRef.current
    const heroSlot = heroRef.current
    const endSlot = endRef.current
    if (!useGl || !root || !scroller || !canvas || !heroSlot || !endSlot) return
    root.dataset.gl = ''
    const stop = startTextUnrolls({
      root,
      scroller,
      canvas,
      heroSlot,
      endSlot,
      narrow: NARROW,
      colors: { ink: '#151413', faint: '#b4ada1' },
      onFail: () => delete root.dataset.gl,
    })
    return () => {
      stop()
      delete root.dataset.gl
    }
  }, [useGl])

  // in-page links scroll the inner container (the catalog uses the URL hash itself)
  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault()
    const sc = scrollRef.current
    const el = id === 'top' ? null : sc?.querySelector<HTMLElement>(`[data-sec="${id}"]`)
    if (!sc) return
    const top = el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0
    sc.scrollTo({ top, behavior: useGl ? 'smooth' : 'auto' })
  }

  return (
    <div ref={rootRef} className="tu-root h-full w-full">
      <style>{CSS}</style>
      <div ref={scrollRef} className="tu-scroll thin-scroll" tabIndex={0} aria-label="Noa Hartwell, portfolio page">
        <header className="bar">
          <a className="logo" href="#" aria-label="Noa Hartwell, top" onClick={jump('top')}>
            NH<i></i>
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

        <main>
          <section className="hero">
            <div className="hero-text">
              <h1>
                <span>Noa</span>
                <span>
                  <em>Hartwell</em>
                </span>
              </h1>
              <p className="role">AI CONSULTANT &amp; ENGINEER · REMOTE</p>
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
            <div className="orb-slot" ref={heroRef} aria-hidden="true">
              <svg className="fallback" viewBox="-110 -110 220 220" role="presentation">
                <defs>
                  {RING_PATHS.map((d, i) => (
                    <path key={i} id={`${uid}-fr${i}`} d={d} />
                  ))}
                </defs>
                {RING_TEXT.map(([t, k], i) => (
                  <g key={i} className={k ? 'k' : undefined}>
                    <text>
                      <textPath href={`#${uid}-fr${i}`}>{t + '  '}</textPath>
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </section>

          <section className="sec" data-sec="services">
            <div className="sec-head">
              <h2 className="label" data-r>
                WHAT I DO
              </h2>
            </div>
            <ol className="svc">
              {SERVICES.map((s) => (
                <li key={s.n}>
                  <span className="num" data-r>
                    {s.n}
                  </span>
                  <h3 data-r>{s.t}</h3>
                  <p data-r>{s.d}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="sec" data-sec="how">
            <div className="sec-head">
              <h2 className="label" data-r>
                HOW I WORK
              </h2>
            </div>
            <div className="how">
              {HOW.map((h) => (
                <div key={h.t}>
                  <h3 data-r>{h.t}</h3>
                  <p data-r>{h.d}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="sec about" data-sec="about">
            <div className="sec-head">
              <h2 className="label" data-r>
                ABOUT
              </h2>
            </div>
            <p className="stmt" data-r>
              Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.
            </p>
            <ul>
              {ABOUT.map((a) => (
                <li key={a}>
                  <i aria-hidden="true">—</i>
                  <span data-r>{a}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="contact" data-sec="contact">
            <div className="sec-head">
              <h2 className="label" data-r>
                CONTACT
              </h2>
            </div>
            <div className="contact-grid">
              <p className="big" data-r>
                Have an idea, or not sure where AI fits in your business? Let's talk.
              </p>
              <div className="end-slot" ref={endRef} aria-hidden="true"></div>
            </div>
            <div className="links">
              <div className="row">
                <span className="k" data-r>
                  EMAIL
                </span>
                <a data-r href="mailto:hello@example.com" onClick={noNav}>
                  hello@example.com
                </a>
              </div>
              <div className="row">
                <span className="k" data-r>
                  LINKEDIN
                </span>
                <a data-r href="#" onClick={noNav}>
                  linkedin.com/in/example
                </a>
              </div>
              <div className="row">
                <span className="k" data-r>
                  GITHUB
                </span>
                <a data-r href="#" onClick={noNav}>
                  github.com/example
                </a>
              </div>
            </div>
          </section>
        </main>
        <footer>
          <p data-r>© 2026 Noa Hartwell</p>
        </footer>
      </div>
      <canvas ref={canvasRef} className="tu-gl" aria-hidden="true" />
    </div>
  )
}
