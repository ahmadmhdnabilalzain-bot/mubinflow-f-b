import type { GatewayCheck, GatewaySettings } from '@mubinflow/contracts'
import { ApiError } from '@/shared/api/client'
import { useI18n, useT } from '@/shared/i18n'
import { useErrorText } from '@/shared/ui'

type Company = GatewaySettings['companies'][number]

const labelled = (company: Company | undefined, lang: 'en' | 'ar', keys: string[]) =>
  keys.flatMap((key) => company?.fields.find((field) => field.key === key)?.label[lang] ?? [])

/** An error of saving an account, naming the field when a key does not look like one. */
export function useKeyError(company: Company | undefined) {
  const t = useT('payments')
  const errorText = useErrorText('payments')
  const { lang } = useI18n()
  return (error: unknown) => {
    const [label] =
      error instanceof ApiError && error.code === 'key_shape'
        ? labelled(company, lang, [String(error.details.field)])
        : []
    return label ? t('settings.key_shape', { field: label }) : errorText(error)
  }
}

/** What the company said about the saved keys. */
export function KeyCheck({ result, company }: { result: GatewayCheck; company: Company | undefined }) {
  const t = useT('payments')
  const { lang } = useI18n()
  return (
    <p
      role="status"
      className={`rounded-control p-2 ${result.ok ? 'bg-good-soft text-good' : 'bg-warn-soft text-warn'}`}
    >
      {t(`settings.check_${result.ok ? 'ok' : result.problem}`, {
        fields: labelled(company, lang, result.fields).join(lang === 'ar' ? '، ' : ', '),
      })}
    </p>
  )
}
