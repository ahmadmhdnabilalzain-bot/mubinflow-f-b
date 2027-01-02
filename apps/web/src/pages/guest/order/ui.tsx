import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from 'react'
import { useText } from './text.ts'

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

const LOOKS = {
  primary: 'bg-brand text-on-brand',
  secondary: 'border border-line bg-surface text-ink',
  quiet: 'text-brand underline-offset-2 hover:underline',
}

export function Button({
  look = 'primary',
  wide,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOKS; wide?: boolean }) {
  return (
    <button
      type="button"
      className={cx(
        'min-h-12 rounded-control px-4 py-2 font-semibold disabled:opacity-50',
        LOOKS[look],
        wide && 'w-full',
        className,
      )}
      {...props}
    />
  )
}

export function Field({
  label,
  hint,
  area,
  ...props
}: {
  label: string
  hint?: string
  area?: boolean
  value: string
  onChange: (value: string) => void
  type?: string
  maxLength?: number
  inputMode?: 'numeric' | 'tel' | 'decimal' | 'email'
  autoComplete?: string
  ltr?: boolean
}) {
  const id = useId()
  const { value, onChange, ltr, ...rest } = props
  const shared = {
    id,
    value,
    ...(ltr ? { dir: 'ltr' as const } : {}),
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    className: 'w-full rounded-control border border-line bg-surface px-3 py-2 text-base',
  }
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {area ? <textarea rows={2} {...shared} maxLength={rest.maxLength} /> : <input {...rest} {...shared} />}
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
    </div>
  )
}

/** A panel that slides over the page. The browser's own dialog keeps focus inside and closes on Escape. */
export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const { t } = useText()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      className="m-0 mt-auto flex max-h-[92dvh] w-full max-w-none flex-col rounded-t-card bg-surface p-0 sm:m-auto sm:max-w-lg sm:rounded-card"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        <Button look="quiet" onClick={onClose}>
          {t('close')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      {footer && <div className="border-t border-line p-3">{footer}</div>}
    </dialog>
  )
}

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="rounded-control bg-warn-soft p-3 font-medium text-ink">
      {children}
    </p>
  ) : null
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-control bg-info-soft p-3">{children}</p>
}
