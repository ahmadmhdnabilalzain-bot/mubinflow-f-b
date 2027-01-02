import { type Fils, formatAed, parseAed } from '@mubinflow/core'
import { Check } from 'lucide-react'
import { Checkbox as RadixCheckbox, Switch as RadixSwitch } from 'radix-ui'
import {
  type ComponentPropsWithRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
  useState,
} from 'react'
import { cx } from '../lib/cx.ts'

const CONTROL =
  'w-full rounded-control border border-line bg-surface px-3 text-ink placeholder:text-ink-soft/70 aria-invalid:border-danger disabled:bg-sunken disabled:text-ink-soft'

interface FieldProps {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
  /** Keeps the label for screen readers only. */
  hideLabel?: boolean
  className?: string
}

/** Label, hint and error around one control. The control receives the ids that tie them together. */
export function Field({
  label,
  hint,
  error,
  hideLabel,
  className,
  children,
}: FieldProps & {
  children: (ids: {
    id: string
    'aria-describedby': string | undefined
    'aria-invalid': boolean | undefined
  }) => ReactNode
}) {
  const id = useId()
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    // Lets a field shrink with its column, whatever the widest thing in it.
    <div className={cx('grid min-w-0 grid-cols-1 content-start gap-1.5', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-sm font-medium'}>
        {label}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function TextField({
  label,
  hint,
  error,
  hideLabel,
  className,
  start,
  ...input
}: FieldProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> &
  ComponentPropsWithRef<'input'> & { start?: ReactNode }) {
  return (
    <Field label={label} hint={hint} error={error} hideLabel={hideLabel ?? false} className={className ?? ''}>
      {(ids) => (
        <div className="relative">
          {start && (
            <span className="absolute inset-y-0 start-3 grid place-items-center text-ink-soft">{start}</span>
          )}
          <input {...ids} {...input} className={cx(CONTROL, 'h-11', start ? 'ps-10' : '')} />
        </div>
      )}
    </Field>
  )
}

export function TextArea({
  label,
  hint,
  error,
  hideLabel,
  className,
  ...input
}: FieldProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> &
  ComponentPropsWithRef<'textarea'>) {
  return (
    <Field label={label} hint={hint} error={error} hideLabel={hideLabel ?? false} className={className ?? ''}>
      {(ids) => <textarea rows={3} {...ids} {...input} className={cx(CONTROL, 'py-2.5')} />}
    </Field>
  )
}

export interface Option {
  value: string
  label: string
  disabled?: boolean
}

/** The device's own picker: fast, familiar and accessible on tills and phones. */
export function SelectField({
  label,
  hint,
  error,
  hideLabel,
  className,
  options,
  placeholder,
  ...input
}: FieldProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> &
  ComponentPropsWithRef<'select'> & { options: Option[]; placeholder?: string }) {
  return (
    <Field label={label} hint={hint} error={error} hideLabel={hideLabel ?? false} className={className ?? ''}>
      {(ids) => (
        // Safari counts the text of a long option as width of the page. Clipped, with room left for the focus ring.
        <div className="-mx-1 min-w-0 overflow-x-clip px-1">
          <select {...ids} {...input} className={cx(CONTROL, 'h-11')}>
            {placeholder !== undefined && <option value="">{placeholder}</option>}
            {options.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </Field>
  )
}

/** Dirhams on screen, whole fils in the data. */
export function MoneyField({
  value,
  onChange,
  ...field
}: FieldProps & {
  value: Fils | null
  onChange: (value: Fils | null) => void
  disabled?: boolean
  autoFocus?: boolean
}) {
  const [text, setText] = useState(value === null ? '' : formatAed(value))
  useEffect(() => {
    setText((current) => {
      try {
        if (current.trim() !== '' && parseAed(current) === value) return current
      } catch {
        // Half-typed text such as "12." stays as it is until the field is left.
        if (value === null) return current
      }
      return value === null ? '' : formatAed(value)
    })
  }, [value])
  return (
    <TextField
      {...field}
      inputMode="decimal"
      dir="ltr"
      value={text}
      onChange={(event) => {
        const next = event.target.value.replace(',', '.')
        if (!/^-?\d*\.?\d{0,2}$/.test(next)) return
        setText(next)
        try {
          onChange(next.trim() === '' ? null : parseAed(next))
        } catch {
          onChange(null)
        }
      }}
      onBlur={() => setText(value === null ? '' : formatAed(value))}
    />
  )
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode
  hint?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4 py-1">
      <div>
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-ink-soft">
            {hint}
          </p>
        )}
      </div>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled ?? false}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full border border-line bg-sunken transition-colors data-[state=checked]:border-brand data-[state=checked]:bg-brand disabled:opacity-50"
      >
        <RadixSwitch.Thumb className="absolute start-0.5 top-0.5 size-5.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-5 rtl:data-[state=checked]:-translate-x-5" />
      </RadixSwitch.Root>
    </div>
  )
}

export function CheckboxField({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex min-h-9 items-center gap-2.5">
      <RadixCheckbox.Root
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled ?? false}
        className="grid size-5.5 shrink-0 place-items-center rounded border border-ink-soft bg-surface data-[state=checked]:border-brand data-[state=checked]:bg-brand disabled:opacity-50"
      >
        <RadixCheckbox.Indicator>
          <Check className="size-4 text-on-brand" strokeWidth={3} aria-hidden />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <label htmlFor={id}>{label}</label>
    </div>
  )
}

/** Choose several from a short list, shown as chips. */
export function ChipGroup({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label: string
  options: Option[]
  value: string[]
  onChange: (value: string[]) => void
  error?: string | undefined
}) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.value)
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              disabled={o.disabled}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={cx(
                'min-h-10 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-40',
                on ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-sunken',
              )}
            >
              {o.label}
            </button>
          )
        })}
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  )
}
