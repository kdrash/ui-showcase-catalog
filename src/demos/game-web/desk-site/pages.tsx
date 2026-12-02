// 机の上の物の表面に開く「ページ」。どれも普通の DOM で、文字の選択も入力もできる。
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { ItemId } from './scene'

export const PAGE_INFO: Record<ItemId, { thing: string; page: string; hint: string }> = {
  board: { thing: '壁のボード', page: '経歴', hint: 'これまでの道のり' },
  monitor: { thing: 'モニター', page: '仕事', hint: '手がけたもの 6 件' },
  phone: { thing: 'スマートフォン', page: 'いま', hint: '受付状況と近況' },
  notebook: { thing: 'ノート', page: '日誌', hint: '月に 2 回の走り書き' },
  postcard: { thing: 'はがき', page: '連絡先', hint: '依頼や感想を送る' },
}

interface PageProps { open: boolean }

// ---------- 仕事 (モニター) ----------
const WORKS: { id: string; name: string; kind: string; year: string; role: string; body: string; art: ReactNode; tint: string }[] = [
  {
    id: 'norikae', name: 'ノリカエ', kind: '路線図のための書体', year: '2025', role: '書体設計', tint: '#ff7a59',
    body: '小さく刷っても駅名がつぶれない、路線図専用の書体。3 つの太さと、1,200 の駅名を 1 字として組む合字を持つ。県内 2 社の路線図で使われている。',
    art: (<svg viewBox="0 0 120 70"><path d="M8 52 H50 L70 20 H112" fill="none" stroke="#ff7a59" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><path d="M8 20 H40 L62 52 H112" fill="none" stroke="#5ad1c2" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />{[[8, 52], [50, 52], [112, 20], [8, 20], [112, 52], [51, 36]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5.5" fill="#10131c" stroke="#fff" strokeWidth="2.4" />)}</svg>),
  },
  {
    id: 'toshokan', name: 'としょかん予約', kind: '市立図書館の予約アプリ', year: '2024', role: 'UX / UI', tint: '#ffd166',
    body: '返却期限を日付ではなく「あと何回寝たら」で数える予約アプリ。延滞が 4 割減り、子どもの利用者が倍になった。',
    art: (<svg viewBox="0 0 120 70">{[['#ffd166', 16, 34], ['#ef8354', 30, 44], ['#5ad1c2', 44, 38], ['#f4f1de', 58, 50], ['#84a9ff', 72, 30]].map(([c, x, h], i) => <rect key={i} x={x as number} y={62 - (h as number)} width="11" height={h as number} rx="1.5" fill={c as string} />)}<rect x="84" y="20" width="11" height="44" rx="1.5" fill="#ffd166" transform="rotate(16 90 62)" /><rect x="10" y="62" width="100" height="3" fill="#fff" opacity=".7" /></svg>),
  },
  {
    id: 'shiodoki', name: 'しおどき', kind: '潮見表ウィジェット', year: '2024', role: '個人制作', tint: '#5ad1c2',
    body: '釣り人のための潮見表。ホーム画面には波が 1 本だけ置かれ、その高さがいまの潮位になる。数字は触ったときだけ出る。',
    art: (<svg viewBox="0 0 120 70"><path d="M0 40 C15 20 25 20 40 40 S65 60 80 40 S105 20 120 40 V70 H0Z" fill="#5ad1c2" opacity=".35" /><path d="M0 40 C15 20 25 20 40 40 S65 60 80 40 S105 20 120 40" fill="none" stroke="#5ad1c2" strokeWidth="3" /><circle cx="60" cy="50" r="5" fill="#fff" /><path d="M60 50 V12" stroke="#fff" strokeWidth="1.5" strokeDasharray="2 3" /></svg>),
  },
  {
    id: 'koenori', name: 'コエノリ', kind: '乗り換え案内の音声 UI', year: '2023', role: '音声設計', tint: '#84a9ff',
    body: '画面を見ずに乗り換えられる音声案内。「次の角」ではなく「パン屋の匂いがしたら右」と言う。視覚障害のある 30 人と作った。',
    art: (<svg viewBox="0 0 120 70">{[10, 22, 40, 56, 34, 48, 26, 16, 38, 52, 30, 14].map((h, i) => <rect key={i} x={10 + i * 8.6} y={35 - h / 2} width="5" height={h} rx="2.5" fill={i === 4 || i === 9 ? '#fff' : '#84a9ff'} />)}</svg>),
  },
  {
    id: 'kairan', name: 'かいらんばん', kind: '商店街のデジタル回覧板', year: '2022', role: '設計 / 実装', tint: '#c792ea',
    body: '42 店が使う回覧板。読んだら判子を押す、という紙の作法をそのまま残した。既読率は紙の時代の 61% から 94% になった。',
    art: (<svg viewBox="0 0 120 70"><rect x="22" y="10" width="76" height="52" rx="3" fill="#f4f1de" /><rect x="48" y="6" width="24" height="9" rx="2" fill="#c792ea" />{[24, 32, 40].map((y) => <rect key={y} x="30" y={y} width="44" height="3" fill="#10131c" opacity=".45" />)}<circle cx="84" cy="48" r="9" fill="none" stroke="#e5484d" strokeWidth="2.5" /><path d="M79 48 H89 M84 43 V53" stroke="#e5484d" strokeWidth="2" /></svg>),
  },
  {
    id: 'hoshimono', name: 'ほしもの予報', kind: '天気と洗濯の通知', year: '2021', role: '個人制作', tint: '#ffb86b',
    body: '「今日は 14 時までに取り込む」とだけ言う通知。天気予報を見る用事の 8 割は洗濯だ、という仮説から。',
    art: (<svg viewBox="0 0 120 70"><circle cx="92" cy="20" r="10" fill="#ffb86b" /><path d="M8 26 Q60 38 112 26" fill="none" stroke="#fff" strokeWidth="1.6" />{[[26, '#84a9ff'], [50, '#f4f1de'], [74, '#ff7a59']].map(([x, c], i) => <path key={i} d={`M${x} ${30 + i} h18 l-2 24 h-14 z`} fill={c as string} />)}</svg>),
  },
]

export function WorksPage({ open }: PageProps) {
  const [sel, setSel] = useState(0)
  const w = WORKS[sel]
  return (
    <div className="pg pg-works">
      <header className="wk-bar">
        <span className="wk-dots"><i /><i /><i /></span>
        <span className="wk-url">hayase.example / 仕事</span>
        <span className="wk-count">{String(sel + 1).padStart(2, '0')} / {String(WORKS.length).padStart(2, '0')}</span>
      </header>
      <div className="wk-body">
        <ul className="wk-grid">
          {WORKS.map((x, i) => (
            <li key={x.id}>
              <button type="button" className={i === sel ? 'is-on' : ''} style={{ ['--tint' as string]: x.tint }} onClick={() => setSel(i)} onMouseEnter={() => open && setSel(i)} tabIndex={open ? 0 : -1}>
                <span className="wk-art">{x.art}</span>
                <span className="wk-name">{x.name}</span>
                <span className="wk-kind">{x.kind}</span>
              </button>
            </li>
          ))}
        </ul>
        <article className="wk-detail" key={w.id} style={{ ['--tint' as string]: w.tint }}>
          <p className="wk-year">{w.year} — {w.role}</p>
          <h2>{w.name}</h2>
          <p className="wk-sub">{w.kind}</p>
          <p className="wk-text">{w.body}</p>
          <a className="wk-link" href="#" onClick={(e) => e.preventDefault()} tabIndex={open ? 0 : -1}>事例を読む →</a>
        </article>
      </div>
    </div>
  )
}

// ---------- 日誌 (ノート) ----------
const ENTRIES = [
  { date: '11 月 18 日', title: '駅の矢印は、なぜ右上がりか', body: ['古い駅の案内板を 40 枚撮って並べたら、出口を指す矢印の 7 割が少しだけ右上を向いていた。水平に描いたつもりの線が、人の手では上がる。', 'いまの書体の矢印は完全に水平だ。正しいけれど、急いでいる人の目には止まって見える。ノリカエの矢印は 2 度だけ傾けることにした。'] },
  { date: '11 月 2 日', title: '時刻表の余白を測る', body: ['始発と終電のあいだに、何も書かれていない枠がある。印刷会社にいたころ、あの白を「休み」と呼んでいた。', '余白は情報がない場所ではなく、「この時間は来ない」という情報だ。アプリの画面でも、空の状態をいちばん先に設計するようになった。'] },
  { date: '10 月 21 日', title: '消しゴムで書く', body: ['案を足すより、消すほうがむずかしい。今週は図書館アプリの予約画面からボタンを 3 つ消した。誰にも気づかれなかった。', 'それでいい。気づかれない仕事が 8 割で、残りの 2 割だけが作品集に載る。'] },
  { date: '10 月 5 日', title: '夜の机について', body: ['仕事場の明かりは卓上ランプ 1 つにしている。照らされる範囲が狭いと、考える範囲も狭くなって、手が動く。', 'このサイトを机の形にしたのは、ここがいちばん私を説明していると思ったからだ。'] },
]

export function JournalPage({ open }: PageProps) {
  const [sel, setSel] = useState(0)
  const e = ENTRIES[sel]
  return (
    <div className="pg pg-journal">
      <section className="jn-left">
        <h2>日誌</h2>
        <p className="jn-lead">月に 2 回、仕事の途中で気づいたことを書く。</p>
        <ol>
          {ENTRIES.map((x, i) => (
            <li key={x.title}>
              <button type="button" className={i === sel ? 'is-on' : ''} onClick={() => setSel(i)} tabIndex={open ? 0 : -1}>
                <span className="jn-date">{x.date}</span>
                <span className="jn-title">{x.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="jn-foot">— 2026 年、秋の分</p>
      </section>
      <section className="jn-right" key={e.title}>
        <p className="jn-date">{e.date}</p>
        <h3>{e.title}</h3>
        {e.body.map((p, i) => <p key={i} className="jn-body">{p}</p>)}
        <svg className="jn-doodle" viewBox="0 0 120 40" aria-hidden><path d="M6 30 H78 M78 30 L64 22 M78 30 L64 38" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" transform="rotate(-4 40 30)" /><text x="86" y="26" fontSize="11" fill="currentColor">2°</text></svg>
      </section>
    </div>
  )
}

// ---------- 経歴 (壁のボード) ----------
const NOTES = [
  { year: '2014', text: '印刷会社に入る。時刻表の組版で、数字の幅ばかり見ていた。', rot: -3, color: '#f6e7a8', x: 4, y: 12 },
  { year: '2017', text: '交通系アプリの会社へ。乗り換え案内の画面を 4 年つくる。', rot: 2, color: '#f3f0e6', x: 27, y: 30 },
  { year: '2021', text: '独立。屋号は付けず、名前だけで仕事を受けることにした。', rot: -2, color: '#bfe3d8', x: 50, y: 10 },
  { year: '2023', text: '書体「ノリカエ」の設計を始める。駅名 1,200 を 1 字ずつ。', rot: 3, color: '#f3f0e6', x: 73, y: 28 },
]

export function BoardPage(_: PageProps) {
  return (
    <div className="pg pg-board">
      <h2 className="bd-title">これまで</h2>
      <svg className="bd-string" viewBox="0 0 900 630" aria-hidden><path d="M110 150 C200 250 250 190 320 260 S470 120 540 140 S690 300 760 250" fill="none" stroke="#c23b3b" strokeWidth="3" strokeDasharray="1 0" /></svg>
      {NOTES.map((n) => (
        <article key={n.year} className="bd-note" style={{ left: `${n.x}%`, top: `${n.y}%`, background: n.color, ['--rot' as string]: `${n.rot}deg` }}>
          <i className="bd-pin" />
          <b>{n.year}</b>
          <p>{n.text}</p>
        </article>
      ))}
      <article className="bd-note bd-now" style={{ left: '8%', top: '62%', ['--rot' as string]: '1.5deg' }}>
        <i className="bd-pin" />
        <b>2026 — いま</b>
        <p>週 4 日はたらき、金曜は自分の制作にあてる。海の近くに住んでいる。</p>
      </article>
      <article className="bd-card" style={{ left: '50%', top: '60%', ['--rot' as string]: '-1.5deg' }}>
        <i className="bd-pin" />
        <b>できること</b>
        <ul>{['情報設計', '書体設計', '音声 UI', 'プロトタイプ', '交通・公共の案内'].map((s) => <li key={s}>{s}</li>)}</ul>
      </article>
    </div>
  )
}

// ---------- 連絡先 (はがき) ----------
export function PostcardPage({ open }: PageProps) {
  const [sent, setSent] = useState(false)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  return (
    <form className={`pg pg-post ${sent ? 'is-sent' : ''}`} onSubmit={(e) => { e.preventDefault(); if (msg.trim()) setSent(true) }}>
      <section className="ps-left">
        <label htmlFor="dk-msg">ひとこと</label>
        <textarea id="dk-msg" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={'ご依頼、感想、道に迷った話など。'} disabled={sent} tabIndex={open ? 0 : -1} />
        {sent && <p className="ps-done">投函しました。3 日以内に返信します。</p>}
      </section>
      <section className="ps-right">
        <div className="ps-stamp" aria-hidden>
          <svg viewBox="0 0 60 72"><rect width="60" height="72" fill="#e9dcc0" /><rect x="5" y="5" width="50" height="62" fill="#27365f" /><circle cx="40" cy="22" r="8" fill="#ffd9a0" /><path d="M5 52 C18 40 26 40 34 50 S50 58 55 48 V67 H5Z" fill="#5ad1c2" /><text x="9" y="18" fontSize="9" fill="#fff" fontWeight="700">85</text></svg>
          <svg className="ps-mark" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeWidth="3" /><path d="M8 32 H72 M8 50 H72" stroke="currentColor" strokeWidth="2.4" /><text x="40" y="45" fontSize="11" textAnchor="middle" fill="currentColor" fontWeight="700">26.11.21</text></svg>
        </div>
        <p className="ps-to">早瀬 澪 行</p>
        <p className="ps-addr">mio@hayase.example</p>
        <label className="ps-field"><span>お名前</span><input value={name} onChange={(e) => setName(e.target.value)} disabled={sent} tabIndex={open ? 0 : -1} /></label>
        <button type="submit" disabled={sent || !msg.trim()} tabIndex={open ? 0 : -1}>{sent ? '投函済み' : '投函する'}</button>
      </section>
    </form>
  )
}

// ---------- いま (スマートフォン) ----------
const BUSY = new Set([1, 2, 3, 4, 8, 9, 10, 11, 15, 16, 17, 18])
const OPEN_DAYS = new Set([22, 23, 24, 25])

export function PhonePage(_: PageProps) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000)
    return () => window.clearInterval(id)
  }, [])
  const hh = String(now.getHours()).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0')
  return (
    <div className="pg pg-phone">
      <p className="ph-clock">{hh}<i>:</i>{mm}</p>
      <p className="ph-place">早瀬の机 — 海の近く</p>
      <section className="ph-card ph-status">
        <span className="ph-dot" />
        <div><b>12 月は 1 件だけ受付中</b><p>年内の着手は 22 日の週から。</p></div>
      </section>
      <section className="ph-card">
        <h3>12 月</h3>
        <ol className="ph-cal">
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
            <li key={d} className={BUSY.has(d) ? 'is-busy' : OPEN_DAYS.has(d) ? 'is-open' : ''}>{d}</li>
          ))}
        </ol>
        <p className="ph-legend"><i className="lg-busy" />予定あり<i className="lg-open" />空き</p>
      </section>
      <section className="ph-card ph-list">
        <p><span>読んでいる</span>『地図の記号と暮らし』</p>
        <p><span>聴いている</span>雨音と終電のプレイリスト</p>
        <p><span>作っている</span>ノリカエの数字 (細字)</p>
      </section>
    </div>
  )
}

export function PageFor({ id, open }: { id: ItemId; open: boolean }) {
  switch (id) {
    case 'monitor': return <WorksPage open={open} />
    case 'notebook': return <JournalPage open={open} />
    case 'board': return <BoardPage open={open} />
    case 'postcard': return <PostcardPage open={open} />
    case 'phone': return <PhonePage open={open} />
  }
}
