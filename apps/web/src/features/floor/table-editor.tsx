import {
  floorApi,
  type Placement,
  type PlanTable,
  TableFeature,
  TableInput,
  TableKind,
  TableShape,
} from '@mubinflow/contracts'
import { Copy, Printer, QrCode, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useSending } from '@/shared/lib/sending-key.ts'
import {
  Button,
  Card,
  ChipGroup,
  ConfirmDialog,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Everything about one chosen table, beside the plan. Give it a key of the table id. */
export function TableEditor({
  table,
  tables,
  areas,
  onPlace,
  onCopy,
  onRemoved,
}: {
  table: PlanTable
  tables: PlanTable[]
  areas: { id: string; name: string; nameAr: string | null }[]
  onPlace: (id: string, placement: Placement) => void
  onCopy: () => void
  onRemoved: () => void
}) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const localName = useLocalName()
  const toast = useToast()
  const [form, setForm] = useState({
    name: table.name,
    seats: String(table.seats),
    minSeats: String(table.minSeats),
    kind: table.kind,
    areaId: table.areaId,
    combinesWith: table.combinesWith,
    features: table.features,
  })
  const [problem, setProblem] = useState<string>()
  const [ask, setAsk] = useState<'remove' | 'code' | null>(null)
  const [endVisits, setEndVisits] = useState(true)
  const refreshes = [floorApi.getPlan, floorApi.listTables]
  const save = useAction(floorApi.saveTable, { refreshes, onDone: () => toast('done', t('common:saved')) })
  const remove = useAction(floorApi.removeTable, { refreshes, onDone: onRemoved })
  // Asked again after no answer came, it is the same request: one new code and not a second.
  const sending = useSending()
  const replace = useAction(floorApi.replaceCode, {
    refreshes: [floorApi.qrCards],
    onDone: () => {
      sending.done()
      setAsk(null)
      toast('done', t('code.replaced'))
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = TableInput.safeParse({ ...form, seats: Number(form.seats), minSeats: Number(form.minSeats) })
    setProblem(body.success ? undefined : t('table.check'))
    if (body.success) save.mutate({ params: { id: table.id }, body: body.data })
  }
  const digits = (value: string) => value.replace(/\D/g, '')
  const joinable = tables.filter((o) => o.id !== table.id && o.areaId === table.areaId)
  const turn = (by: number) => onPlace(table.id, { ...table, rotation: (table.rotation + by + 360) % 360 })

  return (
    <Card title={t('table.title', { name: table.name })}>
      <form onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('table.name')}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t('seats')}
            inputMode="numeric"
            dir="ltr"
            value={form.seats}
            onChange={(e) => setForm({ ...form, seats: digits(e.target.value) })}
          />
          <TextField
            label={t('table.min_seats')}
            inputMode="numeric"
            dir="ltr"
            value={form.minSeats}
            onChange={(e) => setForm({ ...form, minSeats: digits(e.target.value) })}
          />
        </div>
        <SelectField
          label={t('table.kind')}
          value={form.kind}
          onChange={(e) => setForm({ ...form, kind: TableKind.parse(e.target.value) })}
          options={TableKind.options.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
        />
        <SelectField
          label={t('table.area')}
          value={form.areaId}
          onChange={(e) => setForm({ ...form, areaId: e.target.value })}
          options={areas.map((a) => ({ value: a.id, label: localName(a) }))}
        />
        <ChipGroup
          label={t('table.shape')}
          value={[table.shape]}
          onChange={(next) => {
            const shape = TableShape.safeParse(next.at(-1))
            if (shape.success) onPlace(table.id, { ...table, shape: shape.data })
          }}
          options={TableShape.options.map((s) => ({ value: s, label: t(`shape.${s}`) }))}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => turn(-15)}>
            {t('table.turn_left')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => turn(15)}>
            {t('table.turn_right')}
          </Button>
        </div>
        <ChipGroup
          label={t('table.features')}
          value={form.features}
          onChange={(features) => setForm({ ...form, features: TableFeature.array().parse(features) })}
          options={TableFeature.options.map((f) => ({ value: f, label: t(`feature.${f}`) }))}
        />
        {joinable.length > 0 && (
          <ChipGroup
            label={t('table.joins')}
            value={form.combinesWith}
            onChange={(combinesWith) => setForm({ ...form, combinesWith })}
            options={joinable.map((o) => ({ value: o.id, label: o.name }))}
          />
        )}
        {(problem || save.error) && (
          <p role="alert" className="text-sm text-danger">
            {problem ?? errorText(save.error)}
          </p>
        )}
        <Button type="submit" busy={save.isPending}>
          {t('table.save')}
        </Button>
      </form>
      <div className="mt-5 grid gap-2 border-t border-line pt-4">
        <Button variant="secondary" icon={<Copy className="size-4" aria-hidden />} onClick={onCopy}>
          {t('table.copy')}
        </Button>
        <Link
          to={`/print/table-cards?table=${table.id}`}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-line font-medium hover:bg-sunken"
        >
          <Printer className="size-4" aria-hidden />
          {t('code.print_one')}
        </Link>
        <Button
          variant="quiet"
          icon={<QrCode className="size-4" aria-hidden />}
          onClick={() => setAsk('code')}
        >
          {t('code.replace')}
        </Button>
        <Button
          variant="quiet"
          icon={<Trash2 className="size-4" aria-hidden />}
          onClick={() => setAsk('remove')}
        >
          {t('table.remove')}
        </Button>
      </div>
      <ConfirmDialog
        open={ask === 'code'}
        onClose={() => {
          replace.reset()
          sending.done()
          setAsk(null)
        }}
        onConfirm={() =>
          replace.mutate(
            {
              params: { id: table.id },
              body: { endVisits },
              requestKey: sending.key({ id: table.id, endVisits }),
            },
            { onError: (e) => e.status !== 0 && toast('error', errorText(e)) },
          )
        }
        title={t('code.replace_title', { name: table.name })}
        body={t('code.replace_body')}
        action={replace.isError ? t('code.try_again') : t('code.replace')}
        busy={replace.isPending}
      >
        <Toggle label={t('code.end_visits')} checked={endVisits} onChange={setEndVisits} />
        <p className="text-sm text-ink-soft">{t('code.end_visits_hint')}</p>
        {replace.isError && (
          <p role="alert" className="font-semibold text-warn">
            {replace.error.status === 0 ? t('code.no_answer') : errorText(replace.error)}
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === 'remove'}
        onClose={() => setAsk(null)}
        onConfirm={() => remove.mutate({ params: { id: table.id } })}
        title={t('table.remove_title', { name: table.name })}
        body={t('table.remove_body')}
        action={t('table.remove')}
        busy={remove.isPending}
      />
    </Card>
  )
}
