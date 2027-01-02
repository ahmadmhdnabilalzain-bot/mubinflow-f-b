import type { EInvoiceData, EInvoiceLine, Party } from './einvoice.ts'

/**
 * The PINT AE document in UBL 2.1 XML, field by field from EInvoiceData. An accredited provider sends this, or takes
 * the data and builds it. Element names and order follow the PINT AE data dictionary (see docs/modules/tax.md).
 */
const ESCAPES: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }
const text = (value: string) => value.replace(/[<>&"]/g, (c) => ESCAPES[c] as string)

/** An element, or nothing when there is nothing to say: PINT allows no empty elements. */
function el(
  name: string,
  content: string | number | null | undefined,
  attrs: Record<string, string | null> = {},
) {
  if (content === null || content === undefined || content === '') return ''
  const list = Object.entries(attrs)
    .filter(([, v]) => v)
    .map(([k, v]) => ` ${k}="${text(v as string)}"`)
    .join('')
  return `<${name}${list}>${content}</${name}>`
}
const cbc = (
  name: string,
  value: string | number | null | undefined,
  attrs: Record<string, string | null> = {},
) => el(`cbc:${name}`, typeof value === 'string' ? text(value) : value, attrs)
const cac = (name: string, ...children: string[]) => el(`cac:${name}`, children.join(''))

const decimal = (fils: number) => (fils / 100).toFixed(2)
const money = (name: string, fils: number) => cbc(name, decimal(fils), { currencyID: 'AED' })

const taxCategory = (name: string, category: string, rate: number | null, extra = '') =>
  cac(
    name,
    cbc('ID', category),
    rate === null ? '' : cbc('Percent', rate.toFixed(2)),
    extra,
    cac('TaxScheme', cbc('ID', 'VAT')),
  )

function party(name: string, p: Party) {
  return cac(
    name,
    cac(
      'Party',
      cbc('EndpointID', p.endpoint, { schemeID: p.endpointScheme }),
      p.partyId ? cac('PartyIdentification', cbc('ID', p.partyId)) : '',
      cac(
        'PostalAddress',
        cbc('StreetName', p.addressLine),
        cbc('CityName', p.city),
        cbc('CountrySubentity', p.emirate),
        cac('Country', cbc('IdentificationCode', p.country)),
      ),
      p.vatId ? cac('PartyTaxScheme', cbc('CompanyID', p.vatId), cac('TaxScheme', cbc('ID', 'VAT'))) : '',
      // A seller without VAT registration is known by the tax identification number.
      p.tin ? cac('PartyTaxScheme', cbc('CompanyID', p.tin), cac('TaxScheme', cbc('ID', 'TIN'))) : '',
      cac(
        'PartyLegalEntity',
        cbc('RegistrationName', p.name),
        cbc('CompanyID', p.legalId, { schemeAgencyID: p.legalIdType, schemeAgencyName: p.authority }),
      ),
    ),
  )
}

function line(l: EInvoiceLine, credit: boolean) {
  const unit = { unitCode: l.unitCode }
  return cac(
    credit ? 'CreditNoteLine' : 'InvoiceLine',
    cbc('ID', l.id),
    cbc(credit ? 'CreditedQuantity' : 'InvoicedQuantity', l.quantity, unit),
    money('LineExtensionAmount', l.netFils),
    cac(
      'Item',
      cbc('Description', l.description),
      cbc('Name', l.name),
      l.itemType && l.itemCode
        ? cac(
            'CommodityClassification',
            cbc('CommodityCode', l.itemType),
            l.itemType === 'S' ? '' : cbc('ItemClassificationCode', l.itemCode, { listID: 'HS' }),
          )
        : '',
      taxCategory('ClassifiedTaxCategory', l.category, l.rate),
      l.itemType !== 'G' && l.itemCode
        ? cac('AdditionalItemIdentification', cbc('ID', l.itemCode, { schemeID: 'SAC' }))
        : '',
    ),
    cac(
      'Price',
      cbc('PriceAmount', l.netPrice, { currencyID: 'AED' }),
      cbc('BaseQuantity', l.baseQuantity, unit),
      cac(
        'AllowanceCharge',
        cbc('ChargeIndicator', 'false'),
        cbc('Amount', '0.00', { currencyID: 'AED' }),
        cbc('BaseAmount', l.grossPrice, { currencyID: 'AED' }),
      ),
    ),
    cac('ItemPriceExtension', money('Amount', l.amountFils), cac('TaxTotal', money('TaxAmount', l.vatFils))),
  )
}

export function toUbl(data: EInvoiceData): string {
  const credit = data.typeCode === '381' || data.typeCode === '81'
  const root = credit ? 'CreditNote' : 'Invoice'
  const { totals } = data
  const body = [
    cbc('CustomizationID', data.customizationId),
    cbc('ProfileID', data.profileId),
    cbc('ProfileExecutionID', data.executionId),
    cbc('ID', data.id),
    cbc('UUID', data.uuid),
    cbc('IssueDate', data.issueDate),
    credit ? '' : cbc('DueDate', data.dueDate),
    cbc(credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode', data.typeCode),
    cbc('DocumentCurrencyCode', data.currency),
    credit ? cac('DiscrepancyResponse', cbc('ResponseCode', data.reasonCode)) : '',
    data.originalInvoiceNumber
      ? cac('BillingReference', cac('InvoiceDocumentReference', cbc('ID', data.originalInvoiceNumber)))
      : '',
    party('AccountingSupplierParty', data.seller),
    party('AccountingCustomerParty', data.buyer),
    data.paymentMeansCode
      ? cac(
          'PaymentMeans',
          cbc('PaymentMeansCode', data.paymentMeansCode),
          data.payeeAccount ? cac('PayeeFinancialAccount', cbc('ID', data.payeeAccount)) : '',
        )
      : '',
    ...data.charges.map((c) =>
      cac(
        'AllowanceCharge',
        cbc('ChargeIndicator', 'true'),
        cbc('AllowanceChargeReason', c.reason),
        money('Amount', c.amountFils),
        taxCategory('TaxCategory', c.category, c.rate),
      ),
    ),
    cac(
      'TaxTotal',
      money('TaxAmount', totals.vatFils),
      ...data.vatBreakdown.map((b) =>
        cac(
          'TaxSubtotal',
          money('TaxableAmount', b.taxableFils),
          money('TaxAmount', b.vatFils),
          taxCategory('TaxCategory', b.category, b.rate),
        ),
      ),
    ),
    cac(
      'LegalMonetaryTotal',
      money('LineExtensionAmount', totals.linesFils),
      money('TaxExclusiveAmount', totals.exclusiveFils),
      money('TaxInclusiveAmount', totals.inclusiveFils),
      totals.chargesFils ? money('ChargeTotalAmount', totals.chargesFils) : '',
      totals.paidFils ? money('PrepaidAmount', totals.paidFils) : '',
      totals.roundingFils ? money('PayableRoundingAmount', totals.roundingFils) : '',
      money('PayableAmount', totals.dueFils),
    ),
    ...data.lines.map((l) => line(l, credit)),
  ].join('')
  const ns = 'urn:oasis:names:specification:ubl:schema:xsd'
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="${ns}:${root}-2" xmlns:cac="${ns}:CommonAggregateComponents-2" xmlns:cbc="${ns}:CommonBasicComponents-2">${body}</${root}>`
}
