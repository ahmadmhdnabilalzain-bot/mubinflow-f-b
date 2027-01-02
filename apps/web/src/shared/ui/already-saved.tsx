import { useT } from '../i18n/index.tsx'

/** A form sent again after a lost answer, and changed since: what the first sending saved. */
export function AlreadySaved({ title, lines }: { title: string; lines: readonly string[] }) {
  const t = useT('common')
  return (
    <div role="alert" className="grid gap-1 rounded-card border border-warn bg-warn-soft p-3">
      <p className="font-medium">{title}</p>
      {lines.map((line) => (
        <bdi key={line}>{line}</bdi>
      ))}
      <p>{t('already_saved_then')}</p>
    </div>
  )
}
