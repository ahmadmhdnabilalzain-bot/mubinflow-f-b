import { useEffect, useState } from 'react'
import { cx } from '../lib/cx.ts'
import { Loading } from './feedback.tsx'

/**
 * A photo or PDF kept on file, large enough to read inside the page. A PDF is served as a download, so the file is
 * fetched and shown from what was fetched; its type is set here, so that the frame can only ever show it as a PDF.
 */
export function PaperView({ url, title, className }: { url: string; title: string; className?: string }) {
  const [shown, setShown] = useState<{ url: string; pdf: boolean } | 'failed' | null>(null)
  useEffect(() => {
    let made: string | null = null
    let gone = false
    const load = async () => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`${response.status}`)
      const pdf = !(response.headers.get('content-type') ?? '').startsWith('image/')
      const blob = new Blob([await response.arrayBuffer()], pdf ? { type: 'application/pdf' } : {})
      if (gone) return
      made = URL.createObjectURL(blob)
      setShown({ url: made, pdf })
    }
    load().catch(() => setShown('failed'))
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [url])
  if (shown === null) return <Loading />
  // The link beside the paper still opens it.
  if (shown === 'failed') return null
  const frame = 'w-full rounded-card border border-line bg-white'
  return shown.pdf ? (
    <iframe src={shown.url} title={title} className={cx(frame, 'h-[70dvh]', className)} />
  ) : (
    <img src={shown.url} alt={title} className={cx(frame, 'max-h-[80dvh] object-contain', className)} />
  )
}
