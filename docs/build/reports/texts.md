# Texts in English and Arabic

Branch `claude/x-texts`.

**This was not a native review.** The texts were read and rewritten by an AI model. No native Arabic speaker, lawyer,
food-safety officer or doctor has checked them. The list under "To be confirmed" is what must be checked before the
product is sold on the strength of its Arabic.

## What a user now gets

- What a guest owes is الحساب everywhere. Before, many screens and papers called it فاتورة, which now means only a tax
  invoice or a supplier bill.
- Arabic instructions speak to one person. Buttons are mostly verbal nouns.
- One word for one thing: the till, the card machine, the cash drawer, the computer, the tablet, the purchase order,
  cashier, mobile phone. The list is in `GLOSSARY.md`, with the writing rules for both languages.
- English says "practice mode", "Tree nuts" and "venue server" the same way everywhere.
- Every one of the screen text files was read in both languages, plus messages, notices, permission names and the Arabic
  written in code for outside companies.

## Faults found that were more than wording

- `ordering`: two error codes had no text in either language (a unit test failed on `claude/stage-5`).
- `guests`: two notices showed braces on screen (`{{name}}`).
- Menu board: gave only the adult daily energy figure. It now gives both, as the guest page does.
- `privacy`: a hint denied that online orders, deliveries and messages are covered. The code covers them.
- `identity`: the calorie exemption hint did not say it is Abu Dhabi only.
- `equipment`, `help`, `connections`: sentences that said the product did less than it does (card terminal, campaigns,
  language models, alerts) or sent people to the wrong screen.

## Flagged, not changed

Law sentences that go further than `docs/research`, or that it does not cover:

| Key | What |
|---|---|
| `inbox:behaviour.recordings_hint`, `inbox:phone_lines.recording_warning` | Say recording without consent is against UAE law. No source in the research |
| `tax:cash.over_supply`, `tax:cash.over_year` | Say the VAT "cannot be claimed". Research: unclear whether all of it or only the part above the limit |
| `tax:vat.ask_tourists` | Tourists' food and drink cannot be refunded. Not in the research |
| `payments:pay.address_why`, `tax:errors.buyer_address_needed` | Ask for an address for any company bill over AED 10,000. Research ties the full invoice to a VAT-registered buyer |
| `people:staff.emiratisLarge` | Still states the 2026 Emiratisation target and fine. No 2027 figure in the research |
| `privacy:usual.orders.kept` | Says names are kept as long as invoices. The order setting can remove them sooner |
| `ledger:sale_doc.vat`, `ledger:repeat.has_vat` | 5% is written into the text |
| `guest:daily_kcal`, menu board | Research: the exact Abu Dhabi wording is not yet known |

Promises not checked against the code: `operator:support.body`, `operator:plan.*_body`, `insights:about.tax`,
`equipment:itself.server`. `stock:empty.body` is true only for dishes with recipes. Help texts were checked for the
names of pages and buttons, not claim by claim.

## To be confirmed by a native speaker

**Allergy and health first**

- The allergen names (`allergen.*` in catalog, compliance, guest, guests, ordering, stock): الغلوتين، القشريات، البيض،
  السمك، الفول السوداني، الصويا، الحليب، المكسرات (would a guest read it as including peanuts?)، الكرفس، الخردل، السمسم،
  الكبريتيت (or السلفيت)، الرخويات، الترمس.
- `guest:allergy_send`, `guest:health.agree` (kept plural to match the recorded consent wording in
  `contracts/src/guests/index.ts`; change both or neither), `devices:paper.allergy_told`, `paper.allergy`,
  `paper.holds_pork`, `paper.holds_alcohol`, the spoken allergy line in `inbox/domain/voice-texts.ts`.
- `reservations:notice.allergy_to_check`, `guest.allergies_hint`, `ahead.allergy_warning`; `guests:allergies.intro`;
  `nightlife:errors.allergy`; `guides:waiter.allergy.body`, `kitchen.allergy.body`; `help:menu/library.body`,
  `help:stock/substitutes.body`.
- `compliance:notice.check_failed`, `notice.received_warm`, `notice.food_overdue`; `stock:cold.throw_out`.
- Emergency and equipment safety: `emergency:till.*`, `key.*`, `leaver.*`; `equipment:power.*`, `internet.try_it`,
  `scale.must`.

**Law, tax and money**

- `ordering:id.no_id`, `id.under_age`, `errors.pork_*`, `errors.ramadan_*`, `errors.serve_*`, `bill.not_invoice`
  (حساب مبدئي).
- `catalog:mark.pork`, `mark.alcohol`, `check.pork_*`, `items.excise_sealed`, `calorie_method.sehhi`;
  `help:compliance/alcohol.body`.
- `tax:free.why`, `choices.composite_why`, `charges.service_warning`, `records.corporate`; `ledger:tax.relief`,
  `tax.ask_freeZonePerson_why`; `purchasing:bills.vat_services`.
- `channels:drivers.midday_ban_hint`, `midday_consent_hint`, `permit_hint`, `controlled_hint`.
- `guests:rules.intro`, `rules.approval_hint`, `calls.intro`; `nightlife:relief.hint`, `settings.rak`,
  `settings.credit_alcohol_hint`; `reservations:rules.ahead_alcohol_hint`.
- `people:wages.stage.attachment`, `people:staff.emiratisLarge`; `privacy:breach_hint`; `setup:charges.suggestion`,
  `business.trn_hint`; `operator:leave.kept`, `hold.body`.
- Accounting names in `ledger/domain/chart.ts`.

## For the lead

- Words the glossary does not yet settle, as used now: payout تحويل; payment in doubt دفعة غير مؤكدة; service charge
  رسوم الخدمة; set meal وجبة متكاملة; delivery company's rider مندوب (own driver سائق); a secret key المفتاح السري
  (الرمز السري is only a PIN); test or practice تجريبي; shisha pipe deposit تأمين.
- Changed default WhatsApp texts must match the templates approved at Meta for a company already live.
- Changed ledger account and dish-section names apply only to companies created afterwards.
- Some changed English texts also exist in `shared/i18n/staff/*.json` (`people:help.*`, `people:errors.note_personal`,
  `ordering:qr.why_off`), which were not touched.
- Browser tests were changed only where they named old wording.

## Later rounds (new texts from stage-5)

Reviewed after merging stage-5 twice more. In the sync record names, unique pairs were read, not every repeated key.

- To confirm: التأمين for a tray or pot deposit (`segments:containers.*`), `compliance:walk.title`, `insights:clock.title`,
  `catalog:field.nutriMark`, `compliance:haccp.*`, `catalog:check.name_*`, `catalog:field.allergens_*`,
  `sync:value.kind.pass`.
- No source in the research: "at least 6 months" (`payments:till_settings.card_months_hint`) and the ADGM 72 hours
  (`privacy:regime.adgm`, `adgm_due`, `notice.breach_*`).
- For the lead: `e2e/iftar.spec.ts` and `e2e/people.spec.ts:787` fail for some hours around midnight in Dubai. Both
  passed with the clock moved back three hours. Not fixed here.
