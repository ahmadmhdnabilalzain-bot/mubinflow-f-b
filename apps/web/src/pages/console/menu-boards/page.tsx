import { devicesApi, type MenuBoard, type MenuBoardInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  CheckboxField,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const empty: MenuBoardInput = {
  name: '',
  channel: 'waiter',
  sectionIds: [],
  orientation: 'landscape',
  language: 'side',
  pageSeconds: 15,
  pictures: true,
  screens: [],
}

/** What the screens in the venue show of the menu. */
export default function MenuBoardsPage() {
  const t = useT('devices')
  const data = useApi(devicesApi.menuBoards, { live: ['catalog'] })
  const [open, setOpen] = useState<MenuBoard | null>(null)
  return (
    <>
      <PageHeader title={t('board.title')} intro={t('board.intro')} />
      <QueryView query={data}>
        {({ boards, screens, sections }) => (
          <div className="grid max-w-2xl gap-5">
            {screens.length === 0 && (
              <EmptyState
                title={t('board.no_screens')}
                body={t('board.no_screens_body')}
                action={<LinkButton to="/settings/devices">{t('board.pair_screen')}</LinkButton>}
              />
            )}
            {boards.map((board) => (
              <Card key={board.id} title={board.name}>
                <p className="mb-3 text-ink-soft">
                  {board.screens
                    .map((id) => screens.find((s) => s.id === id)?.name)
                    .filter(Boolean)
                    .join(' · ') || t('board.on_no_screen')}
                </p>
                <Button variant="secondary" onClick={() => setOpen(board)}>
                  {t('board.change', { name: board.name })}
                </Button>
              </Card>
            ))}
            <Form
              key={open?.id ?? 'new'}
              board={open}
              screens={screens}
              sections={sections}
              done={() => setOpen(null)}
            />
          </div>
        )}
      </QueryView>
    </>
  )
}

function Form({
  board,
  screens,
  sections,
  done,
}: {
  board: MenuBoard | null
  screens: { id: string; name: string; paired: boolean }[]
  sections: { id: string; name: string; nameAr: string | null }[]
  done: () => void
}) {
  const t = useT('devices')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('devices')
  const [id] = useState(() => board?.id ?? newId())
  const [form, setForm] = useState<MenuBoardInput>(board ?? empty)
  const [fresh, setFresh] = useState(0)
  const refreshes = [devicesApi.menuBoards]
  const save = useAction(devicesApi.saveMenuBoard, {
    refreshes,
    onDone: () => {
      toast('done', t('board.saved'))
      if (!board) {
        setForm(empty)
        setFresh(fresh + 1)
      }
      done()
    },
  })
  const remove = useAction(devicesApi.removeMenuBoard, { refreshes, onDone: done })
  const onError = (error: unknown) => toast('error', errorText(error))
  const toggle = (list: string[], value: string, on: boolean) =>
    on ? [...list, value] : list.filter((entry) => entry !== value)
  return (
    <Card title={board ? t('board.change', { name: board.name }) : t('board.new')}>
      <form
        aria-label={board ? board.name : t('board.new')}
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate({ params: { id: board ? id : newId() }, body: form }, { onError })
        }}
      >
        <TextField
          label={t('board.name')}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <SelectField
          label={t('board.prices')}
          value={form.channel}
          onChange={(e) => setForm({ ...form, channel: e.target.value as MenuBoardInput['channel'] })}
          options={(['waiter', 'takeaway'] as const).map((value) => ({ value, label: t(`board.${value}`) }))}
        />
        <SelectField
          label={t('board.orientation')}
          value={form.orientation}
          onChange={(e) => setForm({ ...form, orientation: e.target.value as MenuBoardInput['orientation'] })}
          options={(['landscape', 'portrait'] as const).map((value) => ({
            value,
            label: t(`board.${value}`),
          }))}
        />
        <SelectField
          label={t('board.language')}
          value={form.language}
          onChange={(e) => setForm({ ...form, language: e.target.value as MenuBoardInput['language'] })}
          options={(['side', 'turns', 'en', 'ar'] as const).map((value) => ({
            value,
            label: t(`board.lang_${value}`),
          }))}
        />
        <TextField
          label={t('board.seconds')}
          type="number"
          min={5}
          max={120}
          value={String(form.pageSeconds)}
          onChange={(e) => setForm({ ...form, pageSeconds: Number(e.target.value) })}
        />
        <CheckboxField
          label={t('board.pictures')}
          checked={form.pictures}
          onChange={(pictures) => setForm({ ...form, pictures })}
        />
        <fieldset className="grid gap-1" key={`sections${fresh}`}>
          <legend className="mb-1 text-sm font-medium">{t('board.sections')}</legend>
          <p className="text-sm text-ink-soft">{t('board.sections_hint')}</p>
          {sections.map((section) => (
            <CheckboxField
              key={section.id}
              label={localName(section)}
              checked={form.sectionIds.includes(section.id)}
              onChange={(on) => setForm({ ...form, sectionIds: toggle(form.sectionIds, section.id, on) })}
            />
          ))}
        </fieldset>
        {screens.length > 0 && (
          <fieldset className="grid gap-1">
            <legend className="mb-1 text-sm font-medium">{t('board.screens')}</legend>
            <p className="text-sm text-ink-soft">{t('board.screens_hint')}</p>
            {screens.map((screen) => {
              const at = form.screens.indexOf(screen.id)
              return (
                <CheckboxField
                  key={screen.id}
                  label={at < 0 ? screen.name : t('board.screen_at', { name: screen.name, place: at + 1 })}
                  checked={at >= 0}
                  onChange={(on) => setForm({ ...form, screens: toggle(form.screens, screen.id, on) })}
                />
              )
            })}
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" busy={save.isPending}>
            {t('board.save')}
          </Button>
          {board && (
            <Button variant="quiet" onClick={() => remove.mutate({ params: { id: board.id } }, { onError })}>
              {t('board.remove')}
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}
