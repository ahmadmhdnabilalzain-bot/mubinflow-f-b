import { type StepKey, setupApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useSession } from '@/entities/session'
import { AlcoholLicence } from '@/features/compliance/alcohol-licence.tsx'
import { BusinessStep } from '@/features/setup/business-step.tsx'
import { ChargesStep } from '@/features/setup/charges-step.tsx'
import { FollowStockOffer } from '@/features/setup/follow-stock.tsx'
import { HoursStep } from '@/features/setup/hours-step.tsx'
import { MenuStep } from '@/features/setup/menu-step.tsx'
import { StepCard } from '@/features/setup/step-card.tsx'
import { KitchenStep, TablesStep } from '@/features/setup/tables-step.tsx'
import { TeamStep } from '@/features/setup/team-step.tsx'
import { ExtrasStep, NightStep, TillsStep } from '@/features/setup/venue-steps.tsx'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  LinkButton,
  PageHeader,
  QueryView,
  useErrorText,
  useToast,
} from '@/shared/ui'

const LINKS: Partial<Record<StepKey, { to: string; label: string }[]>> = {
  licences: [{ to: '/compliance/licences', label: 'licences.open' }],
  stock: [
    { to: '/setup/imports', label: 'stock.import' },
    { to: '/purchasing/suppliers', label: 'stock.suppliers' },
  ],
  tables: [{ to: '/settings/guest-ordering', label: 'codes.settings' }],
  connections: [{ to: '/settings/connections', label: 'connections.open' }],
  practice: [
    { to: '/pos/practice', label: 'practice.open' },
    { to: '/pos/counter', label: 'practice.counter' },
  ],
}

/** Shows the tick at once and takes it back if it could not be saved. */
function GoLiveCheck({
  label,
  done,
  onChange,
  onError,
}: {
  label: string
  done: boolean
  onChange: (done: boolean) => Promise<unknown>
  onError: (error: unknown) => void
}) {
  const [checked, setChecked] = useState(done)
  useEffect(() => setChecked(done), [done])
  return (
    <CheckboxField
      label={label}
      checked={checked}
      onChange={(next) => {
        setChecked(next)
        onChange(next).catch((error: unknown) => {
          setChecked(done)
          onError(error)
        })
      }}
    />
  )
}

