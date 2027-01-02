import {
  complianceApi,
  customersApi,
  ledgerApi,
  supportAccessApi,
  taxApi,
} from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, createTestApp, type TestApp } from "../harness.ts";
import { operatorOwner, staffWith } from "../operator-fixture.ts";

/** What the seller's support is never shown, also while a customer lets them look. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe("support looking into an account", () => {
  it("reads no illness notes and takes none of the books away", async () => {
    const seller = await operatorOwner(t);
    const support = await staffWith(t, seller, "support");
    const company = await t.company();
    await t.drainEvents();
    await company.owner.call(complianceApi.reportIncident, {
      body: {
        kind: "food_poisoning",
        happenedAt: "2026-12-31T20:00:00+04:00",
        summary: "Vomiting after dinner",
        facts: {},
      },
    });
    await company.owner.call(supportAccessApi.allowSupport, {
      body: { hours: 8, reason: "Printer" },
    });
    const session = await support.call(customersApi.enterAccount, {
      params: { id: company.companyId },
    });
    const inside = new Client(t.app, {
      token: session.token,
      branchId: company.branchId,
    });

    const period = { from: "2026-12-01", to: "2027-01-01" };
    const closed = [
      () => inside.call(complianceApi.incidents),
      () => inside.call(complianceApi.inspection, { query: period }),
      () =>
        inside.call(ledgerApi.exportJournal, {
          query: { ...period, format: "general" },
        }),
      () => inside.call(taxApi.auditFile, { query: period }),
    ];
    for (const ask of closed)
      await expect(ask()).rejects.toMatchObject({ status: 403 });
    // Nor by writing the address another way that the server reads the same.
    const spelled = await t.app.http.inject({
      url: "/api/compliance/%69ncidents",
      headers: {
        authorization: `Bearer ${session.token}`,
        "x-branch-id": company.branchId,
      },
    });
    expect(spelled.statusCode).toBe(403);
    // Looking at the rest goes on working.
    await expect(
      inside.call(complianceApi.incidentGuides),
    ).resolves.toBeTruthy();
  });
});
