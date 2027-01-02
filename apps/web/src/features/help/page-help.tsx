import { X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { HelpButton, HelpContext, IconButton } from '@/shared/ui'

/** The name of a page's help texts: its address. */
export const helpId = (route: { path: string }) => route.path || 'home'

/** Set to "off" on a screen, help never opens by itself there; the "?" still shows it. */
const NEVER_BY_ITSELF = 'mf.help'
const seenBy = (userId: string) => `mf.help.${userId}`
const read = (key: string): string[] => JSON.parse(localStorage.getItem(key) ?? '[]')

/**
 * A few sentences on what a page is for and the first step on it. Open the first time a person comes to the page on
 * this screen, and behind the "?" after that.
 */
export function PageHelp({
  id,
  fill = false,
  children,
}: {
  id: string
  fill?: boolean
  children: ReactNode
}) {
  const t = useT('help')
  const { me } = useSession()
  const key = seenBy(me.user.id)
  const [open, setOpen] = useState(
    () => localStorage.getItem(NEVER_BY_ITSELF) !== 'off' && !read(key).includes(id),
  )
  const [buttons, setButtons] = useState(0)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const seen = read(key)
    if (!seen.includes(id)) localStorage.setItem(key, JSON.stringify([...seen, id]))
    setReady(true)
  }, [key, id])

  const toggle = useCallback(() => setOpen((now) => !now), [])
  const placed = useCallback(() => {
    setButtons((n) => n + 1)
    return () => setButtons((n) => n - 1)
  }, [])
  const help = useMemo(() => ({ open, toggle, placed }), [open, toggle, placed])

  const panel = open && (
    <aside
      aria-label={t('title')}
      className="mb-4 flex shrink-0 items-start gap-3 rounded-card border border-info/30 bg-info-soft p-4 print:hidden"
    >
      <div className="min-w-0 flex-1">
        <p>{t(`${id}.body`)}</p>
        <p className="mt-2 font-semibold">
          {t('first')} {t(`${id}.first`)}
        </p>
      </div>
      <IconButton label={t('close')} size={fill ? 'lg' : 'md'} onClick={() => setOpen(false)}>
        <X className="size-5" aria-hidden />
      </IconButton>
    </aside>
  )

  return (
    <HelpContext.Provider value={help}>
      <div className={fill ? 'flex h-full flex-col' : undefined}>
        {panel && <div className={fill ? 'max-h-1/2 overflow-y-auto px-3 pt-3' : undefined}>{panel}</div>}
        <div className={fill ? 'min-h-0 flex-1' : undefined}>{children}</div>
        {/* A page whose header has no room for the button gets one of its own, out of the way at the end. */}
        {ready && buttons === 0 && (
          <div className="flex justify-end px-3 print:hidden">
            <OwnButton size={fill ? 'lg' : 'md'} />
          </div>
        )}
      </div>
    </HelpContext.Provider>
  )
}

/** The fallback button, which does not count itself as one a header placed. */
function OwnButton({ size }: { size: 'md' | 'lg' }) {
  return (
    <HelpContext.Consumer>
      {(help) =>
        help && (
          <HelpContext.Provider value={{ ...help, placed: noCount }}>
            <HelpButton size={size} />
          </HelpContext.Provider>
        )
      }
    </HelpContext.Consumer>
  )
}
const noCount = () => () => undefined
