export interface Palette { skyTop: string; skyHor: string; fog: string; fogD: number; sun: string; amb: string; win: string; lit: number; sunDir: [number, number, number]; ground: string }
export interface Track { title: string; artist: string; /** 曲の長さ (m)。この世界では時間ではなく道のりで測る */ len: number }
export interface Station {
  id: string; name: string; glyph: string; tag: string; color: string; ink: string
  /** この局を聴くと伸びる好み */
  stat: string
  pal: Palette
  rain?: boolean
  bpm: number
  /** 音階の根音 (MIDI) と、曲ごとの移調 */
  root: number; shift: number[]
  bass: (number | null)[]; lead: (number | null)[]; chord: (number[] | null)[]
  kick: string; snare: string; hat: string
  voice: { bass: OscillatorType; lead: OscillatorType; chord: OscillatorType; leadOct: number; swing?: number }
  tracks: Track[]
}

/** 流すときの速さ (m/s)。拍はこの速さで走ったときに bpm になる */
export const CRUISE = 15

const _ = null
export const STATIONS: Station[] = [
  {
    id: 'yunagi', name: '夕凪 FM', glyph: '凪', tag: '海ぞいの夕方に、ゆるく跳ねるやつ', color: '#ff7a2f', ink: '#2a0d00', stat: 'グルーヴ', bpm: 94,
    pal: { skyTop: '#402a78', skyHor: '#ff9a4a', fog: '#f0895a', fogD: 0.0042, sun: '#ffb26b', amb: '#7a5270', win: '#ffe0a8', lit: 0.3, sunDir: [-0.5, 0.22, -0.85], ground: '#5a4a52' },
    root: 43, shift: [0, 3, -2, 5],
    bass: [0, _, _, 0, _, _, 7, _, 0, _, _, 3, _, 5, _, _], lead: [_, _, 12, _, _, _, 10, _, _, _, 7, _, 10, _, _, _], chord: [_, _, _, _, [7, 10, 14], _, _, _, _, _, _, _, [5, 9, 12], _, _, _],
    kick: 'x..x..x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx', voice: { bass: 'sawtooth', lead: 'sine', chord: 'triangle', leadOct: 3, swing: 0.12 },
    tracks: [{ title: '国道ぞいの椰子', artist: 'ナギサ・ローライダーズ', len: 300 }, { title: '日没まであと十分', artist: 'ＭＣ はまかぜ', len: 260 }, { title: '窓は全開で', artist: 'ナギサ・ローライダーズ', len: 320 }, { title: 'うしろの席の西日', artist: 'カーステレオ兄弟', len: 280 }],
  },
  {
    id: 'mayonaka', name: '真夜中ポンプ', glyph: '夜', tag: '眠れない給油所から、低い音だけ', color: '#8a6bff', ink: '#0d0630', stat: 'チル', bpm: 78,
    pal: { skyTop: '#04051a', skyHor: '#1c2c66', fog: '#0f1840', fogD: 0.0048, sun: '#5d78d8', amb: '#232a5c', win: '#ffd36b', lit: 0.62, sunDir: [0.4, 0.5, -0.76], ground: '#23263d' },
    root: 41, shift: [0, -3, 2, -5],
    bass: [0, _, _, _, _, _, 0, _, 3, _, _, _, 5, _, _, _], lead: [_, _, _, 15, _, _, 12, _, _, _, _, 10, _, _, 7, _], chord: [[3, 7, 10, 14], _, _, _, _, _, _, _, [5, 8, 12, 15], _, _, _, _, _, _, _],
    kick: 'x.....x...x.....', snare: '....x.......x..x', hat: '..x...x...x...x.', voice: { bass: 'sine', lead: 'triangle', chord: 'triangle', leadOct: 2, swing: 0.2 },
    tracks: [{ title: '給油所の白い灯り', artist: '三番ポンプ', len: 290 }, { title: '信号ぜんぶ青', artist: 'ヨフカシ・クラブ', len: 250 }, { title: '缶コーヒーは微糖', artist: '三番ポンプ', len: 310 }, { title: '始発までの環状線', artist: 'ｙｏｒｕ', len: 270 }],
  },
  {
    id: 'shogo', name: '正午 808', glyph: '８', tag: '真昼の交差点で、四つ打ち', color: '#00d6b4', ink: '#002a24', stat: 'ビート', bpm: 124,
    pal: { skyTop: '#1d7ad4', skyHor: '#c4ecff', fog: '#cfe9f5', fogD: 0.0034, sun: '#fff3d6', amb: '#8fa9c2', win: '#a8dcff', lit: 0.02, sunDir: [0.3, 0.86, -0.4], ground: '#6f757c' },
    root: 45, shift: [0, 5, 3, -2],
    bass: [0, _, 0, _, 0, _, 0, 12, 0, _, 0, _, 3, _, 5, 7], lead: [12, _, 15, _, 19, _, 15, _, 12, _, 17, _, 19, _, 22, _], chord: [_, _, [7, 12, 15], _, _, _, [7, 12, 15], _, _, _, [5, 10, 14], _, _, _, [5, 10, 14], _],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', voice: { bass: 'square', lead: 'square', chord: 'sawtooth', leadOct: 2 },
    tracks: [{ title: 'スクランブル正午', artist: 'ＨＡＲＵ８０８', len: 310 }, { title: '歩道橋の上のＤＪ', artist: 'ひるやすみ電子団', len: 270 }, { title: '百円玉のシンセ', artist: 'ＨＡＲＵ８０８', len: 290 }, { title: '午後は半休', artist: 'ひるやすみ電子団', len: 260 }],
  },
  {
    id: 'uten', name: '雨天ガレージ', glyph: '雨', tag: 'シャッターの中で鳴らす歪み', color: '#f0e63c', ink: '#262300', stat: 'ガレージ', bpm: 108, rain: true,
    pal: { skyTop: '#444e5a', skyHor: '#97a19a', fog: '#8a948e', fogD: 0.0062, sun: '#b9c2b6', amb: '#69726e', win: '#ffe2a8', lit: 0.4, sunDir: [-0.2, 0.7, -0.68], ground: '#3d4347' },
    root: 40, shift: [0, 5, 7, 3],
    bass: [0, 0, _, 0, 0, _, 0, _, 3, 3, _, 3, 5, 5, 7, _], lead: [_, _, _, _, 12, _, 15, 12, _, _, _, _, 10, _, 12, _], chord: [[0, 7, 12], _, _, [0, 7, 12], _, _, _, _, [3, 10, 15], _, _, [5, 12, 17], _, _, _, _],
    kick: 'x.x...x.x.x...x.', snare: '....x.......x.x.', hat: 'x.x.x.x.x.x.x.x.', voice: { bass: 'sawtooth', lead: 'sawtooth', chord: 'sawtooth', leadOct: 2 },
    tracks: [{ title: 'シャッター半分', artist: 'ザ・ぬれタイヤ', len: 280 }, { title: 'ワイパー最速', artist: 'ザ・ぬれタイヤ', len: 250 }, { title: '傘はトランクの中', artist: '高架下三人組', len: 300 }, { title: '水たまりを踏む', artist: '高架下三人組', len: 270 }],
  },
  {
    id: 'engawa', name: '縁側ダブ', glyph: '縁', tag: '朝の裏拍、あくびつき', color: '#ff4f8b', ink: '#33001a', stat: 'ゆるさ', bpm: 72,
    pal: { skyTop: '#62bcd6', skyHor: '#ffd3dc', fog: '#ffcdd6', fogD: 0.004, sun: '#fff0c4', amb: '#a8909c', win: '#ffffff', lit: 0.04, sunDir: [0.7, 0.3, -0.64], ground: '#7b6a70' },
    root: 38, shift: [0, 2, 5, -3],
    bass: [0, _, _, 0, _, _, 7, _, _, _, 5, _, 3, _, _, _], lead: [_, _, _, _, _, _, _, 19, _, 17, _, 14, _, _, _, _], chord: [_, _, [7, 10, 14], _, _, _, [7, 10, 14], _, _, _, [5, 9, 12], _, _, _, [5, 9, 12], _],
    kick: '........x.......', snare: '........x.......', hat: '..x...x...x...x.', voice: { bass: 'sine', lead: 'sine', chord: 'square', leadOct: 2, swing: 0.1 },
    tracks: [{ title: '洗濯物がゆれている', artist: 'えんがわ・サウンドシステム', len: 290 }, { title: '麦茶おかわり', artist: 'えんがわ・サウンドシステム', len: 260 }, { title: '猫が伸びる 16 小節', artist: 'にわさき楽団', len: 300 }, { title: '二度寝のベースライン', artist: 'にわさき楽団', len: 270 }],
  },
]
