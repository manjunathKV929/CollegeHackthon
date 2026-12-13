import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { signEventQrToken, verifyEventQrToken } from "@/lib/security/qr-token";
import { createEventSchema, eventFeedbackSchema } from "@/modules/events/schemas";

const TEST_SECRET = "test-qr-signing-secret-at-least-32-chars";
const COLLEGE_A = "11111111-1111-4111-8111-111111111111";
const COLLEGE_B = "22222222-2222-4222-8222-222222222222";
const EVENT_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REG_1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("Phase 4 event schemas & signed QR tickets", () => {
  it("validates event date ordering, IANA timezone, HTTPS links, and anti-mass-assignment", () => {
    expect(
      createEventSchema.safeParse({
        title: "Workshop",
        startsAt: "2027-01-20T12:00:00Z",
        endsAt: "2027-01-20T09:00:00Z",
        timezone: "Asia/Kolkata",
      }).success
    ).toBe(false);

    expect(
      createEventSchema.safeParse({
        title: "Workshop",
        startsAt: "2027-01-20T09:00:00Z",
        endsAt: "2027-01-20T12:00:00Z",
        timezone: "Invalid/Zone",
      }).success
    ).toBe(false);

    expect(
      createEventSchema.safeParse({
        title: "Workshop",
        startsAt: "2027-01-20T09:00:00Z",
        endsAt: "2027-01-20T12:00:00Z",
        timezone: "Asia/Kolkata",
        onlineUrl: "http://insecure.example.com",
      }).success
    ).toBe(false);

    expect(
      createEventSchema.safeParse({
        title: "Workshop",
        startsAt: "2027-01-20T09:00:00Z",
        endsAt: "2027-01-20T12:00:00Z",
        timezone: "Asia/Kolkata",
        status: "published",
      }).success
    ).toBe(false);

    expect(eventFeedbackSchema.safeParse({ rating: 6 }).success).toBe(false);
  });

  it("verifies valid QR tokens and rejects tampered, expired, or cross-event/tenant tokens", () => {
    const token = signEventQrToken(
      {
        collegeId: COLLEGE_A,
        eventId: EVENT_1,
        registrationId: REG_1,
        codeHash: "0123456789abcdef0123456789abcdef",
      },
      { nowSeconds: 1000, ttlSeconds: 300, secret: TEST_SECRET }
    );

    const verified = verifyEventQrToken(
      token,
      { collegeId: COLLEGE_A, eventId: EVENT_1 },
      { nowSeconds: 1100, secret: TEST_SECRET }
    );
    expect(verified.registrationId).toBe(REG_1);

    // Tampered signature
    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(() =>
      verifyEventQrToken(
        tampered,
        { collegeId: COLLEGE_A, eventId: EVENT_1 },
        { nowSeconds: 1100, secret: TEST_SECRET }
      )
    ).toThrowError(/signature is invalid/);

    // Expired token
    expect(() =>
      verifyEventQrToken(
        token,
        { collegeId: COLLEGE_A, eventId: EVENT_1 },
        { nowSeconds: 1400, secret: TEST_SECRET }
      )
    ).toThrowError(/expired/);

    // Cross-event replay
    expect(() =>
      verifyEventQrToken(
        token,
        { collegeId: COLLEGE_A, eventId: EVENT_2 },
        { nowSeconds: 1100, secret: TEST_SECRET }
      )
    ).toThrowError(/does not match/);

    // Cross-tenant replay
    expect(() =>
      verifyEventQrToken(
        token,
        { collegeId: COLLEGE_B, eventId: EVENT_1 },
        { nowSeconds: 1100, secret: TEST_SECRET }
      )
    ).toThrowError(/does not match/);
  });
});
