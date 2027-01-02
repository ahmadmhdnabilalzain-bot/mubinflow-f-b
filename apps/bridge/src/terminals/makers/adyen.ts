import { createHash, randomBytes } from 'node:crypto'
import type { Result } from '../../types.ts'
import { askJson, dirhams, filsOf, NoAnswer, neverSent, Refused, untilKnown } from '../http.ts'
import type { MachineSetup, Terminal, TerminalDeps, TerminalMaker } from '../types.ts'

/**
 * Adyen's Terminal API in the cloud (nexo Sale-to-POI): the till's computer asks Adyen, and Adyen asks the machine.
 * A lost answer is looked up with TransactionStatus by the number we gave the sale.
 */

const HOSTS: Record<string, string> = { eu: '', au: '-au', us: '-us', nea: '-nea' }
/** Adyen says to wait up to 150 seconds; the server gives up at 150, so the questions after it must fit. */
const SALE_WAIT_MS = 120_000
const SALE_ID = 'MubinFlow'

/** A sale's ServiceID must be 1 to 10 characters: the same for the same payment, so that it can be asked about. */
const serviceIdOf = (reference: string) => createHash('sha256').update(reference).digest('hex').slice(0, 10)

interface Nexo {
  Response?: { Result?: string; ErrorCondition?: string }
  POIData?: { POITransactionID?: { TransactionID?: string; TimeStamp?: string } }
  PaymentResult?: {
    AmountsResp?: { AuthorizedAmount?: number }
    PaymentInstrumentData?: { CardData?: { PaymentBrand?: string; CardCountryCode?: string | number } }
  }
}

/** Refusals that say the machine or the account was never charged. */
const NEVER_CHARGED = new Set([
  'Busy',
  'DeviceOut',
  'LoggedOut',
  'MessageFormat',
  'NotAllowed',
  'UnavailableDevice',
  'UnavailableService',
])
const DECLINED = new Set(['Refusal', 'InvalidCard', 'WrongPIN', 'PaymentRestriction', 'InsertedCard'])

/** The card as the machine named it. The country is three digits, such as 784. */
function cardOf(brand?: string, country?: string | number): Pick<Result, 'card'> {
  const card = {
    ...(brand ? { brand: brand.slice(0, 40) } : {}),
    ...(country ? { country: String(country).slice(0, 40) } : {}),
  }
  return Object.keys(card).length > 0 ? { card } : {}
}

/** What a PaymentResponse means. Null: still going on. */
function outcome(payment: Nexo | undefined, askedFils: number | null): Result | null {
  const { Result: result, ErrorCondition: why } = payment?.Response ?? {}
  if (result === 'Success') {
    const taken = payment?.PaymentResult?.AmountsResp?.AuthorizedAmount
    // Less than was asked for is not paid: a person looks at the slip.
    if (askedFils !== null && taken !== undefined && filsOf(taken) < askedFils) {
      return { result: 'unsure', error: 'partly_approved' }
    }
    const id = payment?.POIData?.POITransactionID
    const card = payment?.PaymentResult?.PaymentInstrumentData?.CardData
    return {
      result: 'approved',
      slip: `${id?.TransactionID ?? ''}|${id?.TimeStamp ?? ''}`,
      ...cardOf(card?.PaymentBrand, card?.CardCountryCode),
    }
  }
  if (result !== 'Failure') return { result: 'unsure', error: `result_${result ?? 'none'}` }
  if (why === 'InProgress') return null
  if (why === 'Aborted' || why === 'Cancel') return { result: 'cancelled' }
  if (why && DECLINED.has(why)) return { result: 'declined' }
  if (why && NEVER_CHARGED.has(why)) return { result: 'failed', error: `adyen_${why}` }
  return { result: 'unsure', error: `adyen_${why ?? 'failure'}` }
}

