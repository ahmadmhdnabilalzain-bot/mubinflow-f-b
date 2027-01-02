/** What a sandbox key is answered where real records would be money or people. Made up, and says so. */
export const sample = {
  invoices: (day: string) => [
    {
      id: '00000000-0000-7000-8000-000000000001',
      number: 'SANDBOX-1',
      type: 'invoice' as const,
      businessDay: day,
      issuedAt: `${day}T09:00:00.000Z`,
      orderId: null,
      netFils: 2000,
      vatFils: 100,
      totalFils: 2100,
    },
  ],
  payments: (day: string) => [
    {
      id: '00000000-0000-7000-8000-000000000002',
      businessDay: day,
      takenAt: `${day}T09:00:00.000Z`,
      method: 'cash',
      purpose: 'check',
      amountFils: 2100,
      tipFils: 0,
      orderId: null,
    },
  ],
  stock: [
    {
      id: '00000000-0000-7000-8000-000000000003',
      name: 'Sandbox flour',
      nameAr: 'دقيق للتجربة',
      unit: 'g',
      onHandQty: 5_000_000,
      low: false,
    },
  ],
  guests: [
    {
      id: '00000000-0000-7000-8000-000000000004',
      name: 'Sandbox Guest',
      regularNumber: '1000',
      vip: false,
      visits: 3,
    },
  ],
}
