import {
  floorApi,
  identityApi,
  nightlifeApi,
  orderingApi,
} from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "../../../test/harness.ts";
import { idChecked } from "../../../test/id-checked.ts";
import {
  eventBody,
  payByCard,
  setUpNights,
} from "../../../test/night-fixture.ts";
import { createTwoServers, until } from "../../../test/two-servers.ts";

let servers: Awaited<ReturnType<typeof createTwoServers>>;
/** The owner at a screen that talks to the server in the venue. */
let door: Client;
let eventId: string;
let table: string;
let items: { entry: string; shortfall: string; mojito: string };

beforeAll(async () => {
  servers = await createTwoServers({
    venueTypes: ["nightclub"],
    alcoholLicensed: true,
  });
  const { company, cloud } = servers;
  servers.venue.clock.set("2027-01-01T18:00:00Z");
  await company.owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: "Hall", count: 2, seats: 6 }] },
  });
  table = (await company.owner.call(floorApi.listTables))[0]?.id as string;
  // The two open-price dishes beside the fixture menu, made in the cloud so that they travel to the venue.
  const added = await cloud.as(company, async (ctx) => {
    const brand = await ctx.tx
      .selectFrom("identity.brand")
      .select("id")
      .executeTakeFirstOrThrow();
    const make = async (name: string) => {
      const id = ctx.newId();
      await ctx.tx
        .insertInto("catalog.item")
        .values({
          id,
          companyId: ctx.companyId,
          brandId: brand.id,
          name,
          nameAr: name,
          priceFils: 0,
          soldBy: "open",
          type: "service",
          prepArea: "none",
          allergensConfirmed: true,
        })
        .execute();
      await ctx.tx
        .insertInto("catalog.sectionItem")
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          sectionId: servers.menu.sectionId,
          itemId: id,
          position: 30,
        })
        .execute();
      return id;
    };
    return { entry: await make("Entry"), shortfall: await make("Top-up") };
  });
  items = { ...added, mojito: servers.menu.items.mojito };
  await setUpNights(company, items);
  eventId = (
    await company.owner.call(nightlifeApi.createEvent, {
      body: eventBody({ capacity: 50 }),
    })
  ).id;
  await company.owner.call(nightlifeApi.publishEvent, {
    params: { id: eventId },
  });
  await servers.connect();
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: "owner1@example.com", password: "correct horse battery" },
  });
  if (login.next !== "done") throw new Error("Sign-in did not finish");
  door = new Client(servers.venue.app, {
    token: login.token,
    branchId: company.branchId,
  });
}, 60_000);
afterAll(() => servers.close());

describe("a night with the internet off", () => {
  it("keeps the door, the bar and the VIP table working, and the cloud hears of it once", async () => {
    const { company, cloud, venue } = servers;
    await servers.unplug();

    const admitted = await door.call(nightlifeApi.admit, {
      params: { id: eventId },
      body: { admissionId: crypto.randomUUID(), people: 2, wristband: "7" },
    });
    expect(admitted).toMatchObject({ inside: 2, creditFils: 12_000 });
    const [bill] = (await door.call(orderingApi.board)).orders;
    await payByCard(door, bill?.id as string, admitted.checkId as string);
    await venue.drainEvents();
    expect(
      (await door.call(nightlifeApi.credit, { query: { wristband: "7" } }))
        .leftFils,
    ).toBe(12_000);
    await door.call(nightlifeApi.refuse, {
      params: { id: eventId },
      body: { people: 1, reason: "no_id" },
    });

    await door.call(nightlifeApi.saveTablePrices, {
      params: { id: eventId },
      body: {
        prices: [{ tableId: table, minSpendFils: 20_000, perPerson: false }],
      },
    });
    const booking = await door.call(nightlifeApi.bookTable, {
      body: { eventId, tableId: table, name: "Noor", covers: 2 },
    });
    const { orderId } = await door.call(nightlifeApi.seatBooking, {
      params: { id: booking.id },
    });
    await idChecked(door, orderId);
    await door.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: items.mojito, qty: 1_000 }], send: true },
    });
    await door.call(nightlifeApi.takeCoat, { body: { items: 1 } });
    await door.call(nightlifeApi.openTab, { body: { name: "Bar guest" } });

    servers.cable.plugIn();
    await servers.settled();
    await until("the cloud to count the people", async () => {
      const [night] = await company.owner.call(nightlifeApi.events);
      return night?.inside === 2;
    });
    const report = await company.owner.call(nightlifeApi.report, {
      params: { id: eventId },
    });
    expect(report).toMatchObject({
      admitted: 2,
      refused: 1,
      coverFils: 20_000,
    });
    const sales = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom("nightlife.nightSale").select("netFils").execute(),
    );
    expect(sales).toHaveLength(1);
  });
});
