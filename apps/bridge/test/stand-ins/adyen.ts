import { json, lost, refusedToConnect, type StandIn } from './stand-in.ts'

/** Adyen's cloud, as far as the driver talks to it. */
export default function adyen(): StandIn {
  const sales = new Map<string, object>()
  let waiting: string | null = null
  const stand: StandIn = {
    card: 'approve',
    loseAnswer: false,
    down: false,
    charges: 0,
    values: { merchantAccount: 'PalmKitchen', apiKey: 'k', deviceId: 'V400m-1', region: 'eu' },
    fetch: async (_url, init) => {
      if (stand.down) refusedToConnect()
      const { SaleToPOIRequest: request } = JSON.parse(String(init?.body))
      const { MessageCategory: category, ServiceID: serviceId } = request.MessageHeader
      const answer = (body: object) => json({ SaleToPOIResponse: body })
      if (category === 'Payment') {
        const amount = request.PaymentRequest.PaymentTransaction.AmountsReq.RequestedAmount
        const response =
          stand.card === 'approve'
            ? {
                Response: { Result: 'Success' },
                POIData: { POITransactionID: { TransactionID: `t.${serviceId}`, TimeStamp: 'now' } },
                PaymentResult: {
                  AmountsResp: { AuthorizedAmount: amount },
                  PaymentInstrumentData: { CardData: { PaymentBrand: 'visa', CardCountryCode: '784' } },
                },
              }
            : stand.card === 'decline'
              ? { Response: { Result: 'Failure', ErrorCondition: 'Refusal' } }
              : { Response: { Result: 'Failure', ErrorCondition: 'InProgress' } }
        if (stand.card === 'approve') stand.charges += 1
        if (stand.card === 'wait') waiting = serviceId
        sales.set(serviceId, response)
        if (stand.loseAnswer) lost()
        return answer({ PaymentResponse: response })
      }
      if (category === 'TransactionStatus') {
        const asked = request.TransactionStatusRequest.MessageReference.ServiceID
        const sale = sales.get(asked)
        return answer({
          TransactionStatusResponse: sale
            ? {
                Response: { Result: 'Success' },
                RepeatedMessageResponse: { RepeatedResponseMessageBody: { PaymentResponse: sale } },
              }
            : { Response: { Result: 'Failure', ErrorCondition: 'NotFound' } },
        })
      }
      if (category === 'Abort') {
        if (waiting) sales.set(waiting, { Response: { Result: 'Failure', ErrorCondition: 'Aborted' } })
        return json({})
      }
      return answer({ ReversalResponse: { Response: { Result: 'Success' } } })
    },
  }
  return stand
}
