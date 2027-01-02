import { type MyReturn, returnsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  QueryView,
  ScreenBody,
  TextArea,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Dishes I had a part in that came back, and room to say what happened. Nobody else is named here. */
export default function CameBackPage() {
  const t = useT('ordering')
  const query = useApi(returnsApi.mine, { live: ['ordering'] })
  return (
    <>
      <PosHeader title={t('returns.mine')} />
      <ScreenBody className="p-4">
        <p className="mb-4 max-w-prose text-ink-soft">{t('returns.mine_intro')}</p>
        <QueryView query={query}>
          {({ returns }) =>
            returns.length === 0 ? (
              <EmptyState title={t('returns.mine_empty')} body={t('returns.mine_empty_hint')} />
            ) : (
              <div className="grid max-w-2xl gap-3">
                {returns.map((row) => (
                  <Mine key={row.id} row={row} />
                ))}
              </div>
            )
          }
        </QueryView>
      </ScreenBody>
    </>
  )
}

function Mine({ row }: { row: MyReturn }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [text, setText] = useState('')
  const add = useAction(returnsApi.add, {
    refreshes: [returnsApi.mine],
    onDone: () => {
      setText('')
      toast('done', t('back.done'))
    },
  })
  return (
    <Card title={`${localName(row)} · #${row.orderNumber}`}>
      <div className="grid gap-3">
        <p>
          {t(`back.problem.${row.problem}`)} · {t(`back.outcome.${row.outcome}`)} · {format.dateTime(row.at)}
        </p>
        {row.mySides.map((side) => (
          <p key={side} className="text-ink-soft">
            {side}
          </p>
        ))}
        <TextArea
          label={t('returns.my_side')}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
        />
        <Button
          size="lg"
          variant="secondary"
          disabled={!text.trim()}
          busy={add.isPending}
          onClick={() =>
            add.mutate(
              { params: { id: row.id }, body: { text: text.trim() } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('returns.add_side')}
        </Button>
      </div>
    </Card>
  )
}
