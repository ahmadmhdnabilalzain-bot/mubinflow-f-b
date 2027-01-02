import { identityApi } from "@mubinflow/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { totpCode } from "../../src/platform/crypto.ts";
import { createTestApp, type TestApp, type TestCompany } from "../harness.ts";

/** Attacks on people, roles, sign-in and PINs, each as the person who would try it. */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const PASSWORD = "correct horse battery";
const role = (
  builtinRole: "manager" | "accountant" | "waiter" | "owner",
  branchId: string | null = null,
) => ({
  branchId,
  builtinRole,
  roleId: null,
});

async function secondBranch(company: TestCompany) {
  return company.owner.call(identityApi.createBranch, {
    body: { name: "Marina", emirate: "DXB", venueTypes: ["cafe"] },
  });
}

async function email(company: TestCompany, userId: string) {
  const users = await company.owner.call(identityApi.listUsers);
  return users.find((u) => u.id === userId)?.email ?? "";
}

describe("nobody gives away more than they hold", () => {
  it("stops a manager from giving a role with permissions the manager lacks", async () => {
    const company = await t.company();
    const manager = await t.person(company, "manager");
    await expect(
      manager.call(identityApi.createUser, {
        body: {
          name: "Friend",
          email: "friend@example.com",
          password: PASSWORD,
          roles: [role("accountant")],
        },
      }),
    ).rejects.toMatchObject({ code: "role_too_strong" });
    await expect(
      manager.call(identityApi.updateUser, {
        params: { id: manager.userId },
        body: { name: "Me", roles: [role("manager"), role("accountant")] },
      }),
    ).rejects.toMatchObject({ code: "role_too_strong" });
  });

  it("stops a manager of one branch from becoming the manager of all", async () => {
    const company = await t.company();
    const marina = await secondBranch(company);
    const manager = await t.person(company, "manager", { branchId: marina.id });
    for (const branchId of [null, company.branchId]) {
      await expect(
        manager.call(identityApi.updateUser, {
          params: { id: manager.userId },
          body: { name: "Me", roles: [role("manager", branchId)] },
        }),
      ).rejects.toMatchObject({ code: "role_too_strong" });
    }
    await expect(
      manager.call(identityApi.createUser, {
        body: { name: "New", roles: [role("waiter", marina.id)] },
      }),
    ).resolves.toMatchObject({ name: "New" });
  });

  it("stops a manager from taking over somebody with more rights, or of another branch", async () => {
    const company = await t.company();
    const marina = await secondBranch(company);
    const accountant = await t.person(company, "accountant");
    const manager = await t.person(company, "manager");
    await expect(
      manager.call(identityApi.updateUser, {
        params: { id: accountant.userId },
        body: {
          name: "Acc",
          email: await email(company, accountant.userId),
          password: "a password of my own",
          roles: [role("waiter")],
        },
      }),
    ).rejects.toMatchObject({ code: "role_too_strong" });

    const here = await t.person(company, "waiter", {
      branchId: company.branchId,
    });
    const there = await t.person(company, "manager", { branchId: marina.id });
    await expect(
      there.call(identityApi.updateUser, {
        params: { id: here.userId },
        body: { name: "Mine", pin: "1357", roles: [role("waiter", marina.id)] },
      }),
    ).rejects.toMatchObject({ code: "role_too_strong" });
  });

  it("stops a role being made or changed by someone who holds its rights in one branch only", async () => {
    const company = await t.company();
    const marina = await secondBranch(company);
    const manager = await t.person(company, "manager", { branchId: marina.id });
    await expect(
      manager.call(identityApi.saveRole, {
        params: { id: t.app.services.nodeId },
        body: { name: "Mine", permissions: ["identity.manage_users"] },
      }),
    ).rejects.toMatchObject({ code: "role_too_strong" });
  });
});

