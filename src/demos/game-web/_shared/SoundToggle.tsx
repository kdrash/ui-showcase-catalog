import { useSyncExternalStore } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { sfx } from './sfx'

/** 効果音の入切。見た目は className で各デモが決める */
export function SoundToggle({ className, style }: { className?: string; style?: React.CSSProperties }) {
  const on = useSyncExternalStore(sfx.subscribe, () => sfx.enabled)
  return (
    <button type="button" className={className} style={style} aria-pressed={on} aria-label={on ? '効果音を切る' : '効果音を入れる'} title={on ? '効果音: 入' : '効果音: 切'} onClick={() => sfx.setEnabled(!on)}>
      {on ? <Volume2 size={15} /> : <VolumeX size={15} />}
    </button>
  )
}
