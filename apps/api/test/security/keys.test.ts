import { identityApi, inboxApi, purchasingApi } from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp, type TestCompany } from "../harness.ts";

/** Keys of outside services: who may change where they are sent. */

let t: TestApp;
let company: TestCompany;
beforeAll(async () => {
  t = await createTestApp();
  company = await t.company();
});
afterAll(() => t.close());

describe("how orders are sent and bills are read", () => {
  it("is set by whoever runs the company, not by a manager", async () => {
    await company.owner.call(identityApi.createBranch, {
      body: { name: "Marina", emirate: "DXB", venueTypes: ["cafe"] },
    });
    const manager = await t.person(company, "manager");
    await expect(
      manager.call(purchasingApi.saveSending, { body: { provider: "test" } }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      manager.call(purchasingApi.saveReader, { body: { provider: "test" } }),
    ).rejects.toMatchObject({
      status: 403,
    });
    await company.owner.call(purchasingApi.saveSending, {
      body: { provider: "test" },
    });
    await company.owner.call(purchasingApi.saveReader, {
      body: { provider: "test" },
    });
  });
});

describe("a saved key", () => {
  it("is not sent to a new address unless it is typed again", async () => {
    const mail = (url: string, token = "") =>
      company.owner.call(purchasingApi.saveSending, {
        body: {
          provider: "http",
          url,
          fromAddress: "orders@example.com",
          token,
        },
      });
    await mail("https://example.com/send", "mail-key");
    await mail("https://example.com/send");
    await expect(mail("https://example.org/send")).rejects.toMatchObject({
      code: "key_again",
    });
    await mail("https://example.org/send", "mail-key");

    const sms = (url: string, accessToken = "") =>
      company.owner.call(inboxApi.saveAccount, {
        params: { branchId: company.branchId },
        body: {
          channel: "sms",
          provider: "http",
          url,
          senderId: "PALM",
          accessToken,
        },
      });
    await sms("https://example.com/sms", "sms-key");
    await sms("https://example.com/sms");
    await expect(sms("https://example.org/sms")).rejects.toMatchObject({
      code: "key_again",
    });
  });
});