describe("a PIN is for the floor, not the office", () => {
  it("does not carry the office rights of its owner", async () => {
    const company = await t.company();
    const boss = await t.person(company, "owner", { pin: "2468" });
    const created = await company.owner.call(identityApi.createDevice, {
      body: { name: "Till", kind: "till" },
    });
    const till = t.anonymous();
    till.deviceToken = (
      await till.call(identityApi.pairDevice, {
        body: { code: created.pairingCode },
      })
    ).deviceToken;
    till.token = (
      await till.call(identityApi.pinLogin, {
        body: { userId: boss.userId, pin: "2468" },
      })
    ).token;
    till.branchId = company.branchId;

    await expect(till.call(identityApi.listUsers)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      till.call(identityApi.createUser, {
        body: { name: "Ghost", roles: [role("owner")] },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(till.call(identityApi.startTwoStep)).rejects.toMatchObject({
      code: "password_needed",
    });
    // Daily work at the till still works.
    expect((await till.call(identityApi.me)).permissions).toContain(
      "identity.view_audit",
    );
  });

  it("cannot be guessed faster by asking many times at once", async () => {
    const company = await t.company();
    const waiter = await t.person(company, "waiter", { pin: "2468" });
    const created = await company.owner.call(identityApi.createDevice, {
      body: { name: "Till", kind: "till" },
    });
    const till = t.anonymous();
    till.deviceToken = (
      await till.call(identityApi.pairDevice, {
        body: { code: created.pairingCode },
      })
    ).deviceToken;
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        till
          .call(identityApi.pinLogin, {
            body: { userId: waiter.userId, pin: String(1000 + i) },
          })
          .then(() => "in")
          .catch((error: { code: string }) => error.code),
      ),
    );
    expect(answers.filter((a) => a === "wrong_pin").length).toBeLessThanOrEqual(
      8,
    );
  });

  it("stops being tried after a day of wrong guesses", async () => {
    const company = await t.company();
    const waiter = await t.person(company, "waiter", { pin: "2468" });
    const created = await company.owner.call(identityApi.createDevice, {
      body: { name: "Till", kind: "till" },
    });
    const till = t.anonymous();
    till.deviceToken = (
      await till.call(identityApi.pairDevice, {
        body: { code: created.pairingCode },
      })
    ).deviceToken;
    let tried = 0;
    for (let round = 0; round < 12; round++) {
      for (let i = 0; i < 8; i++) {
        const code = await till
          .call(identityApi.pinLogin, {
            body: { userId: waiter.userId, pin: "0000" },
          })
          .then(() => "in")
          .catch((error: { code: string }) => error.code);
        if (code === "wrong_pin") tried += 1;
      }
      t.clock.advance({ minutes: 16 });
    }
    expect(tried).toBeLessThanOrEqual(40);
  });

  it("counts wrong approvals against the till and the person, not only one sign-in", async () => {
    const company = await t.company();
    await t.person(company, "manager", { pin: "9182" });
    const waiter = await t.person(company, "waiter");
    const again = async () => {
      const login = await t.anonymous().call(identityApi.login, {
        body: {
          email: await email(company, waiter.userId),
          password: PASSWORD,
        },
      });
      if (login.next !== "done") throw new Error("no session");
      const client = t.anonymous();
      client.token = login.token;
      return client;
    };
    const guess = (client: Awaited<ReturnType<typeof again>>) =>
      client
        .call(identityApi.approve, {
          body: { pin: "1111", permission: "identity.manage_users" },
        })
        .catch((error: { code: string }) => error.code);
    const first = await again();
    for (let i = 0; i < 8; i++) await guess(first);
    expect(await guess(await again())).toBe("too_many_attempts");
  });
});

describe("two-step sign-in", () => {
  it("cannot be replaced from an open session without the current code", async () => {
    const company = await t.company();
    const first = await company.owner.call(identityApi.startTwoStep);
    await company.owner.call(identityApi.confirmTwoStep, {
      body: {
        secret: first.secret,
        code: totpCode(first.secret, t.clock.now()),
      },
    });
    const other = await company.owner.call(identityApi.startTwoStep);
    await expect(
      company.owner.call(identityApi.confirmTwoStep, {
        body: {
          secret: other.secret,
          code: totpCode(other.secret, t.clock.now()),
        },
      }),
    ).rejects.toMatchObject({ code: "current_code_needed" });
    await expect(
      company.owner.call(identityApi.confirmTwoStep, {
        body: {
          secret: other.secret,
          code: totpCode(other.secret, t.clock.now()),
          currentCode: totpCode(first.secret, t.clock.now()),
        },
      }),
    ).resolves.toMatchObject({ ok: true });
  });
});
