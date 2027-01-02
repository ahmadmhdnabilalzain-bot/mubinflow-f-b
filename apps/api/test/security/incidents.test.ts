import { complianceApi } from "@mubinflow/contracts";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "../harness.ts";

/** An incident holds somebody's illness and phone number. Neither may be readable in the database. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe("incidents", () => {
  it("keep illness and phone numbers encrypted, in the database and in the activity log", async () => {
    const company = await t.company();
    const { id } = await company.owner.call(complianceApi.reportIncident, {
      body: {
        kind: "food_poisoning",
        happenedAt: "2026-12-31T20:00:00+04:00",
        summary: "Vomiting after the shawarma",
        guestName: "Noor",
        guestPhone: "0501234567",
        facts: { symptoms: "fever and cramps" },
      },
    });
    await company.owner.call(complianceApi.updateIncident, {
      params: { id },
      body: {
        facts: { symptoms: "admitted to hospital" },
        note: "Called the guest on 0501234567",
      },
    });

    const everything = await t.as(company, async (ctx) => {
      const rows = await sql<{ row: string }>`
        select to_jsonb(i)::text as row from compliance.incident i
        union all select to_jsonb(n)::text from compliance.incident_note n
        union all select to_jsonb(a)::text from platform.audit a
        union all select to_jsonb(e)::text from platform.event e`.execute(
        ctx.tx,
      );
      return rows.rows.map((r) => r.row).join("\n");
    });
    expect(everything).not.toMatch(/Vomiting|fever|hospital|0501234567/);

    const [incident] = (await company.owner.call(complianceApi.incidents))
      .incidents;
    expect(incident).toMatchObject({
      summary: "Vomiting after the shawarma",
      guestPhone: "0501234567",
      facts: { symptoms: "admitted to hospital" },
    });
    expect(incident?.notes.map((n) => n.text).join("\n")).toMatch(
      /Called the guest[\s\S]*fever and cramps/,
    );
  });
});
