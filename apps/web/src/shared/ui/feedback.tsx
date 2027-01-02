import { CircleAlert, CircleCheck, Inbox, LoaderCircle } from 'lucide-react'
import { Toast as Radix } from 'radix-ui'
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'
import { ApiError } from '../api/client.ts'
import { useI18n, useT } from '../i18n/index.tsx'
import { cx } from '../lib/cx.ts'
import { Button } from './button.tsx'

/**
 * Turns any error into a sentence for the person: the module's own "errors.<code>" text first, then the general one.
 * const errorText = useErrorText('stock')
 */
export function useErrorText(namespace = 'common') {
  const { lookup, lang } = useI18n()
  return useCallback(
    (error: unknown): string => {
      const code = error instanceof ApiError ? error.code : 'unexpected'
      const written = lookup(namespace, `errors.${code}`) ?? lookup('common', `errors.${code}`)
      if (written) return written
      // The server explains itself in English only.
      return lang === 'en' && error instanceof Error
        ? error.message
        : (lookup('common', 'errors.unexpected') ?? '')
    },
    [lookup, lang, namespace],
  )
}

interface ToastItem {
  id: number
  kind: 'done' | 'error'
  text: string
}
const ToastContext = createContext<(kind: ToastItem['kind'], text: string) => void>(() => {})

/** const toast = useToast(); toast('done', t('saved')) */
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const { lang } = useI18n()
  const t = useT('common')
  const show = useCallback((kind: ToastItem['kind'], text: string) => {
    setItems((all) => [...all.slice(-2), { id: Date.now() + Math.random(), kind, text }])
  }, [])
  return (
    <ToastContext.Provider value={show}>
      <Radix.Provider
        label={t('notification')}
        swipeDirection={lang === 'ar' ? 'left' : 'right'}
        duration={4500}
      >
        {children}
        {items.map((item) => (
          <Radix.Root
            key={item.id}
            type={item.kind === 'error' ? 'foreground' : 'background'}
            onOpenChange={(open) => !open && setItems((all) => all.filter((i) => i.id !== item.id))}
            className={cx(
              'flex items-center gap-3 rounded-card border bg-surface px-4 py-3 shadow-lg',
              item.kind === 'error' ? 'border-danger' : 'border-line',
            )}
          >
            {item.kind === 'error' ? (
              <CircleAlert className="size-5 shrink-0 text-danger" aria-hidden />
            ) : (
              <CircleCheck className="size-5 shrink-0 text-brand" aria-hidden />
            )}
            <Radix.Description>{item.text}</Radix.Description>
          </Radix.Root>
        ))}
        <Radix.Viewport
          label={t('notifications')}
          className="fixed bottom-4 end-4 z-[60] grid w-[min(24rem,calc(100vw-2rem))] gap-2"
        />
      </Radix.Provider>
    </ToastContext.Provider>
  )
}

export function Loading({ label }: { label?: string }) {
  const t = useT('common')
  return (
    <div className="grid place-items-center gap-3 py-16 text-ink-soft" role="status">
      <LoaderCircle className="size-7 animate-spin" aria-hidden />
      <span className="text-sm">{label ?? t('loading')}</span>
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT('common')
  const text = useErrorText()
  return (
    <div className="grid justify-items-center gap-3 py-16 text-center" role="alert">
      <CircleAlert className="size-8 text-danger" aria-hidden />
      <p className="font-medium">{t('errors.title')}</p>
      <p className="max-w-prose text-ink-soft">{text(error)}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t('retry')}
        </Button>
      )}
    </div>
  )
}

/** Say what belongs here and offer the button that creates the first one. */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-card border border-dashed border-line px-6 py-14 text-center">
      <Inbox className="size-8 text-ink-soft" aria-hidden />
      <p className="font-medium">{title}</p>
      {body && <p className="max-w-prose text-ink-soft">{body}</p>}
      {action}
    </div>
  )
}

/**
 * Shows loading and errors for a read, then the content. While another day or filter loads, the previous answer stays
 * to be read but takes no taps: a shift, a booking or a tax return would land on what was there before.
 */
export function QueryView<T>({
  query,
  children,
}: {
  query: {
    data: T | undefined
    error: unknown
    isPending: boolean
    isPlaceholderData?: boolean
    refetch: () => unknown
  }
  children: (data: T) => ReactNode
}) {
  if (query.data !== undefined) {
    return (
      <div className="contents" inert={query.isPlaceholderData === true}>
        {children(query.data)}
      </div>
    )
  }
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <Loading />
}
