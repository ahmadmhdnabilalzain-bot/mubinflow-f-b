import { useCallback } from 'react'
import { ApiError } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useErrorText } from '@/shared/ui'

/** Why an order was refused. For a dish that ran short it names the dish and how many are left. */
export function useRefusalText() {
  const t = useT('ordering')
  const localName = useLocalName()
  const errorText = useErrorText('ordering')
  return useCallback(
    (error: unknown): string => {
      if (error instanceof ApiError && error.code === 'sold_out') {
        const { about, aboutAr, left } = error.details
        if (typeof about === 'string') {
          const name = localName({ name: about, nameAr: typeof aboutAr === 'string' ? aboutAr : null })
          return typeof left === 'number' && left > 0
            ? t('refusal.only_left', { name, count: left })
            : t('refusal.none_left', { name })
        }
      }
      return errorText(error)
    },
    [t, localName, errorText],
  )
}
