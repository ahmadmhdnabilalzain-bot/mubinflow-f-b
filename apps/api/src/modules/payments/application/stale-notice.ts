/** What a payment page of ours shows in place of its buttons, once the bill is no longer what it was opened for. */
import type { StalePage } from './surplus.ts'

const TEXT = {
  en: {
    paid: 'This bill is already paid. Nothing more is taken from you.',
    changed: 'The bill has changed since this page was opened. Go back to see it and pay again.',
    back: 'Go back',
  },
  ar: {
    paid: 'هذه الفاتورة مدفوعة بالفعل. لن يُسحب منك أي مبلغ آخر.',
    changed: 'تغيّرت الفاتورة بعد فتح هذه الصفحة. ارجع لمشاهدتها ثم ادفع من جديد.',
    back: 'رجوع',
  },
} as const

const html = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function staleNotice(language: 'en' | 'ar', stale: NonNullable<StalePage>, back: string): string {
  const t = TEXT[language]
  return `<p role="status">${t[stale]}</p><p><a href="${html(back)}">${t.back}</a></p>`
}
