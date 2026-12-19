import { describe, expect, it } from "vitest";

import { parseStudentEntryLink, parseStudentInviteLink } from "./link";

const token = "A".repeat(42) + "-";
const origin = "http://learn.edra.localhost:3000";

describe("parseStudentInviteLink", () => {
  it("accepts a bare token or a link on the student origin", () => {
    expect(parseStudentInviteLink(` ${token} `, origin)).toBe(token);
    expect(parseStudentInviteLink(`${origin}/invite/student/${token}/`, origin)).toBe(token);
  });

  it("rejects other origins, paths and malformed tokens", () => {
    expect(parseStudentInviteLink(`https://evil.example/invite/student/${token}`, origin)).toBeNull();
    expect(parseStudentInviteLink(`${origin}/invite/staff/${token}`, origin)).toBeNull();
    expect(parseStudentInviteLink(`${origin}/invite/student/short`, origin)).toBeNull();
    expect(parseStudentInviteLink("", origin)).toBeNull();
  });
});

describe("parseStudentEntryLink", () => {
  it("names the authority of invite and booking links on the student origin", () => {
    expect(parseStudentEntryLink(`${origin}/invite/student/${token}`, origin)).toEqual({ kind: "invite", token });
    expect(parseStudentEntryLink(` ${origin}/invite/booking/${token}/join `, origin)).toEqual({ kind: "booking", token });
    expect(parseStudentEntryLink(`${origin}/invite/booking/${token}`, origin)).toEqual({ kind: "booking", token });
  });

  it("rejects bare tokens, other origins, credentials, staff links and extra segments", () => {
    expect(parseStudentEntryLink(token, origin)).toBeNull();
    expect(parseStudentEntryLink(`https://evil.example/invite/student/${token}`, origin)).toBeNull();
    expect(parseStudentEntryLink(`http://user:pw@learn.edra.localhost:3000/invite/student/${token}`, origin)).toBeNull();
    expect(parseStudentEntryLink(`${origin}/invite/staff/${token}`, origin)).toBeNull();
    expect(parseStudentEntryLink(`${origin}/invite/student/${token}/extra`, origin)).toBeNull();
    expect(parseStudentEntryLink(`${origin}/invite/booking/short/join`, origin)).toBeNull();
  });
});
