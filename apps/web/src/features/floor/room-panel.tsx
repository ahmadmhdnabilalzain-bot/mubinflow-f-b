import { type Room, type RoomElement, RoomElementKind, type VenueType } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Copy, ImageUp, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { fileUrl, uploadFile } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, ConfirmDialog, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'
import { ELEMENT_LOOK } from '@/widgets/floor-plan/element-shape'
import { firstShape, NEW_SIZE, SHAPES, type Shape, shapeRoom } from './templates.ts'

/** The room of an area: its size, what can be put into it, the starting shapes and the drawing to trace. */
export function RoomPanel({
  room,
  venues,
  outdoor,
  onChange,
  onSelect,
}: {
  room: Room
  venues: readonly VenueType[]
  outdoor: boolean
  onChange: (room: Room) => void
  onSelect: (id: string) => void
}) {
  const t = useT('floor')
  const toast = useToast()
  const errorText = useErrorText('floor')
  const fileId = useId()
  const [shape, setShape] = useState<Shape>(() => firstShape(venues, outdoor))
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  const add = (kind: RoomElementKind) => {
    // In view near the top corner, each a little further than the one before.
    const step = (room.elements.length % 8) * 40
    const element: RoomElement = {
      id: newId(),
      kind,
      x: 100 + step,
      y: 100 + step,
      rotation: 0,
      ...NEW_SIZE[kind],
    }
    onChange({ ...room, elements: [...room.elements, element] })
    onSelect(element.id)
  }
  const draw = () => {
    setAsking(false)
    onChange(shapeRoom(shape, room.backdrop))
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      // Private: a drawing of the building is for the people who run it.
      const { id } = await uploadFile(file, { origin: 'document' })
      const size = await imageSize(id)
      const width = room.width ?? 1200
      onChange({
        ...room,
        backdrop: {
          fileId: id,
          x: 0,
          y: 0,
          width,
          height: Math.min(5000, Math.max(100, Math.round((width * size.height) / size.width))),
          opacity: 50,
        },
      })
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title={t('room.title')}>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Metres
            label={t('room.width')}
            value={room.width}
            onChange={(width) => onChange({ ...room, width })}
          />
          <Metres
            label={t('room.depth')}
            value={room.height}
            onChange={(height) => onChange({ ...room, height })}
          />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('room.add')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {RoomElementKind.options.map((kind) => {
              const Icon = ELEMENT_LOOK[kind].icon
              return (
                <Button
                  key={kind}
                  variant="secondary"
                  size="sm"
                  icon={Icon ? <Icon className="size-4" aria-hidden /> : undefined}
                  onClick={() => add(kind)}
                >
                  {t(`element.${kind}`)}
                </Button>
              )
            })}
          </div>
        </fieldset>
        <div className="grid gap-2">
          <SelectField
            label={t('room.shape')}
            value={shape}
            onChange={(e) => setShape(e.target.value as Shape)}
            options={SHAPES.map((s) => ({ value: s, label: t(`room.shape.${s}`) }))}
          />
          <Button variant="secondary" onClick={() => (room.elements.length > 0 ? setAsking(true) : draw())}>
            {t('room.draw_shape')}
          </Button>
        </div>
        <div className="grid gap-2">
          <span className="text-sm font-medium">{t('room.trace')}</span>
          <label
            htmlFor={fileId}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-line font-medium focus-within:outline-3 focus-within:outline-brand hover:bg-sunken"
          >
            <ImageUp className="size-4" aria-hidden />
            {busy ? t('common:loading') : t('room.upload')}
            <input
              id={fileId}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                void upload(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <p className="text-sm text-ink-soft">{t('room.trace_hint')}</p>
          {room.backdrop && (
            <>
              <label className="grid gap-1 text-sm font-medium">
                {t('room.opacity')}
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={10}
                  value={room.backdrop.opacity}
                  onChange={(e) =>
                    room.backdrop &&
                    onChange({ ...room, backdrop: { ...room.backdrop, opacity: Number(e.target.value) } })
                  }
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" onClick={() => onSelect('backdrop')}>
                  {t('room.move_drawing')}
                </Button>
                <Button variant="quiet" size="sm" onClick={() => onChange({ ...room, backdrop: null })}>
                  {t('room.remove_drawing')}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={draw}
        title={t('room.replace_title')}
        body={t('room.replace_body')}
        action={t('room.draw_shape')}
      />
    </Card>
  )
}

const imageSize = (id: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error('The picture could not be read'))
    image.src = fileUrl(id)
  })

/** A size typed in metres, kept in centimetres. Saved when the field is left. */
function Metres({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | null
  onChange: (cm: number | null) => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const saved = value === null ? '' : String(value / 100)
  const commit = () => {
    if (typed === null) return
    const metres = Number(typed.replace(',', '.'))
    setTyped(null)
    if (typed.trim() === '') onChange(null)
    else if (metres >= 2 && metres <= 50) onChange(Math.round(metres * 10) * 10)
  }
  return (
    <TextField
      label={label}
      inputMode="decimal"
      dir="ltr"
      value={typed ?? saved}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

/** The chosen thing of the room: turn it, copy it or take it away. */
export function ElementPanel({
  element,
  onTurn,
  onCopy,
  onRemove,
}: {
  element: RoomElement
  onTurn: (degrees: number) => void
  onCopy: () => void
  onRemove: () => void
}) {
  const t = useT('floor')
  return (
    <Card title={t(`element.${element.kind}`)}>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onTurn(-15)}>
          {t('table.turn_left')}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onTurn(15)}>
          {t('table.turn_right')}
        </Button>
        <Button variant="secondary" size="sm" icon={<Copy className="size-4" aria-hidden />} onClick={onCopy}>
          {t('room.copy')}
        </Button>
        <Button variant="quiet" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={onRemove}>
          {t('room.remove')}
        </Button>
      </div>
    </Card>
  )
}
