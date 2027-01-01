import { FloorShift, floorApi, type Sections } from '@mubinflow/contracts'
import { businessDay, newId } from '@mubinflow/core'
import { Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  ChipGroup,
  Dialog,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { FloorPlan } from '@/widgets/floor-plan'

type Section = Sections['sections'][number]

/** The shift running now by the UAE clock. The small hours still belong to the evening. */
function shiftNow(): FloorShift {
  const hour = (new Date().getUTCHours() + 4) % 24
  if (hour >= 5 && hour < 12) return 'morning'
  return hour >= 12 && hour < 17 ? 'afternoon' : 'evening'
}

export default function SectionsPage() {
  const t = useT('floor')
  const { branch } = useSession()
  const [day, setDay] = useState(() => businessDay(new Date(), branch.closingHour))
  const [shift, setShift] = useState<FloorShift>(shiftNow)
  const [editing, setEditing] = useState<Section | 'new' | null>(null)
  const toast = useToast()
  const sections = useApi(floorApi.getSections, {
    query: { day, shift },
    live: ['floor'],
    keepPrevious: true,
  })
  const repeat = useAction(floorApi.repeatSections, {
    refreshes: [floorApi.getSections],
    onDone: ({ filled }) => toast('done', t('sections.repeated', { count: filled })),
  })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('sections.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('sections.title')} intro={t('sections.intro')} actions={add} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField
          label={t('sections.day')}
          type="date"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
        <SelectField
          label={t('sections.shift')}
          value={shift}
          onChange={(e) => setShift(FloorShift.parse(e.target.value))}
          options={FloorShift.options.map((s) => ({ value: s, label: t(`shift.${s}`) }))}
        />
        <Button
          variant="secondary"
          busy={repeat.isPending}
          icon={<RotateCcw className="size-4" aria-hidden />}
          onClick={() => repeat.mutate({ body: { day, shift } })}
        >
          {t('sections.repeat')}
        </Button>
      </div>
      <QueryView query={sections}>
        {(data) =>
          data.sections.length === 0 ? (
            <EmptyState title={t('sections.empty')} body={t('sections.empty_body')} action={add} />
          ) : (
            <Assignments data={data} day={day} shift={shift} onEdit={setEditing} />
          )
        }
      </QueryView>
      {editing && (
        <SectionDialog section={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function Assignments({
  data,
  day,
  shift,
  onEdit,
}: {
  data: Sections
  day: string
  shift: FloorShift
  onEdit: (section: Section) => void
}) {
  const t = useT('floor')
  const localName = useLocalName()
  const { lang } = useI18n()
  const errorText = useErrorText('floor')
  const toast = useToast()
  const plan = useApi(floorApi.getPlan, { live: ['floor'] })
  const assign = useAction(floorApi.assignSection, { refreshes: [floorApi.getSections] })
  const nameOf = (userId: string | null) => {
    const person = data.staff.find((p) => p.id === userId)
    return person ? localName(person) : undefined
  }
  const tableName = (id: string) => plan.data?.tables.find((x) => x.id === id)?.name ?? ''
  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.sections.map((section) => (
          <Card
            key={section.id}
            title={section.name}
            actions={
              <Button variant="quiet" size="sm" onClick={() => onEdit(section)}>
                {t('common:edit')}
              </Button>
            }
          >
            <p className="mb-3 text-ink-soft">
              {section.tableIds.length
                ? t('sections.tables', {
                    names: section.tableIds.map(tableName).join(lang === 'ar' ? '، ' : ', '),
                  })
                : t('sections.no_tables')}
            </p>
            <SelectField
              label={t('sections.waiter')}
              aria-label={`${section.name}: ${t('sections.waiter')}`}
              value={section.userId ?? ''}
              placeholder={t('sections.nobody')}
              onChange={(e) =>
                assign.mutate(
                  { params: { id: section.id }, body: { day, shift, userId: e.target.value || null } },
                  { onError: (error) => toast('error', errorText(error)) },
                )
              }
              options={data.staff.map((p) => ({ value: p.id, label: localName(p) }))}
            />
          </Card>
        ))}
      </div>
      {plan.data?.areas.map((area) => (
        <section key={area.id} className="grid gap-2">
          <h2 className="font-semibold">{localName(area)}</h2>
          <FloorPlan
            label={t('plan_of', { name: localName(area) })}
            tables={plan.data.tables.filter((x) => x.areaId === area.id)}
            decorate={(table) => {
              const section = data.sections.find((s) => s.tableIds.includes(table.id))
              if (!section) return { tone: 'neutral' }
              return {
                tone: section.userId ? 'info' : 'warn',
                badge: nameOf(section.userId) ?? section.name,
                description: `${section.name}, ${nameOf(section.userId) ?? t('sections.nobody')}`,
              }
            }}
          />
        </section>
      ))}
    </div>
  )
}

function SectionDialog({ section, onClose }: { section: Section | null; onClose: () => void }) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const [id] = useState(() => section?.id ?? newId())
  const [name, setName] = useState(section?.name ?? '')
  const [tableIds, setTableIds] = useState(section?.tableIds ?? [])
  const tables = useApi(floorApi.listTables)
  const refreshes = [floorApi.getSections]
  const save = useAction(floorApi.saveSection, { refreshes, onDone: onClose })
  const remove = useAction(floorApi.removeSection, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={section ? t('sections.edit') : t('sections.add')}
      footer={
        <>
          {section && (
            <Button
              variant="quiet"
              className="me-auto"
              busy={remove.isPending}
              onClick={() => remove.mutate({ params: { id } })}
            >
              {t('sections.remove')}
            </Button>
          )}
          <Button
            busy={save.isPending}
            disabled={!name.trim()}
            onClick={() => save.mutate({ params: { id }, body: { name, tableIds } })}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('sections.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={save.error ? errorText(save.error) : undefined}
        />
        <ChipGroup
          label={t('sections.its_tables')}
          value={tableIds}
          onChange={setTableIds}
          options={(tables.data ?? []).map((x) => ({ value: x.id, label: x.name }))}
        />
      </div>
    </Dialog>
  )
}
