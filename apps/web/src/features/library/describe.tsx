import { libraryApi, WritingStyle } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, SelectField, useErrorText, useToast } from '@/shared/ui'

/** Asks for a description made from the recipe, shows it, and hands it over only when a person takes it. */
export function DescribeDish({
  itemId,
  onUse,
}: {
  itemId: string
  onUse: (text: { description: string; descriptionAr: string }) => void
}) {
  const t = useT('library')
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('library')
  const [style, setStyle] = useState('')
  const [job, setJob] = useState<string | null>(null)
  const ask = useAction(libraryApi.askDescription)
  if (!can('catalog.manage_menu')) return null
  return (
    <div className="grid gap-3 rounded-control border border-line p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <SelectField
            label={t('describe.style')}
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            options={[
              { value: '', label: t('describe.style.usual') },
              ...WritingStyle.options.map((s) => ({ value: s, label: t(`describe.style.${s}`) })),
            ]}
          />
        </div>
        <Button
          variant="secondary"
          busy={ask.isPending}
          onClick={() =>
            ask.mutate(
              { body: { itemId, ...(style ? { style: style as WritingStyle } : {}) } },
              { onSuccess: (made) => setJob(made.id), onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('describe.open')}
        </Button>
      </div>
      {job && <Proposal key={job} id={job} onUse={onUse} />}
    </div>
  )
}

function Proposal({
  id,
  onUse,
}: {
  id: string
  onUse: (text: { description: string; descriptionAr: string }) => void
}) {
  const t = useT('library')
  const found = useApi(libraryApi.description, { params: { id }, live: ['ai'] })
  const data = found.data
  if (!data || data.status === 'waiting' || data.status === 'working') {
    return <p role="status">{t('describe.waiting')}</p>
  }
  if (data.status === 'failed' || !data.description) {
    return (
      <p role="alert" className="text-danger">
        {t('describe.failed')}
      </p>
    )
  }
  return (
    <div className="grid gap-2">
      <p dir="ltr">{data.description}</p>
      <p dir="rtl" lang="ar">
        {data.descriptionAr}
      </p>
      <p className="text-sm text-ink-soft">{t('describe.hint')}</p>
      <div>
        <Button
          onClick={() =>
            onUse({ description: data.description ?? '', descriptionAr: data.descriptionAr ?? '' })
          }
        >
          {t('describe.use')}
        </Button>
      </div>
    </div>
  )
}
