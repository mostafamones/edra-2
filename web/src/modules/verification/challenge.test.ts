import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server-only", () => ({}));

import { challengeLink, hashSecret, newChallengeToken, newClaimSecret, parseChallengeToken } from "./challenge";

describe("challenge tokens", () => {
  it("encode their purpose and survive the prefilled message", () => {
    const account = newChallengeToken("account_signup");
    const parent = newChallengeToken("parent_phone");
    expect(account).toMatch(/^EDRA-A-[A-HJ-NP-Z2-9]{12}$/);
    expect(parent).toMatch(/^EDRA-P-[A-HJ-NP-Z2-9]{12}$/);
    const text = new URL(challengeLink("201000000000", "parent_phone", parent)).searchParams.get("text")!;
    expect(parseChallengeToken(text)).toEqual({ purpose: "parent_phone", token: parent });
    expect(parseChallengeToken(`hi ${account.toLowerCase()} thanks`)).toEqual({ purpose: "account_signup", token: account });
  });

  it("rejects malformed or embedded tokens", () => {
    expect(parseChallengeToken("EDRA-X-ABCDEFGHJKLM")).toBeNull();
    expect(parseChallengeToken("EDRA-A-ABCDEFGHJKL")).toBeNull();
    expect(parseChallengeToken("EDRA-A-ABCDEFGHJKLMN")).toBeNull();
    expect(parseChallengeToken("XEDRA-A-ABCDEFGHJKLM")).toBeNull();
    expect(parseChallengeToken("EDRA-A-ABCDEFGHJKL0")).toBeNull();
  });

  it("hashes deterministically and issues unguessable claims", () => {
    expect(hashSecret("x")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecret("x")).toBe(hashSecret("x"));
    expect(newClaimSecret()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newClaimSecret()).not.toBe(newClaimSecret());
  });
});
