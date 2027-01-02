import { floorApi, nightlifeApi } from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "../harness.ts";
import { idChecked } from "../id-checked.ts";
import { eventBody, seedNightMenu, setUpNights } from "../night-fixture.ts";

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const PHONE = "+971501234567";

/** A night club with tonight published, and a waiter who works in it. */
async function club() {
  t.clock.set("2027-01-01T08:00:00Z");
  const company = await t.company({
    venueTypes: ["nightclub"],
    alcoholLicensed: true,
  });
  const menu = await seedNightMenu(t, company);
  const { owner } = company;
  await setUpNights(company, menu.items, {});
  await owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: "Lounge", count: 2, seats: 6 }] },
  });
  const table = (await owner.call(floorApi.listTables))[0]?.id as string;
  const { id } = await owner.call(nightlifeApi.createEvent, {
    body: eventBody({}),
  });
  await owner.call(nightlifeApi.publishEvent, { params: { id } });
  t.clock.set("2027-01-01T18:00:00Z");
  const waiter = await t.person(company, "waiter", {
    branchId: company.branchId,
  });
  return { company, menu, owner, waiter, eventId: id, table };
}

describe("guest phone numbers in a night club", () => {
  it("are shown in full only to those who may browse guests or plan nights", async () => {
    const c = await club();
    await c.owner.call(nightlifeApi.addEntry, {
      params: { id: c.eventId },
      body: { kind: "guest", name: "Mona", phone: PHONE, plusOnes: 0 },
    });
    await c.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: c.eventId },
      body: {
        prices: [{ tableId: c.table, minSpendFils: 30_000, perPerson: false }],
      },
    });
    await c.owner.call(nightlifeApi.bookTable, {
      body: {
        eventId: c.eventId,
        tableId: c.table,
        name: "Khalid",
        phone: PHONE,
        covers: 4,
      },
    });
    await c.owner.call(nightlifeApi.storeBottle, {
      body: {
        guestName: "Khalid",
        phone: PHONE,
        itemName: "House gin",
        levelPct: 60,
      },
    });
    const phones = async (who: typeof c.owner) => [
      (await who.call(nightlifeApi.doorBoard)).entries[0]?.phone,
      (await who.call(nightlifeApi.vipBoard)).tables.find((x) => x.booking)
        ?.booking?.phone,
      (await who.call(nightlifeApi.bottles))[0]?.phone,
    ];
    expect(await phones(c.owner)).toEqual([PHONE, PHONE, PHONE]);
    // Enough to tell two guests apart, not enough to ring them.
    expect(await phones(c.waiter)).toEqual([
      "•••• 4567",
      "•••• 4567",
      "•••• 4567",
    ]);
  });
});

describe("a card held for a tab", () => {
  it("is not given back by bar staff while the tab has not been paid", async () => {
    const c = await club();
    const tab = await c.waiter.call(nightlifeApi.openTab, {
      body: { name: "Sam", card: { amountFils: 50_000, approvalCode: "OK1" } },
    });
    await idChecked(c.waiter, tab.orderId);
    await c.waiter.call(nightlifeApi.releaseHold, { params: { id: tab.id } });
    await c.waiter.call(nightlifeApi.topUpHold, {
      params: { id: tab.id },
      body: { amountFils: 50_000, approvalCode: "OK2" },
    });
    await c.waiter.call(nightlifeApi.addDrink, {
      params: { id: tab.id },
      body: { menuItemId: c.menu.items.bottle },
    });
    await expect(
      c.waiter.call(nightlifeApi.releaseHold, { params: { id: tab.id } }),
    ).rejects.toMatchObject({
      code: "tab_unpaid",
    });
    expect((await c.owner.call(nightlifeApi.tabs))[0]).toMatchObject({
      holdState: "held",
    });
    await c.owner.call(nightlifeApi.releaseHold, { params: { id: tab.id } });
  });
});
