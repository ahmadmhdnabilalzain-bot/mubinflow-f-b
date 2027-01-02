import type { ConnectorInfo } from '@mubinflow/contracts'
import { useI18n, useT } from '@/shared/i18n'
import { SelectField, TextField } from '@/shared/ui'

/**
 * What one company asks for, drawn from its own declaration. A saved secret is never sent back: its box stays empty and
 * says that one is kept.
 */
export function ConnectorFields({
  company,
  values,
  saved,
  onChange,
}: {
  company: ConnectorInfo
  values: Record<string, string>
  /** The keys of the secrets already saved. */
  saved: readonly string[]
  onChange: (values: Record<string, string>) => void
}) {
  const t = useT('common')
  const { lang } = useI18n()
  const set = (key: string, value: string) => onChange({ ...values, [key]: value })
  return (
    <>
      {!company.confirmed && <p className="text-sm text-ink-soft">{t('connector.untried')}</p>}
      {company.note && <p className="text-sm text-ink-soft">{company.note[lang]}</p>}
      {company.fields.map((f) =>
        f.options ? (
          <SelectField
            key={f.key}
            label={f.label[lang]}
            value={values[f.key] ?? ''}
            onChange={(e) => set(f.key, e.target.value)}
            options={f.options.map((o) => ({ value: o.value, label: o.label[lang] }))}
          />
        ) : (
          <TextField
            key={f.key}
            label={f.label[lang]}
            hint={saved.includes(f.key) ? t('connector.kept') : (f.hint?.[lang] ?? '')}
            type={f.secret ? 'password' : 'text'}
            autoComplete="off"
            dir="ltr"
            value={values[f.key] ?? ''}
            onChange={(e) => set(f.key, e.target.value)}
          />
        ),
      )}
    </>
  )
}
