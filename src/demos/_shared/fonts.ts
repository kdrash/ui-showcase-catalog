import { useEffect } from 'react'

const loaded = new Set<string>()

/**
 * デモ専用の Google Fonts を、そのデモが表示されたときだけ読み込む。
 * 例: useGoogleFonts('family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600')
 */
export function useGoogleFonts(families: string) {
  useEffect(() => {
    if (loaded.has(families)) return
    loaded.add(families)
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = `https://fonts.googleapis.com/css2?${families}&display=swap`
    document.head.appendChild(link)
  }, [families])
}
