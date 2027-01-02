import {
  guestsApi,
  identityApi,
  insightsApi,
  ledgerApi,
  peopleApi,
  stockApi,
} from "@mubinflow/contracts";
import { newId } from "@mubinflow/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mayWorkAt } from "../../src/modules/identity/index.ts";
import { saveFile } from "../../src/platform/files.ts";
import { createTestApp, type TestApp, type TestCompany } from "../harness.ts";

/** What somebody with rights in one branch sees and changes of another. */

let t: TestApp;
let company: TestCompany;
let marina = "";
beforeAll(async () => {
  t = await createTestApp();
  company = await t.company();
  marina = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: "Marina", emirate: "DXB", venueTypes: ["cafe"] },
    })
  ).id;
});
afterAll(() => t.close());

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const photoBy = (userId: string) =>
  t.as(
    company,
    async (ctx) =>
      (
        await saveFile(ctx, {
          data: PNG,
          mime: "image/png",
          origin: "document",
          isPublic: false,
        })
      ).id,
    {
      kind: "user",
      id: userId,
      name: "Somebody",
      sessionId: null,
      deviceId: null,
      homeBranchId: null,
      everywhere: new Set(),
      byBranch: new Map(),
      data: {},
    },
  );
const open = (client: { token: string | undefined }, fileId: string) =>
  t.app.http.inject({
    url: `/api/files/${fileId}`,
    headers: { authorization: `Bearer ${client.token}` },
  });

describe("photos of work", () => {
  it("of a task open for managers of tasks only", async () => {
    const waiter = await t.person(company, "waiter");
    const manager = await t.person(company, "manager");
    const id = newId();
    await company.owner.call(peopleApi.saveChecklist, {
      params: { id },
      body: {
        name: "Closing",
        moment: "closing",
        job: null,
        items: [{ id: newId(), title: "Clean", photoRequired: true }],
      },
    });
    const item = (await waiter.call(peopleApi.tasks)).lists[0]?.items[0];
    const photo = await photoBy(waiter.userId);
    await waiter.call(peopleApi.tick, {
      params: { id: item?.id ?? "" },
      body: { photoFileId: photo },
    });
    expect((await open(manager, photo)).statusCode).toBe(200);
    expect((await open(waiter, photo)).statusCode).toBe(404);
  });

  it("of waste open for those who keep the waste book", async () => {
    const keeper = await t.person(company, "store_keeper");
    const waiter = await t.person(company, "waiter");
    const ingredient = newId();
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: ingredient },
      body: { name: "Milk", baseUnit: "ml", category: "dairy" },
    });
    const photo = await photoBy(keeper.userId);
    await keeper.call(stockApi.recordUsage, {
      body: {
        kind: "waste",
        ingredientId: ingredient,
        qty: 500_000,
        reason: "spoiled",
        photoFileId: photo,
      },
    });
    expect((await open(keeper, photo)).statusCode).toBe(200);
    expect((await open(waiter, photo)).statusCode).toBe(404);
  });
});

describe("the list of accounts", () => {
  it("is for those who work with money", async () => {
    const waiter = await t.person(company, "waiter");
    await expect(waiter.call(ledgerApi.accounts)).rejects.toMatchObject({
      status: 403,
    });
    const manager = await t.person(company, "manager", { branchId: marina });
    await expect(manager.call(ledgerApi.accounts)).resolves.not.toHaveLength(0);
  });
});

describe("feedback", () => {
  it("of another branch is neither shown to nor answered by a manager of one", async () => {
    const [here, there] = [company.branchId, marina];
    const links = await company.owner.call(guestsApi.joinLinks);
    for (const branch of [here, there]) {
      const code = links.find((l) => l.branchId === branch)?.code ?? "";
      await t.anonymous().call(guestsApi.guestFeedback, {
        params: { code },
        body: {
          rating: 1,
          comment: branch === here ? "Main was slow" : "Marina was cold",
        },
      });
    }
    const manager = await t.person(company, "manager", { branchId: marina });
    const seen = await manager.call(guestsApi.feedback, { query: {} });
    expect([seen.items.map((f) => f.comment), seen.count]).toEqual([
      ["Marina was cold"],
      1,
    ]);
    const main = (
      await company.owner.call(guestsApi.feedback, { query: {} })
    ).items.find((f) => f.branchId === here);
    await expect(
      manager.call(guestsApi.handleFeedback, {
        params: { id: main?.id ?? "" },
        body: { note: "done" },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("correction requests", () => {
  it("are seen in the branch they are about", async () => {
    const sara = await t.person(company, "waiter", { name: "Sara" });
    const id = newId();
    await company.owner.call(peopleApi.saveStaff, {
      params: { id },
      body: {
        name: "Sara",
        job: "waiter",
        homeBranchId: company.branchId,
        branchIds: [company.branchId, marina],
        startDate: "2025-01-01",
        userId: sara.userId,
      },
    });
    await sara.call(peopleApi.requestCorrection, {
      body: {
        day: "2026-12-30",
        from: "09:00",
        to: "17:00",
        breakMinutes: 30,
        reason: "Forgot to clock in",
      },
    });
    const range = { from: "2026-12-28", to: "2027-01-01" };
    const main = await company.owner.call(peopleApi.attendance, {
      query: range,
    });
    const other = await company.owner.call(peopleApi.attendance, {
      query: range,
      branchId: marina,
    });
    expect([main.corrections.length, other.corrections.length]).toEqual([1, 0]);
  });
});

describe("a tip", () => {
  it("can only be booked to somebody who works in the branch", async () => {
    const here = await t.person(company, "waiter", {
      branchId: company.branchId,
    });
    const there = await t.person(company, "waiter", { branchId: marina });
    const asks = (userId: string) =>
      t.as(company, (ctx) => mayWorkAt(ctx, userId, company.branchId));
    expect([
      await asks(here.userId),
      await asks(there.userId),
      await asks(newId()),
    ]).toEqual([true, false, false]);
  });
});

describe("the company’s alerts, scheduled reports and figures", () => {
  it("are not changed by a manager of one branch", async () => {
    const manager = await t.person(company, "manager", {
      branchId: company.branchId,
    });
    const calls = [
      () => manager.call(insightsApi.schedules),
      () =>
        manager.call(insightsApi.removeSchedule, { params: { id: newId() } }),
      () => manager.call(insightsApi.alertSettings),
      () =>
        manager.call(insightsApi.saveFees, {
          body: { aggregatorBp: 2500, cardBp: 200 },
        }),
      () =>
        manager.call(insightsApi.rebuild, {
          body: { from: "2026-12-01", to: "2026-12-31" },
        }),
    ];
    for (const call of calls)
      await expect(call()).rejects.toMatchObject({
        code: "all_branches_needed",
      });
  });
});
