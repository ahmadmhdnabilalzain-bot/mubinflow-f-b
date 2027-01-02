import { addDays, businessDay } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { SelectField, TextField } from '@/shared/ui'

/** The day looked ahead to, tomorrow at first, and for which branch. */
export function useDayAndBranch() {
  const t = useT('insights')
  const localName = useLocalName()
  const { me, branch } = useSession()
  const [branchId, setBranchId] = useState(branch.id)
  const [date, setDate] = useState(() => addDays(businessDay(new Date(), branch.closingHour), 1))
  const picker = (
    <div className="mb-4 flex flex-wrap gap-3" data-no-print>
      <div className="w-44">
        <TextField
          type="date"
          label={t('demand.day')}
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </div>
      {me.branches.length > 1 && (
        <div className="w-52">
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={me.branches.map((b) => ({ value: b.id, label: localName(b) }))}
          />
        </div>
      )}
    </div>
  )
  return { branchId, date, picker }
}
