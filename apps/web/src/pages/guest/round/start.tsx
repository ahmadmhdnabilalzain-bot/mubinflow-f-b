import { type RoundPays, roundApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import { BrandArea, Button, EmptyState, Loading, SelectField, TextField, useErrorText } from '@/shared/ui'

/** A quarter of an hour of the Emirates clock, `minutes` from now, as the field writes it. */
const inDubai = (minutes: number) => {
  const quarter = 15 * 60_000
  const at = Math.ceil((Date.now() + minutes * 60_000) / quarter) * quarter
  return new Date(at + 4 * 3_600_000).toISOString().slice(0, 16)
}
const moment = (typed: string) => new Date(`${typed}:00+04:00`).toISOString()

export function Start({ branchId }: { branchId: string }) {
  const t = useT('ordering')
  const { lang } = useI18n()
  const offer = useApi(roundApi.offer, { params: { branchId } })
  if (offer.error) {
    return (
      <>
        <h1 className="sr-only">{t('round.title')}</h1>
        <EmptyState title={t('round.closed_page')} />
      </>
    )
  }
  if (!offer.data) return <Loading />
  const v = offer.data
  const pick = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <BrandArea brand={v.brand}>
      <h1 className="text-2xl font-semibold">{t('round.title')}</h1>
      <p className="text-ink-soft">
        <bdi>{pick(v.venueName, v.venueNameAr)}</bdi> · <bdi>{pick(v.branchName, v.branchNameAr)}</bdi>
      </p>
      <p className="mb-5">{t('round.intro')}</p>
      <Form branchId={branchId} leadMinutes={v.leadMinutes} />
    </BrandArea>
  )
}

function Form({ branchId, leadMinutes }: { branchId: string; leadMinutes: number }) {
  const t = useT('ordering')
  const errorText = useErrorText('ordering')
  const { lang } = useI18n()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [pickup, setPickup] = useState(() => inDubai(leadMinutes + 60))
  const [closes, setCloses] = useState(() => inDubai(45))
  const [pays, setPays] = useState<RoundPays>('each')
  const [problem, setProblem] = useState('')
  const start = useAction(roundApi.start)
  const ready = name.trim().length > 1 && phone.trim().length > 5 && pickup && closes
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setProblem('')
    const round = { name, phone, pickupAt: moment(pickup), closesAt: moment(closes), pays, language: lang }
    const sending = `round:${branchId}`
    start.mutate(
      { params: { branchId }, body: { requestId: sendingKey(sending, round), ...round } },
      {
        onSuccess: (r) => {
          sendingDone(sending)
          navigate(`?host=${r.hostToken}`)
        },
        onError: (err) => setProblem(errorText(err)),
      },
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <TextField
        label={t('round.your_name')}
        required
        maxLength={30}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t('round.phone')}
        required
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      <TextField
        label={t('round.pickup')}
        required
        type="datetime-local"
        value={pickup}
        onChange={(e) => setPickup(e.target.value)}
      />
      <TextField
        label={t('round.closes')}
        required
        type="datetime-local"
        value={closes}
        onChange={(e) => setCloses(e.target.value)}
      />
      <SelectField
        label={t('round.pays')}
        value={pays}
        onChange={(e) => setPays(e.target.value as RoundPays)}
        options={(['each', 'host'] as const).map((value) => ({ value, label: t(`round.pays_${value}`) }))}
      />
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <Button type="submit" size="lg" busy={start.isPending} disabled={!ready}>
        {t('round.start')}
      </Button>
    </form>
  )
}
