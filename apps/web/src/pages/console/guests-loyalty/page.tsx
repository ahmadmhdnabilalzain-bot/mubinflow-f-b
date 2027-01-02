import { guestsApi, type LoyaltySettings, type Reward, type RewardInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { ItemChoice } from '@/features/guests/item-choice'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  IconButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function LoyaltyPage() {
  const t = useT('guests')
  const format = useFormat()
  const localName = useLocalName()
  const setup = useApi(guestsApi.loyaltySetup, { live: ['guests'] })
  const [reward, setReward] = useState<Reward | 'new' | null>(null)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setReward('new')}>
      {t('loyalty.add_reward')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('loyalty.title')} intro={t('loyalty.intro')} actions={add} />
      <QueryView query={setup}>
        {({ settings, rewards, liability, referrals }) => (
          <div className="grid gap-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t('loyalty.owed')} value={format.money(liability.totalFils)} />
              <Stat
                label={t('loyalty.owed_points')}
                value={format.money(liability.pointsFils)}
                note={t('loyalty.point_count', { count: liability.pointsCount })}
              />
              <Stat label={t('loyalty.owed_stamps')} value={format.money(liability.stampsFils)} />
              <Stat label={t('loyalty.owed_cashback')} value={format.money(liability.cashbackFils)} />
              <Stat
                label={t('loyalty.owed_cards')}
                value={format.money(liability.giftCardFils + liability.storeCreditFils + liability.passFils)}
              />
            </div>
            <Card title={t('loyalty.rewards')}>
              {rewards.length === 0 ? (
                <EmptyState title={t('loyalty.no_rewards')} body={t('loyalty.no_rewards_body')} />
              ) : (
                <Table
                  caption={t('loyalty.rewards')}
                  rows={rewards}
                  rowKey={(r) => r.id}
                  onOpen={setReward}
                  columns={[
                    { key: 'name', header: t('reward.name'), cell: localName },
                    {
                      key: 'cost',
                      header: t('reward.paysWith'),
                      cell: (r) => t(`loyalty.cost_${r.paysWith}`, { cost: r.cost }),
                    },
                    {
                      key: 'status',
                      header: t('reward.active'),
                      cell: (r) => (
                        <Badge tone={r.active ? 'good' : 'neutral'}>
                          {r.active ? t('reward.active') : t('loyalty.off')}
                        </Badge>
                      ),
                    },
                  ]}
                />
              )}
            </Card>
            <Programme current={settings} />
            {referrals.rewarded > 0 && (
              <p className="text-ink-soft" data-testid="referrals">
                {t('loyalty.friends_so_far', {
                  count: referrals.rewarded,
                  amount: format.money(referrals.givenFils),
                })}
              </p>
            )}
          </div>
        )}
      </QueryView>
      {reward && <RewardDialog reward={reward === 'new' ? null : reward} onClose={() => setReward(null)} />}
    </>
  )
}

const digits = (value: string) => value.replace(/[^\d.]/g, '')

