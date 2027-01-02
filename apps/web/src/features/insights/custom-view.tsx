import {
  CHANNELS,
  type Channel,
  CUSTOM_GROUPS,
  type CustomGroup,
  type CustomReport,
  customColumns,
  insightsApi,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, ChipGroup, SelectField, TextField, useToast } from '@/shared/ui'
import { ReportView } from './report-view.tsx'

interface Choice {
  by: CustomGroup
  show: string[]
  channel: Channel | ''
}

const START: Choice = { by: 'day', show: ['bills', 'net', 'total'], channel: '' }

/** A report put together from safe choices: what to group by, which columns, which channel. It can be kept by name. */
export function CustomView() {
  const t = useT('insights')
  const toast = useToast()
  const { canForAll, can } = useSession()
  const saved = useApi(insightsApi.customReports)
  const [choice, setChoice] = useState<Choice>(START)
  const [openId, setOpenId] = useState('')
  const [name, setName] = useState('')
  const refreshes = { refreshes: [insightsApi.customReports] }
  const save = useAction(insightsApi.saveCustomReport, {
    ...refreshes,
    onDone: () => toast('done', t('custom.saved')),
  })
  const remove = useAction(insightsApi.removeCustomReport, refreshes)
  const columns = customColumns(choice.by).filter((c) => c !== 'profit_after_cost' || can('stock.view_cost'))
  const mayKeep = canForAll('insights.manage_alerts')

  const open = (id: string) => {
    const found = saved.data?.find((r: CustomReport) => r.id === id)
    setOpenId(found ? id : '')
    setName(found?.name ?? '')
    if (found) setChoice({ by: found.by, show: found.show, channel: found.channel ?? '' })
  }

  return (
    <>
      <div className="mb-4 grid gap-3" data-no-print>
        {(saved.data?.length ?? 0) > 0 && (
          <div className="max-w-sm">
            <SelectField
              label={t('custom.kept')}
              value={openId}
              onChange={(e) => open(e.target.value)}
              options={[
                { value: '', label: t('custom.new') },
                ...(saved.data ?? []).map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <div className="w-52">
            <SelectField
              label={t('custom.by')}
              value={choice.by}
              onChange={(e) => {
                const by = e.target.value as CustomGroup
                // Columns that the new grouping does not have are forgotten.
                const kept = choice.show.filter((c) => (customColumns(by) as readonly string[]).includes(c))
                setChoice({ ...choice, by, show: kept.length > 0 ? kept : [...customColumns(by)] })
              }}
              options={CUSTOM_GROUPS.map((g) => ({ value: g, label: t(`custom.group_${g}`) }))}
            />
          </div>
          <div className="w-52">
            <SelectField
              label={t('custom.channel')}
              value={choice.channel}
              onChange={(e) => setChoice({ ...choice, channel: e.target.value as Channel | '' })}
              options={[
                { value: '', label: t('common:all') },
                ...CHANNELS.map((c) => ({ value: c, label: t(`code.${c}`) })),
              ]}
            />
          </div>
        </div>
        <ChipGroup
          label={t('custom.columns')}
          value={choice.show}
          onChange={(show) => show.length > 0 && setChoice({ ...choice, show })}
          options={columns.map((c) => ({ value: c, label: t(`col.${c}`) }))}
        />
        {mayKeep && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-64">
              <TextField label={t('custom.name')} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button
              variant="secondary"
              busy={save.isPending}
              disabled={!name.trim()}
              onClick={() => {
                const id = openId || crypto.randomUUID()
                setOpenId(id)
                save.mutate({
                  params: { id },
                  body: { name, by: choice.by, show: choice.show, channel: choice.channel || null },
                })
              }}
            >
              {t('custom.keep')}
            </Button>
            {openId && (
              <Button
                variant="secondary"
                busy={remove.isPending}
                onClick={() => {
                  remove.mutate({ params: { id: openId } })
                  open('')
                }}
              >
                {t('custom.forget')}
              </Button>
            )}
          </div>
        )}
      </div>
      <ReportView
        kind="custom"
        heading={t(`custom.group_${choice.by}`)}
        extra={{
          by: choice.by,
          show: choice.show.join(','),
          ...(choice.channel ? { channel: choice.channel } : {}),
        }}
      />
    </>
  )
}