/** The guide for a new venue. Every step can be left and taken up again: nothing is kept only on this screen. */
export default function SetupPage() {
  const t = useT('setup')
  const localName = useLocalName()
  const { branch } = useSession()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const format = useFormat()
  const { lang } = useI18n()
  const status = useApi(setupApi.status, { live: ['setup', 'identity', 'floor', 'ordering', 'catalog'] })
  const refresh = () => void status.refetch()
  const markStep = useAction(setupApi.markStep, { refreshes: [setupApi.status] })
  const markCheck = useAction(setupApi.markCheck, { refreshes: [setupApi.status] })
  const goLive = useAction(setupApi.goLive, { refreshes: [setupApi.status] })
  /** null: the first thing still to do. */
  const [chosen, setChosen] = useState<StepKey | 'none' | null>(null)
  const onError = (e: unknown) => toast('error', errorText(e))

  return (
    <>
      <PageHeader title={t('title')} intro={t('intro', { branch: localName(branch) })} />
      <QueryView query={status}>
        {(data) => {
          const steps = data.steps.filter((s) => s.state !== 'not_needed')
          // A venue that is open already only looks something up: nothing is unfolded for it.
          const first = data.liveAt ? undefined : steps.find((s) => s.state === 'todo')?.key
          const open = chosen ?? first ?? 'none'
          const mark = (key: StepKey, value: 'skipped' | 'done' | 'none') =>
            markStep.mutate(
              { params: { key }, body: { mark: value } },
              {
                onError,
                // Move on from this step, unless another was opened while it was saving. After one that a sale
                // needs, the next such step comes up.
                onSuccess: (after) => {
                  // Somebody who jumped past other steps to get ready to sell is taken on the same way.
                  const jumped = data.missing.includes(key) && first !== key
                  setChosen((now) =>
                    now !== null && now !== key ? now : jumped ? (after.missing[0] ?? null) : null,
                  )
                },
              },
            )
          return (
            <div className="grid max-w-3xl gap-5">
              <p className="text-lg font-semibold" role="status">
                {data.liveAt
                  ? t('live_since', { date: format.date(data.liveAt) })
                  : data.missing.length > 0
                    ? t('missing', {
                        what: data.missing.map((k) => t(`step.${k}`)).join(lang === 'ar' ? '، ' : ', '),
                      })
                    : t('ready')}
              </p>
              <AlcoholLicence />
              {/* The short way to the first bill: only what stands between the venue and a sale. */}
              {!data.liveAt && (
                <div className="flex flex-wrap gap-2">
                  {data.missing.length > 0 ? (
                    data.missing.map((key) => (
                      <Button key={key} onClick={() => setChosen(key)}>
                        {t(`do.${key}`)}
                      </Button>
                    ))
                  ) : (
                    <LinkButton to="/pos/counter">{t('sell_first')}</LinkButton>
                  )}
                </div>
              )}
              <ol className="grid gap-2">
                {steps.map((step, index) => (
                  <StepCard
                    key={step.key}
                    step={step}
                    number={index + 1}
                    open={open === step.key}
                    onToggle={() => setChosen(open === step.key ? 'none' : step.key)}
                    onMark={(value) => mark(step.key, value)}
                  >
                    {step.key === 'business' && <BusinessStep />}
                    {step.key === 'hours' && <HoursStep onSaved={() => mark('hours', 'done')} />}
                    {step.key === 'extras' && (
                      <ExtrasStep done={step.state === 'done'} onDone={() => mark('extras', 'done')} />
                    )}
                    {step.key === 'night' && <NightStep done={step.state === 'done'} refresh={refresh} />}
                    {step.key === 'tills' && <TillsStep />}
                    {step.key === 'charges' && (
                      <ChargesStep done={step.state === 'done'} onConfirm={() => mark('charges', 'done')} />
                    )}
                    {step.key === 'tables' && <TablesStep count={step.count ?? 0} refresh={refresh} />}
                    {step.key === 'kitchen' && (
                      <KitchenStep
                        count={step.count ?? 0}
                        refresh={refresh}
                        onOneScreen={() => mark('kitchen', 'done')}
                      />
                    )}
                    {step.key === 'menu' && <MenuStep sample={data.sample} refresh={refresh} />}
                    {step.key === 'team' && <TeamStep refresh={refresh} />}
                    {step.key === 'stock' && <FollowStockOffer />}
                    {LINKS[step.key] && (
                      <div className="flex flex-wrap gap-2">
                        {LINKS[step.key]?.map((link) => (
                          <LinkButton key={link.to} to={link.to} variant="secondary">
                            {t(link.label)}
                          </LinkButton>
                        ))}
                      </div>
                    )}
                  </StepCard>
                ))}
              </ol>

              <Card title={t('golive.title')}>
                <div className="grid gap-3">
                  <p className="text-ink-soft">{t('golive.intro')}</p>
                  <ul className="grid gap-1">
                    {data.checks.map((check) => (
                      <li key={check.key}>
                        <GoLiveCheck
                          label={t(`check.${check.key}`)}
                          done={check.done}
                          onChange={(done) =>
                            markCheck.mutateAsync({ params: { key: check.key }, body: { done } })
                          }
                          onError={onError}
                        />
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    {!data.liveAt && (
                      <Button
                        busy={goLive.isPending}
                        disabled={data.missing.length > 0}
                        onClick={() => goLive.mutate({}, { onError })}
                      >
                        {t('golive.button')}
                      </Button>
                    )}
                    <LinkButton to="/setup/old-till" variant="secondary">
                      {t('golive.old_till')}
                    </LinkButton>
                  </div>
                </div>
              </Card>
            </div>
          )
        }}
      </QueryView>
    </>
  )
}