function Programme({ current }: { current: LoyaltySettings }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const toast = useToast()
  const [values, setValues] = useState(() => ({
    pointsPerAed: String(current.pointsPerAed),
    pointValueFils: String(current.pointValueFils),
    expiryMonths: String(current.expiryMonths),
    birthdayPoints: String(current.birthdayPoints),
    cashbackPercent: String(current.cashbackBp / 100),
    referralMonthlyMax: String(current.referralMonthlyMax),
  }))
  const [friends, setFriends] = useState(() => ({
    referralReferrerFils: current.referralReferrerFils,
    referralFriendFils: current.referralFriendFils,
    referralMinBillFils: current.referralMinBillFils,
  }))
  const money = (key: keyof typeof friends, label: string) => (
    <MoneyField
      label={label}
      value={friends[key]}
      onChange={(v) => setFriends({ ...friends, [key]: v ?? 0 })}
    />
  )
  const [tiers, setTiers] = useState(() =>
    current.tiers.map((tier) => ({ ...tier, key: newId(), times: String(tier.multiplierBp / 10_000) })),
  )
  const save = useAction(guestsApi.saveLoyaltySettings, {
    refreshes: [guestsApi.loyaltySetup],
    onDone: () => toast('done', t('common:saved')),
  })
  const field = (key: keyof typeof values, label: string) => (
    <TextField
      label={label}
      inputMode="decimal"
      dir="ltr"
      value={values[key]}
      onChange={(e) => setValues({ ...values, [key]: digits(e.target.value) })}
    />
  )
  const change = (key: string, patch: Partial<(typeof tiers)[number]>) =>
    setTiers((all) => all.map((tier) => (tier.key === key ? { ...tier, ...patch } : tier)))
  return (
    <Card title={t('loyalty.points')}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate({
            body: {
              pointsPerAed: Number(values.pointsPerAed),
              pointValueFils: Number(values.pointValueFils),
              expiryMonths: Number(values.expiryMonths),
              birthdayPoints: Number(values.birthdayPoints),
              cashbackBp: Math.round(Number(values.cashbackPercent) * 100),
              ...friends,
              referralMonthlyMax: Number(values.referralMonthlyMax) || 5,
              tiers: tiers.map(({ name, nameAr, minYearFils, times }) => ({
                name,
                nameAr: nameAr || null,
                minYearFils,
                multiplierBp: Math.round(Number(times) * 10_000),
              })),
            },
          })
        }}
      >
        {Number(values.pointsPerAed) === 0 && <p className="text-ink-soft">{t('loyalty.points_off')}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {field('pointsPerAed', t('loyalty.perAed'))}
          {field('pointValueFils', t('loyalty.value'))}
          {field('expiryMonths', t('loyalty.expiry'))}
          {field('birthdayPoints', t('loyalty.birthday'))}
          {field('cashbackPercent', t('loyalty.cashback'))}
        </div>
        <h3 className="font-semibold">{t('loyalty.friends')}</h3>
        <p className="text-ink-soft">{t('loyalty.friends_body')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {money('referralReferrerFils', t('loyalty.friends_member'))}
          {money('referralFriendFils', t('loyalty.friends_friend'))}
          {money('referralMinBillFils', t('loyalty.friends_min'))}
          {field('referralMonthlyMax', t('loyalty.friends_max'))}
        </div>
        <h3 className="font-semibold">{t('loyalty.tiers')}</h3>
        {tiers.map((tier) => (
          <div key={tier.key} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_8rem_auto]">
            <TextField
              label={t('loyalty.tier_name')}
              value={tier.name}
              onChange={(e) => change(tier.key, { name: e.target.value })}
            />
            <TextField
              label={t('loyalty.tier_nameAr')}
              value={tier.nameAr ?? ''}
              onChange={(e) => change(tier.key, { nameAr: e.target.value })}
            />
            <MoneyField
              label={t('loyalty.tier_spend')}
              value={tier.minYearFils}
              onChange={(v) => change(tier.key, { minYearFils: v ?? 0 })}
            />
            <TextField
              label={t('loyalty.tier_multiplier')}
              dir="ltr"
              value={tier.times}
              onChange={(e) => change(tier.key, { times: digits(e.target.value) })}
            />
            <IconButton
              label={t('common:delete')}
              onClick={() => setTiers((all) => all.filter((x) => x !== tier))}
            >
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
        ))}
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {tiers.length < 5 && (
            <Button
              variant="secondary"
              onClick={() =>
                setTiers((all) => [
                  ...all,
                  {
                    key: newId(),
                    name: '',
                    nameAr: '',
                    minYearFils: 100_000,
                    multiplierBp: 15_000,
                    times: '1.5',
                  },
                ])
              }
            >
              {t('loyalty.add_tier')}
            </Button>
          )}
          <Button type="submit" busy={save.isPending}>
            {t('loyalty.save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function RewardDialog({ reward, onClose }: { reward: Reward | null; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [values, setValues] = useState<RewardInput>(
    reward ?? {
      name: '',
      paysWith: 'stamps',
      cost: 9,
      gives: 'item',
      menuItemIds: [],
      valueFils: 0,
      active: true,
    },
  )
  const save = useAction(guestsApi.saveReward, { refreshes: [guestsApi.loyaltySetup], onDone: onClose })
  const set = (patch: Partial<RewardInput>) => setValues((v) => ({ ...v, ...patch }))
  const needsItems = values.paysWith === 'stamps' || values.gives === 'item'
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('reward.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!values.name.trim() || !values.cost}
            onClick={() =>
              save.mutate({
                params: { id: reward?.id ?? newId() },
                body: { ...values, nameAr: values.nameAr || null },
              })
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('reward.name')}
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <TextField
          label={t('reward.nameAr')}
          value={values.nameAr ?? ''}
          onChange={(e) => set({ nameAr: e.target.value })}
        />
        <SelectField
          label={t('reward.paysWith')}
          value={values.paysWith}
          onChange={(e) =>
            set({
              paysWith: e.target.value as RewardInput['paysWith'],
              ...(e.target.value === 'stamps' ? { gives: 'item' as const } : {}),
            })
          }
          options={[
            { value: 'stamps', label: t('reward.stamps') },
            { value: 'points', label: t('reward.points') },
          ]}
        />
        <TextField
          label={t(`reward.cost_${values.paysWith}`)}
          hint={values.paysWith === 'stamps' ? t('reward.cost_hint') : undefined}
          inputMode="numeric"
          dir="ltr"
          value={values.cost || ''}
          onChange={(e) => set({ cost: Number(e.target.value.replace(/\D/g, '')) })}
        />
        {values.paysWith === 'points' && (
          <SelectField
            label={t('reward.gives')}
            value={values.gives}
            onChange={(e) => set({ gives: e.target.value as RewardInput['gives'] })}
            options={[
              { value: 'item', label: t('reward.item') },
              { value: 'amount', label: t('reward.amount') },
            ]}
          />
        )}
        {needsItems ? (
          <ItemChoice
            label={values.paysWith === 'stamps' ? t('reward.items_stamps') : t('reward.items')}
            value={values.menuItemIds ?? []}
            onChange={(menuItemIds) => set({ menuItemIds })}
          />
        ) : (
          <MoneyField
            label={t('reward.amount_off')}
            value={values.amountFils ?? null}
            onChange={(amountFils) => set({ amountFils })}
          />
        )}
        <MoneyField
          label={t('reward.value')}
          hint={t('reward.value_hint')}
          value={values.valueFils ?? 0}
          onChange={(v) => set({ valueFils: v ?? 0 })}
        />
        <Toggle
          label={t('reward.active')}
          checked={values.active ?? true}
          onChange={(active) => set({ active })}
        />
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
