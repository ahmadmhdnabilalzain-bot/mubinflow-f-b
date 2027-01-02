import { guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, SelectField, TextArea, useErrorText, useToast } from '@/shared/ui'

/** A complaint or praise that came as a message goes to the feedback list, where it is followed up. */
export function KeepFeedback({ text, guestId }: { text: string; guestId: string | null }) {
  const t = useT('inbox')
  const toast = useToast()
  const errorText = useErrorText('guests')
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState('')
  const [comment, setComment] = useState(text)
  const save = useAction(guestsApi.addFeedback, {
    onDone: () => {
      setOpen(false)
      toast('done', t('feedback.saved'))
    },
  })
  return (
    <>
      <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>
        {t('feedback.keep')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('feedback.keep')}
        size="sm"
        footer={
          <Button
            busy={save.isPending}
            disabled={!rating}
            onClick={() => save.mutate({ body: { guestId, rating: Number(rating), comment } })}
          >
            {t('feedback.save')}
          </Button>
        }
      >
        <div className="grid gap-4">
          <SelectField
            label={t('feedback.rating')}
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            placeholder={t('feedback.choose')}
            options={['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: t(`feedback.stars.${n}`) }))}
          />
          <TextArea
            label={t('feedback.comment')}
            dir="auto"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {save.error && (
            <p role="alert" className="text-danger">
              {errorText(save.error)}
            </p>
          )}
        </div>
      </Dialog>
    </>
  )
}
