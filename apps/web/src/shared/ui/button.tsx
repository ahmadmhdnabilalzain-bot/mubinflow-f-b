import { LoaderCircle } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { cx } from '../lib/cx.ts'

const VARIANTS = {
  primary: 'bg-brand text-on-brand hover:bg-brand-strong',
  secondary: 'bg-surface text-ink border border-line hover:bg-sunken',
  quiet: 'text-ink hover:bg-sunken',
  danger: 'bg-danger text-on-danger hover:opacity-90',
} as const
const SIZES = {
  sm: 'min-h-9 px-3 py-1 text-sm gap-1.5',
  md: 'min-h-11 px-4 py-1 text-[0.9375rem] gap-2',
  /** For tills, tablets and phones held in one hand. */
  lg: 'min-h-14 px-5 text-lg gap-2.5',
} as const
const SHAPE =
  'inline-flex items-center justify-center rounded-control font-medium transition-colors select-none'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
  busy?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        SHAPE,
        'disabled:opacity-50 disabled:pointer-events-none',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
}

/** Goes to another page and looks like a button, for the first step an empty page offers. */
export function LinkButton({
  to,
  variant = 'primary',
  size = 'md',
  icon,
  focus = false,
  onClick,
  children,
}: Pick<ButtonProps, 'variant' | 'size' | 'icon' | 'children'> & {
  to: string
  /** Takes the keyboard when it appears, so that Enter goes on. */
  focus?: boolean
  onClick?: (() => void) | undefined
}) {
  const link = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (focus) link.current?.focus()
  }, [focus])
  return (
    <Link ref={link} to={to} onClick={onClick} className={cx(SHAPE, VARIANTS[variant], SIZES[size])}>
      {icon}
      {children}
    </Link>
  )
}

/** A button that shows only an icon. The label is required, for screen readers and as a tooltip. */
export function IconButton({
  label,
  children,
  className,
  size = 'md',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  label: string
  size?: 'sm' | 'md' | 'lg'
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-grid place-items-center rounded-control text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' ? 'size-9' : size === 'md' ? 'size-11' : 'size-14',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
