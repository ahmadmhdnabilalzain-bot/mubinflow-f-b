import { type IftarSettings, type IftarSetup, iftarApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, QueryView, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'

/** Iftar at Maghrib: the switch, how long carrying takes, and the official times typed over the worked-out ones. */
export function IftarCard() {
  const setup = useApi(iftarApi.iftarSetup)
  return (
    <QueryView query={setup}>{(data) => <Form key={data.settings.enabled ? 1 : 0} setup={data} />}</QueryView>
  )
}

function Form({ setup }: { setup: IftarSetup }) {
  const t = useT('ordering')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const { settings } = setup
  const [enabled, setEnabled] = useState(settings.enabled)
  const [run, setRun] = useState(String(settings.runMinutes))
  const [lat, setLat] = useState(settings.place ? String(settings.place.lat) : '')
  const [lng, setLng] = useState(settings.place ? String(settings.place.lng) : '')
  const [official, setOfficial] = useState(settings.official)
  const [typing, setTyping] = useState(false)
  const save = useAction(iftarApi.saveIftar, {
    refreshes: [iftarApi.iftarSetup],
    onDone: () => toast('done', t('common:saved')),
  })
  const place: IftarSettings['place'] =
    lat.trim() && lng.trim() ? { lat: Number(lat), lng: Number(lng) } : null
  const submit = () =>
    save.mutate(
      {
        body: {
          enabled,
          runMinutes: Number(run) || 0,
          place,
          official: Object.fromEntries(Object.entries(official).filter(([, time]) => time)),
        },
      },
      { onError: (error) => toast('error', errorText(error)) },
    )
  const here = () =>
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude.toFixed(4))
        setLng(coords.longitude.toFixed(4))
      },
      () => toast('error', t('iftar.no_position')),
    )
  const typed = Object.values(official).filter(Boolean).length
  return (
    <Card title={t('iftar.settings_title')}>
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('iftar.intro')}</p>
        <Toggle label={t('iftar.enabled')} checked={enabled} onChange={setEnabled} />
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField
            label={t('iftar.run')}
            type="number"
            min={0}
            max={30}
            value={run}
            onChange={(e) => setRun(e.target.value)}
          />
          <TextField
            label={t('iftar.lat')}
            inputMode="decimal"
            dir="ltr"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
          <TextField
            label={t('iftar.lng')}
            inputMode="decimal"
            dir="ltr"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={here}>
            {t('iftar.use_here')}
          </Button>
          <p className="text-sm text-ink-soft">{t(`iftar.place_${setup.placeFrom}`)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" aria-expanded={typing} onClick={() => setTyping(!typing)}>
            {t('iftar.times')}
          </Button>
          <p className="text-sm text-ink-soft">{t('iftar.typed_count', { count: typed })}</p>
        </div>
        {typing && (
          <ul className="max-h-96 divide-y divide-line overflow-y-auto">
            {setup.days.map((day) => (
              <li key={day.date} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium">{format.date(`${day.date}T12:00:00+04:00`)}</span>
                <span className="text-sm text-ink-soft">{t('iftar.worked', { time: day.calculated })}</span>
                <TextField
                  hideLabel
                  label={t('iftar.official_on', { date: day.date })}
                  type="time"
                  value={official[day.date] ?? ''}
                  onChange={(e) => setOfficial({ ...official, [day.date]: e.target.value })}
                />
              </li>
            ))}
          </ul>
        )}
        <div>
          <Button busy={save.isPending} onClick={submit}>
            {t('iftar.save')}
          </Button>
        </div>
      </div>
    </Card>
  )
}