function connect({ values, testMode }: MachineSetup, deps: TerminalDeps): Terminal {
  const region = testMode ? '' : (HOSTS[values.region ?? 'eu'] ?? '')
  const base = testMode ? 'https://device-api-test.adyen.com' : `https://device-api-live${region}.adyen.com`
  const url = `${base}/v1/merchants/${encodeURIComponent(values.merchantAccount ?? '')}/devices/${encodeURIComponent(values.deviceId ?? '')}/sync`

  const send = async (category: string, serviceId: string, body: object, timeoutMs = 20_000) => {
    const answer = await askJson(
      deps.fetch,
      url,
      {
        method: 'POST',
        headers: { 'x-api-key': values.apiKey ?? '', 'content-type': 'application/json' },
        body: JSON.stringify({
          SaleToPOIRequest: {
            MessageHeader: {
              ProtocolVersion: '3.0',
              MessageClass: 'Service',
              MessageCategory: category,
              MessageType: 'Request',
              SaleID: SALE_ID,
              ServiceID: serviceId,
              POIID: values.deviceId,
            },
            ...body,
          },
        }),
      },
      timeoutMs,
    )
    return (answer.SaleToPOIResponse ?? {}) as Record<string, unknown>
  }
  const other = () => randomBytes(5).toString('hex')
  const original = (reference: string) => ({
    MessageCategory: 'Payment',
    SaleID: SALE_ID,
    ServiceID: serviceIdOf(reference),
  })
  const saleData = (id: string) => ({
    SaleTransactionID: { TransactionID: id, TimeStamp: new Date().toISOString() },
  })

  /** What became of a sale. Null: Adyen does not know yet, or has not heard of it. */
  const status = async (reference: string): Promise<Result | null> => {
    const answer = await send('TransactionStatus', other(), {
      TransactionStatusRequest: { MessageReference: original(reference) },
    })
    const said = answer.TransactionStatusResponse as
      | {
          Response?: { Result?: string }
          RepeatedMessageResponse?: { RepeatedResponseMessageBody?: { PaymentResponse?: Nexo } }
        }
      | undefined
    // The outer result only says the sale was found: how the card went is inside.
    if (said?.Response?.Result !== 'Success') return null
    const inner = said.RepeatedMessageResponse?.RepeatedResponseMessageBody?.PaymentResponse
    const asked = deps.notes.get(`amount:${reference}`)
    return inner ? outcome(inner, asked ? Number(asked) : null) : null
  }

  return {
    async sale(reference, amountFils) {
      deps.notes.set(`amount:${reference}`, String(amountFils))
      try {
        const answer = await send(
          'Payment',
          serviceIdOf(reference),
          {
            PaymentRequest: {
              SaleData: saleData(reference),
              PaymentTransaction: {
                AmountsReq: { Currency: 'AED', RequestedAmount: dirhams(amountFils) },
              },
            },
          },
          SALE_WAIT_MS,
        )
        const said = outcome(answer.PaymentResponse as Nexo | undefined, amountFils)
        if (said && said.result !== 'unsure') return said
      } catch (error) {
        if (error instanceof Refused) throw neverSent(`Adyen refused the request (${error.status})`)
        if (!(error instanceof NoAnswer)) throw error
      }
      return untilKnown(deps.sleep, 5, () => status(reference))
    },
    async cancel(reference) {
      await send('Abort', other(), {
        AbortRequest: {
          AbortReason: 'MerchantAbort',
          MessageReference: { ...original(reference), POIID: values.deviceId },
        },
      }).catch((error) => {
        // An abort is answered with an empty body.
        if (!(error instanceof NoAnswer)) throw error
      })
      return { result: 'done' }
    },
    async inquire(reference) {
      return untilKnown(deps.sleep, 3, () => status(reference))
    },
    async refund(reference, slip, amountFils) {
      const [TransactionID = '', TimeStamp = ''] = slip.split('|')
      try {
        const answer = await send('Reversal', serviceIdOf(`refund:${reference}`), {
          ReversalRequest: {
            OriginalPOITransaction: { POITransactionID: { TransactionID, TimeStamp } },
            ReversalReason: 'MerchantCancel',
            ReversedAmount: dirhams(amountFils),
            SaleData: saleData(reference),
          },
        })
        const said = (answer.ReversalResponse as Nexo | undefined)?.Response?.Result
        return said === 'Success' ? { result: 'approved' } : { result: 'declined' }
      } catch (error) {
        if (error instanceof Refused) return { result: 'failed', error: `adyen_${error.status}` }
        if (!(error instanceof NoAnswer)) throw error
        return { result: 'unsure', error: 'no_answer' }
      }
    },
  }
}

const maker: TerminalMaker = {
  id: 'adyen',
  name: { en: 'Adyen', ar: 'أديين (Adyen)' },
  fields: [
    {
      key: 'merchantAccount',
      label: { en: 'Merchant account', ar: 'حساب التاجر (Merchant account)' },
      secret: false,
    },
    {
      key: 'apiKey',
      label: { en: 'API key', ar: 'مفتاح الربط (API key)' },
      hint: { en: 'With the Cloud Device API role', ar: 'مع صلاحية Cloud Device API' },
      secret: true,
    },
    {
      key: 'deviceId',
      label: { en: 'Terminal ID', ar: 'رقم الجهاز (Terminal ID)' },
      hint: { en: 'Like V400m-123456789', ar: 'مثل V400m-123456789' },
      secret: false,
    },
    {
      key: 'region',
      label: { en: 'Region of your account', ar: 'منطقة حسابك' },
      secret: false,
      options: [
        { value: 'eu', label: { en: 'Europe', ar: 'أوروبا' } },
        { value: 'au', label: { en: 'Australia', ar: 'أستراليا' } },
        { value: 'us', label: { en: 'United States', ar: 'الولايات المتحدة' } },
        { value: 'nea', label: { en: 'East Asia', ar: 'شرق آسيا' } },
      ],
    },
  ],
  reach: 'cloud',
  can: { sale: true, cancel: true, inquiry: true, refund: true, void: false, tip: false, preauth: false },
  confirmed: false,
  sources: [
    'https://github.com/Adyen/adyen-openapi json/TerminalAPI-v1.json, json/CloudDeviceService-v1.json, read 2027-01-02',
    'PaymentResult.PaymentInstrumentData.CardData.PaymentBrand and .CardCountryCode: TerminalAPI-v1.json above, seen 2027-01-02',
    'https://docs.adyen.com/point-of-sale/basic-tapi-integration/verify-transaction-status, read 2027-01-02 as a search summary only',
  ],
  connect,
}
export default maker
