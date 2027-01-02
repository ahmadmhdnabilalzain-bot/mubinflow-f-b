import { orderingApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { TextField } from '@/shared/ui'
import { Chip } from './choice-chip.tsx'

/** Why something is cancelled or given for less: the company's usual reasons, or words of one's own. */
export function ReasonField({
  kind,
  value,
  onChange,
}: {
  kind: 'cancel' | 'discount'
  value: string
  onChange: (value: string) => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const reasons = useApi(orderingApi.reasons)
  const list = (reasons.data ?? []).filter((r) => r.kind === kind)
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-semibold">{t('reason.label')}</legend>
      <div className="flex flex-wrap gap-2">
        {list.map((reason) => (
          <Chip key={reason.id} on={value === localName(reason)} onClick={() => onChange(localName(reason))}>
            {localName(reason)}
          </Chip>
        ))}
      </div>
      <TextField
        label={t('reason.own')}
        value={value}
        maxLength={200}
        onChange={(e) => onChange(e.target.value)}
      />
    </fieldset>
  )
}
