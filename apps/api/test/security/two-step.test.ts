import { catalogApi, identityApi } from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpCode } from "../../src/platform/crypto.ts";
import { type Client, createTestApp, type TestApp } from "../harness.ts";

/** A company can insist on two-step sign-in for the people who run it. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

async function enrol(client: Client) {
  const { secret } = await client.call(identityApi.startTwoStep);
  await client.call(identityApi.confirmTwoStep, {
    body: { secret, code: totpCode(secret, t.clock.now()) },
  });
}
const require = (client: Client, twoStepRequired = true) =>
  client.call(identityApi.saveSecurity, { body: { twoStepRequired } });

describe("requiring two-step sign-in", () => {
  it("is off at first, with a reminder to those who run the company", async () => {
    const company = await t.company();
    const waiter = await t.person(company, "waiter");
    expect((await company.owner.call(identityApi.me)).twoStep).toBe(
      "suggested",
    );
    expect((await waiter.call(identityApi.me)).twoStep).toBe(null);
    await enrol(company.owner);
    expect((await company.owner.call(identityApi.me)).twoStep).toBe(null);
  });

  it("can only be switched on by somebody who already uses it", async () => {
    const company = await t.company();
    await expect(require(company.owner)).rejects.toMatchObject({
      code: "two_step_first",
    });
    await enrol(company.owner);
    await require(company.owner);
    expect(
      (await company.owner.call(identityApi.me)).company.twoStepRequired,
    ).toBe(true);
  });

  it("keeps managers from office work until they have set it up, and leaves the floor alone", async () => {
    const company = await t.company();
    const manager = await t.person(company, "manager");
    const waiter = await t.person(company, "waiter");
    await enrol(company.owner);
    await require(company.owner);

    const restricted = await manager.call(identityApi.me);
    expect(restricted.twoStep).toBe("required");
    // The screens need a branch to show anything, the page for setting it up included.
    expect(restricted.branches.length).toBeGreaterThan(0);
    const alerts = await manager.call(identityApi.listNotifications, {
      query: {},
    });
    expect(alerts.items).toEqual([]);
    await expect(manager.call(identityApi.listUsers)).rejects.toMatchObject({
      code: "two_step_required",
    });
    await expect(manager.call(catalogApi.listMenus)).rejects.toMatchObject({
      code: "two_step_required",
    });
    expect((await waiter.call(identityApi.me)).twoStep).toBe(null);
    // The floor keeps working.
    expect(
      (await waiter.call(identityApi.me)).permissions.length,
    ).toBeGreaterThan(0);

    await enrol(manager);
    await expect(manager.call(identityApi.listUsers)).resolves.not.toHaveLength(
      0,
    );
  });
});
