import type { CateringEvent } from '@mubinflow/contracts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { EventForm } from '@/features/segments/event-form.tsx'
import { useEventKind } from '@/features/segments/events/kind.ts'
import { PrivatePageSwitch } from '@/features/segments/events/private-page.tsx'
import { STATUS_TONES } from '@/features/segments/status.ts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, EmptyState, ExportButton, PageHeader, QueryView, Table } from '@/shared/ui'

export default function EventList() {
  const t = useT('segments')
  const { api, path, atVenue } = useEventKind()
  const navigate = useNavigate()
  const [which, setWhich] = useState<'open' | 'past'>('open')
  const [adding, setAdding] = useState(false)
  const events = useApi(api.events, { query: { which }, live: ['segments'] })
  return (
    <>
      <PageHeader
        title={t(atVenue ? 'private.title' : 'catering.title')}
        intro={t(atVenue ? 'private.intro' : 'catering.intro')}
        actions={<Button onClick={() => setAdding(true)}>{t('catering.new')}</Button>}
      />
      {atVenue && <PrivatePageSwitch />}
      <div className="mb-4 flex gap-2">
        {(['open', 'past'] as const).map((w) => (
          <Button
            key={w}
            variant={which === w ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={which === w}
            onClick={() => setWhich(w)}
          >
            {t(`catering.which.${w}`)}
          </Button>
        ))}
      </div>
      <QueryView query={events}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title={t('catering.none')}
              body={t('catering.none_body')}
              action={<Button onClick={() => setAdding(true)}>{t('catering.new')}</Button>}
            />
          ) : (
            <List rows={rows} onOpen={(e) => navigate(`${path}/${e.id}`)} />
          )
        }
      </QueryView>
      {adding && (
        <EventForm
          start={null}
          onClose={() => setAdding(false)}
          onSaved={(id) => navigate(`${path}/${id}`)}
        />
      )}
    </>
  )
}

function List({ rows, onOpen }: { rows: CateringEvent[]; onOpen: (e: CateringEvent) => void }) {
  const t = useT('segments')
  const format = useFormat()
  const due = (e: CateringEvent) =>
    e.totalFils === null || e.status === 'cancelled' ? null : e.totalFils - e.paidFils - e.writtenOffFils
  return (
    <div className="grid gap-3">
      <Table
        caption={t('catering.title')}
        rows={rows}
        rowKey={(e) => e.id}
        onOpen={onOpen}
        columns={[
          { key: 'title', header: t('catering.what'), cell: (e) => e.title },
          { key: 'day', header: t('day'), cell: (e) => format.date(e.day) },
          { key: 'guests', header: t('how_many'), cell: (e) => format.number(e.guests), optional: true },
          {
            key: 'total',
            header: t('catering.total'),
            align: 'end',
            cell: (e) => (e.totalFils === null ? '' : format.money(e.totalFils)),
            optional: true,
          },
          {
            key: 'due',
            header: t('catering.due'),
            align: 'end',
            cell: (e) => (due(e) === null ? '' : format.money(due(e) as number)),
            optional: true,
          },
          {
            key: 'status',
            header: t('state'),
            cell: (e) => <Badge tone={STATUS_TONES[e.status]}>{t(`catering.status.${e.status}`)}</Badge>,
          },
        ]}
      />
      <div>
        <ExportButton
          fileName="catering"
          rows={rows}
          columns={[
            { header: t('catering.what'), value: (e) => e.title },
            { header: t('catering.client'), value: (e) => e.clientName },
            { header: t('day'), value: (e) => e.day },
            { header: t('how_many'), value: (e) => e.guests },
            { header: t('catering.total'), value: (e) => e.totalFils, kind: 'money' },
            { header: t('catering.due'), value: due, kind: 'money' },
          ]}
        />
      </div>
    </div>
  )
}
