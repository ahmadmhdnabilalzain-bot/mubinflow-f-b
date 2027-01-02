import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { protectFile, saveFile } from "../../src/platform/files.ts";
import { safeUrl } from "../../src/platform/log-safe.ts";
import {
  type Client,
  createTestApp,
  type TestApp,
  type TestCompany,
} from "../harness.ts";

/** Uploads, private files and what is written to the log. */

let t: TestApp;
let company: TestCompany;
beforeAll(async () => {
  t = await createTestApp();
  company = await t.company();
});
afterAll(() => t.close());

/** A 1x1 picture. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function upload(
  client: Client,
  mime: string,
  data: Buffer,
  isPublic: boolean,
) {
  const boundary = "x".repeat(20);
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="f"\r\ncontent-type: ${mime}\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await t.app.http.inject({
    method: "POST",
    url: `/api/files?public=${isPublic}`,
    headers: {
      authorization: `Bearer ${client.token}`,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
  return { status: response.statusCode, body: response.json() };
}

describe("uploads", () => {
  it("publishes only pictures, and only for somebody who manages what guests see", async () => {
    const waiter = await t.person(company, "waiter");
    expect((await upload(waiter, "image/png", PNG, true)).status).toBe(403);
    expect((await upload(waiter, "image/png", PNG, false)).status).toBe(200);
    expect(
      (await upload(company.owner, "text/plain", Buffer.from("anything"), true))
        .status,
    ).toBe(422);
    expect((await upload(company.owner, "image/png", PNG, true)).status).toBe(
      200,
    );
  });
});

describe("a private record that takes in a file", () => {
  const actorFor = (userId: string) => ({
    kind: "user" as const,
    id: userId,
    name: "Somebody",
    sessionId: null,
    deviceId: null,
    homeBranchId: null,
    everywhere: new Set<never>(),
    byBranch: new Map(),
    data: {},
  });
  const put = (userId: string, isPublic: boolean) =>
    t.as(
      company,
      async (ctx) =>
        (
          await saveFile(ctx, {
            data: PNG,
            mime: "image/png",
            origin: "document",
            isPublic,
          })
        ).id,
      actorFor(userId),
    );

  it("cannot take a published picture, or a file somebody else uploaded, out of use", async () => {
    const logo = await put("11111111-1111-4111-8111-111111111111", true);
    const colleagues = await put("11111111-1111-4111-8111-111111111111", false);
    const other = actorFor("22222222-2222-4222-8222-222222222222");
    for (const id of [logo, colleagues]) {
      await expect(
        t.as(
          company,
          (ctx) => protectFile(ctx, id, "people.approve_leave"),
          other,
        ),
      ).rejects.toMatchObject({ status: 404 });
    }
    await expect(
      t.as(
        company,
        (ctx) => protectFile(ctx, colleagues, "people.approve_leave"),
        actorFor("11111111-1111-4111-8111-111111111111"),
      ),
    ).resolves.toBeUndefined();
    // A colleague who saves the record again sends the same file along.
    await expect(
      t.as(
        company,
        (ctx) => protectFile(ctx, colleagues, "people.approve_leave"),
        other,
      ),
    ).resolves.toBeUndefined();
  });
});

describe("the request log", () => {
  it("holds no private link, no search and no phone number", () => {
    const id = "3f2a9c10-0b7e-4c1a-9a55-1d2e3f4a5b6c";
    expect(safeUrl(`/api/reservations/manage/${id}.s3cretKey`)).toBe(
      "/api/reservations/manage/***",
    );
    expect(safeUrl("/api/guest/receipt/abc123def")).toBe(
      "/api/guest/receipt/***",
    );
    expect(safeUrl("/book/manage/abc.def")).toBe("/book/manage/***");
    expect(safeUrl("/receipt/abc123")).toBe("/receipt/***");
    expect(safeUrl("/t/Xy12")).toBe("/t/***");
    expect(safeUrl("/api/guest/unsubscribe/tok")).toBe(
      "/api/guest/unsubscribe/***",
    );
    expect(safeUrl("/api/guest/join/code")).toBe("/api/guest/join/***");
    expect(safeUrl("/api/guest/feedback/code")).toBe("/api/guest/feedback/***");
    for (const address of [
      "/track/s3cretKey",
      "/api/track/s3cretKey",
      "/supplier-order/s3cretKey",
      "/api/purchasing/public/orders/s3cretKey",
      `/quote/${id}/s3cretKey`,
      `/api/public/segments/quote/${id}/s3cretKey/accept`,
    ]) {
      expect(safeUrl(address)).not.toContain("s3cretKey");
    }
    expect(safeUrl("/api/guests?q=0501234567")).toBe("/api/guests?***");
    expect(safeUrl("/api/inbox/do-not-call/%2B971501234567")).toBe(
      "/api/inbox/do-not-call/***",
    );
    expect(safeUrl(`/api/catalog/items/${id}`)).toBe(
      `/api/catalog/items/${id}`,
    );
  });
});

describe("what the browser is told", () => {
  it("runs no script from elsewhere, guesses no file types, and is not framed", async () => {
    const { headers } = await t.app.http.inject("/api/health");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("script-src 'self'");
    expect(headers["content-security-policy"]).toContain(
      "frame-ancestors 'self'",
    );
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");
  });

  it("keeps sign-in cookies from scripts and from other sites", async () => {
    const response = await t.app.http.inject({
      method: "POST",
      url: "/api/identity/sign-up",
      payload: {
        companyName: "Cookie Co",
        ownerName: "Owner",
        email: "cookie@example.com",
        password: "correct horse battery",
        branch: { name: "Main", emirate: "DXB", venueTypes: ["cafe"] },
      },
    });
    const cookie = response.cookies.find((c) => c.name === "mf_session");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  });
});
