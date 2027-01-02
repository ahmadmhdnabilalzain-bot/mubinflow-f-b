import {
  BookingRules,
  reservationsApi as booking,
  catalogApi,
  floorApi,
  guestOrderingApi,
  orderingApi,
  type ShopSettings,
} from "@mubinflow/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findOrCreateGuest } from "../../src/modules/guests/index.ts";
import { json } from "../../src/platform/db.ts";
import { seedTables } from "../floor-fixture.ts";
import { phoneAt } from "../guest-fixture.ts";
import {
  Client,
  createTestApp,
  type TestApp,
  type TestCompany,
} from "../harness.ts";
import { type SeededMenu, seedMenu } from "../menu-fixture.ts";

/** What somebody with no account tries: a stranger with a phone, a booking page and a table card. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(() => t.clock.set("2027-01-01T08:00:00Z"));

const code = (work: Promise<unknown>) =>
  work.then(() => "ok").catch((e: { code: string }) => e.code);

describe("the booking page", () => {
  async function venue(tables: number) {
    const company = await t.company();
    await company.owner.call(floorApi.quickSetup, {
      body: { areas: [{ name: "Hall", count: tables, seats: 4 }] },
    });
    await company.owner.call(booking.saveRules, {
      body: BookingRules.parse({ online: true }),
    });
    return company;
  }
  const party = (phone: string, time = "20:00") => ({
    date: "2027-01-02",
    time,
    partySize: 2,
    name: "Somebody",
    phone,
    language: "en" as const,
    requestKey: crypto.randomUUID(),
  });
  const book = (company: TestCompany, phone: string, time?: string) =>
    t.anonymous().call(booking.onlineBook, {
      params: { branchId: company.branchId },
      body: party(phone, time),
    });

  it("counts a visitor the same however the branch is written", async () => {
    const company = await venue(1);
    const remaining = async (branchId: string) =>
      Number(
        (await t.app.http.inject(`/api/reservations/public/${branchId}`))
          .headers["x-ratelimit-remaining"],
      );
    const first = await remaining(company.branchId);
    expect(await remaining(company.branchId.toUpperCase())).toBe(first - 1);
  });

  it("knows one phone number however it is written", async () => {
    const company = await venue(8);
    for (const time of ["19:00", "20:00", "21:00"])
      await book(company, "0501234567", time);
    for (const spelling of [
      "+971501234567",
      "00971501234567",
      "971 50 123 4567",
    ]) {
      expect(await code(book(company, spelling, "18:00"))).toBe(
        "online_closed",
      );
    }
  });

  it("cannot be used to send one number messages without end", async () => {
    const company = await venue(8);
    let made = 0;
    for (let i = 0; i < 12; i++) {
      const answer = await book(company, "0507654321").catch(() => null);
      if (!answer) continue;
      made += 1;
      await t
        .anonymous()
        .call(booking.myCancel, { params: { token: answer.token } });
    }
    expect(made).toBeLessThanOrEqual(6);
  });
});

describe("ordering without staff", () => {
  let company: TestCompany;
  let menu: SeededMenu;
  let tables: Awaited<ReturnType<typeof seedTables>>;
  beforeEach(async () => {
    company = await t.company();
    menu = await seedMenu(t, company);
    tables = await seedTables(t, company);
  });
  const latte = () => ({
    menuItemId: menu.items.latte,
    qty: 1_000,
    options: [{ optionId: menu.options["Full fat"] ?? "" }],
  });
  const shop: ShopSettings = {
    enabled: true,
    pickup: true,
    delivery: false,
    zones: [],
    leadMinutes: 20,
    openFrom: null,
    openTo: null,
    acceptFirst: false,
    onlinePayment: false,
    maxOrderFils: 100_000,
    unprovenPerHour: 20,
    coverFileId: null,
    payFirstPickup: false,
    payFirstDelivery: false,
    busyExtraMinutes: 20,
    busyPerQuarter: 2,
  };

  /** A visitor of the online shop from their own address, as a crowd of real phones or a determined stranger has. */
  let address = 0;
  async function online() {
    address += 1;
    const started = await t.app.http.inject({
      method: "POST",
      url: `/api/guest/shop/${company.branchId}/start`,
      remoteAddress: `10.${Math.floor(address / 250)}.${address % 250}.1`,
    });
    const token =
      started.cookies.find((c) => c.name === "mf_guest")?.value ?? "";
    return new Client(t.app, { token });
  }
  const number = (i: number) => `050${3_000_000 + i}`;
  const order = (visitor: Client, phone: string) =>
    visitor.call(guestOrderingApi.send, {
      body: {
        lines: [latte()],
        fulfilment: { kind: "pickup", name: "Ali", phone, at: null },
      },
    });
  const stranger = async (i: number) => order(await online(), number(i));
  const notices = () =>
    t.as(company, ({ tx }) =>
      tx
        .selectFrom("platform.notification")
        .select("kind")
        .where("kind", "=", "ordering.shop_holding")
        .execute(),
    );

  /** Somebody who has eaten here: a guest profile with a visit behind it. */
  const regular = (i: number) =>
    t.as(company, async (ctx) => {
      const { id } = await findOrCreateGuest(ctx, {
        name: `Regular ${i}`,
        phone: number(i),
        language: "en",
        source: "walk_in",
      });
      await ctx.tx
        .insertInto("guests.habit")
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          guestId: id,
          computedAt: ctx.now.toISOString(),
          visits: 3,
          totalFils: 10_000,
          averageFils: 3_333,
          monthlyFils: 3_333,
          yearFils: 10_000,
          favourites: json([]),
        })
        .execute();
    });

  it("takes 150 orders in an hour from people it knows, and holds or refuses none", async () => {
    await company.owner.call(guestOrderingApi.saveShop, { body: shop });
    const answers: boolean[] = [];
    // Regulars, and guests who prove their number with the code on their phone.
    for (let i = 0; i < 80; i++) {
      await regular(i);
      answers.push((await order(await online(), number(i))).waiting);
    }
    for (let i = 80; i < 150; i++) {
      const visitor = await online();
      const { testCode } = await visitor.call(guestOrderingApi.phoneCode, {
        body: { phone: number(i), language: "en" },
      });
      await visitor.call(guestOrderingApi.phoneVerify, {
        body: { code: testCode ?? "", name: "Noor", language: "en" },
      });
      answers.push((await order(visitor, number(i))).waiting);
    }
    expect(answers).toHaveLength(150);
    expect(answers.filter(Boolean)).toEqual([]);
    // Strangers arriving in the middle of it still have the whole allowance.
    expect((await stranger(900)).waiting).toBe(false);
  });

  it("holds a flood for staff, tells them once, and refuses only when too many wait unanswered", async () => {
    await company.owner.call(guestOrderingApi.saveShop, { body: shop });
    const waiting: boolean[] = [];
    for (let i = 0; i < 80; i++) waiting.push((await stranger(i)).waiting);
    expect(waiting.indexOf(true)).toBe(20);
    expect(waiting.slice(20).every(Boolean)).toBe(true);
    expect(await code(stranger(80))).toBe("shop_busy");
    expect(await notices()).toHaveLength(1);

    // Somebody the venue knows is served as always.
    await regular(500);
    expect((await order(await online(), number(500))).waiting).toBe(false);

    // Each answer from staff makes room again.
    const held = (await company.owner.call(orderingApi.board)).orders.find(
      (o) => o.pending > 0,
    );
    await company.owner.call(orderingApi.acceptGuestLines, {
      params: { id: held?.id ?? "" },
      body: { accept: true },
    });
    expect((await stranger(81)).waiting).toBe(true);

    // A guest at a table is not part of any of this.
    const table = await phoneAt(t, company, tables.T1);
    await expect(
      table.call(guestOrderingApi.send, { body: { lines: [latte()] } }),
    ).resolves.toMatchObject({
      waiting: false,
    });
  });

  it("lets nobody flood the kitchen with the number of a regular", async () => {
    await company.owner.call(guestOrderingApi.saveShop, { body: shop });
    await regular(700);
    const answers = [];
    for (let i = 0; i < 5; i++)
      answers.push(await code(order(await online(), number(700))));
    expect(answers).toEqual([
      "ok",
      "ok",
      "ok",
      "too_many_orders",
      "too_many_orders",
    ]);
  });

  it("never refuses because of the orders that staff accepted", async () => {
    await company.owner.call(guestOrderingApi.saveShop, {
      body: { ...shop, acceptFirst: true },
    });
    for (let i = 0; i < 90; i++) {
      const sent = await stranger(i % 30);
      expect(sent.waiting).toBe(true);
      const pending = (await company.owner.call(orderingApi.board)).orders.find(
        (o) => o.pending > 0,
      );
      await company.owner.call(orderingApi.acceptGuestLines, {
        params: { id: pending?.id ?? "" },
        body: { accept: true },
      });
    }
  });

  it("lets the shop choose how many new numbers an hour go straight to the kitchen", async () => {
    await company.owner.call(guestOrderingApi.saveShop, {
      body: { ...shop, unprovenPerHour: 2 },
    });
    const waiting = [];
    for (let i = 0; i < 3; i++) waiting.push((await stranger(i)).waiting);
    expect(waiting).toEqual([false, false, true]);
    t.clock.advance({ minutes: 61 });
    expect((await stranger(3)).waiting).toBe(false);
  });

  it("sells only what stands in a section of the menu", async () => {
    const guest = await phoneAt(t, company, tables.T1);
    const section = (await guest.call(guestOrderingApi.menu)).sections.find(
      (s) => s.itemIds.includes(menu.items.latte),
    );
    await company.owner.call(catalogApi.removeFromSection, {
      params: { id: section?.id ?? "" },
      body: { itemId: menu.items.latte },
    });
    expect(
      await code(
        guest.call(guestOrderingApi.send, { body: { lines: [latte()] } }),
      ),
    ).toBe("not_sold_here");
  });

  it("is not fooled by made-up sessions into forgetting its count", async () => {
    const guest = await phoneAt(t, company, tables.T2);
    const call = (client: Client) =>
      code(client.call(guestOrderingApi.call, { body: { kind: "waiter" } }));
    for (let i = 0; i < (guestOrderingApi.call.limit?.max ?? 0); i++)
      await call(guest);
    expect(await call(guest)).toBe("too_many_requests");
    const junk: string[] = [];
    for (let i = 0; i < 600; i++)
      junk.push(await call(new Client(t.app, { token: `made-up-${i}` })));
    expect(junk).toContain("too_many_requests");
  });

  it("stops guessing the code of the day across all tables", async () => {
    await company.owner.call(guestOrderingApi.saveSettings, {
      body: {
        tableCheck: "daily_code",
        defaultMode: "order",
        areaModes: {},
        callWaiter: true,
      },
    });
    const { todayCode } = await company.owner.call(
      guestOrderingApi.getSettings,
    );
    const wrong = todayCode === "0000" ? "0001" : "0000";
    let tried = 0;
    const all = Object.values(tables);
    expect(all.length).toBeGreaterThanOrEqual(3);
    // Eight phones at each table use up that table's tries.
    for (const table of all) {
      for (let phone = 0; phone < 8; phone++) {
        const guest = await phoneAt(t, company, table);
        for (let i = 0; i < 5; i++) {
          const answer = await code(
            guest.call(guestOrderingApi.tableCode, { body: { code: wrong } }),
          );
          if (answer === "ok") tried += 1;
        }
      }
    }
    expect(tried).toBeLessThanOrEqual(100);
  });
});
