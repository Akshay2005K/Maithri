import "./setupEnv";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  doesInterestedInIncludeGender,
  computeCompatibilityScore,
  computeCompatibilityBreakdown,
  getMatchDate,
} from "../src/lib/matching";
import { isOwnedMediaPath } from "../src/lib/profileMediaServer";

import { approximateDistanceLabel, cityKey, readApproximateLocation } from "../src/lib/location";

import { getCallControls } from "../src/lib/callControls";

it("advertises call transitions for the participant and current state", () => {
  const href = "/api/calls/example";
  assert.deepEqual(Object.keys(getCallControls("example", "ringing", true)), ["accept", "decline"]);
  assert.deepEqual(getCallControls("example", "ringing", false), {
    end: { href, method: "PATCH", contentType: "application/merge-patch+json", body: { status: "ended" } },
  });
  assert.deepEqual(Object.keys(getCallControls("example", "active", true)), ["end"]);
  assert.deepEqual(getCallControls("example", "declined", false), {});
});

it("matches current and legacy city names", () => {
  assert.equal(cityKey(" Mysore "), cityKey("Mysuru"));
  assert.equal(cityKey("Bangalore"), cityKey("Bengaluru"));
  assert.notEqual(cityKey("Mysuru"), cityKey("Bengaluru"));
});

it("rejects invalid device coordinates and reduces their precision", () => {
  assert.equal(readApproximateLocation(null), null);
  assert.equal(readApproximateLocation({ latitude: 91, longitude: 77 }), null);
  assert.equal(readApproximateLocation({ latitude: 12, longitude: Infinity }), null);
  assert.deepEqual(readApproximateLocation({ latitude: 12.9716, longitude: 77.5946 }),
    { latitude: 12.98, longitude: 77.6 });
});

it("shows rounded distances and a minimum distance band", () => {
  const origin = { latitude: 0, longitude: 0 };
  assert.equal(approximateDistanceLabel(origin, origin), "Within about 5 km");
  assert.equal(approximateDistanceLabel(origin, { latitude: 0, longitude: 0.09 }), "About 10 km away");
});

it("changes the match date at midnight in India", () => {
  assert.equal(getMatchDate(new Date("2026-11-27T18:29:59Z")), "2026-11-27");
  assert.equal(getMatchDate(new Date("2026-11-27T18:30:00Z")), "2026-11-28");
});

it("accepts legacy and new media filenames only under the intended owner's folder", () => {
  const owner = "example-owner";
  assert.equal(isOwnedMediaPath(`${owner}/photo-1795800000000-blur1.webp`, owner), true);
  assert.equal(isOwnedMediaPath(`${owner}/voice-8defeb67-d50c-4539-aef5-de670c948c45.webm`, owner), true);
  assert.equal(isOwnedMediaPath("other-owner/photo-1795800000000-full.webp", owner), false);
  assert.equal(isOwnedMediaPath(`${owner}/../photo-1795800000000-full.webp`, owner), false);
});

function makeProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: "u1",
    full_name: "Test User",
    age: 25,
    birth_date: "2001-05-10",
    gender: "man",
    looking_for: "women",
    city: "Bengaluru",
    role_title: "Engineer",
    company_domain: "example.com",
    college_name: "NIT Trichy",
    batch: 2022,
    hide_same_company: true,
    hide_same_college: false,
    bio_prompt: null,
    avatar_url: "/avatars/avatar-1.svg",
    relationship_goal: "long_term" as const,
    prompts: [],
    details: { interests: ["Filter coffee", "Reading"] },
    q1: 4,
    q2: 3,
    q3: 4,
    q4: 5,
    q5: 4,
    dpdp_consent_at: "2026-01-01T00:00:00Z",
    plan: "free" as const,
    ...overrides,
  };
}

describe("doesInterestedInIncludeGender", () => {
  it("matches standard and beyond_binary/everyone combinations", () => {
    assert.equal(doesInterestedInIncludeGender("women", "woman"), true);
    assert.equal(doesInterestedInIncludeGender("women", "man"), false);
    assert.equal(doesInterestedInIncludeGender("men", "man"), true);
    assert.equal(
      doesInterestedInIncludeGender("beyond_binary", "beyond_binary"),
      true
    );
    assert.equal(doesInterestedInIncludeGender("everyone", "man"), true);
    assert.equal(doesInterestedInIncludeGender("everyone", "woman"), true);
    assert.equal(
      doesInterestedInIncludeGender("everyone", "beyond_binary"),
      true
    );
  });
});

describe("computeCompatibilityScore", () => {
  it("returns 100 for identical quiz answers and 0 for maximally opposite answers", () => {
    const a = makeProfile({ q1: 1, q2: 1, q3: 1, q4: 1, q5: 1 });
    const bSame = makeProfile({ id: "u2", q1: 1, q2: 1, q3: 1, q4: 1, q5: 1 });
    const bOpp = makeProfile({ id: "u3", q1: 5, q2: 5, q3: 5, q4: 5, q5: 5 });

    assert.equal(computeCompatibilityScore(a, bSame), 100);
    assert.equal(computeCompatibilityScore(a, bOpp), 0);
  });

  it("ranks shared interests and aligned goals higher for equal quiz answers", () => {
    const viewer = makeProfile();
    const noOverlap = makeProfile({ details: { interests: ["Art"] } });
    assert.equal(computeCompatibilityScore(viewer, makeProfile()), 100);
    assert.equal(computeCompatibilityScore(viewer, noOverlap), 85);
    assert.equal(computeCompatibilityScore(noOverlap, viewer), 85);
    assert.equal(computeCompatibilityScore(viewer, makeProfile({ relationship_goal: "open" })), 90);
    assert.equal(computeCompatibilityScore(viewer, makeProfile({ details: null })), 100);
  });
});

describe("computeCompatibilityBreakdown", () => {
  it("computes shared interests, city label, goal summary, and 5 factor scores", () => {
    const a = makeProfile({
      city: "Bengaluru",
      relationship_goal: "long_term",
      details: { interests: ["Filter coffee", "Reading", "Cycling"] },
    });
    const b = makeProfile({
      id: "u2",
      city: "Bengaluru",
      relationship_goal: "open",
      details: { interests: ["Reading", "Art"] },
      q1: 4,
      q2: 3,
      q3: 4,
      q4: 5,
      q5: 4,
    });

    const breakdown = computeCompatibilityBreakdown(a, b);
    assert.deepEqual(breakdown.sharedInterests, ["Reading"]);
    assert.equal(breakdown.cityLabel, "Same city (Bengaluru)");
    assert.equal(breakdown.goalSummary, "Compatible relationship goals");
    assert.equal(breakdown.factors.length, 5);
    assert.equal(breakdown.factors[0].score, 100);
  });
});

it("decodes still WebP uploads and rejects mislabeled text", async () => {
  const { default: sharp } = await import("sharp");
  const { prepareProfilePhoto, voiceMediaFormat } = await import("../src/lib/mediaValidation");
  const source = await sharp({ create: {
    width: 240, height: 180, channels: 3, background: "#237a79",
  } }).webp().toBuffer();
  const variants = await prepareProfilePhoto(source);
  assert.equal((await sharp(variants.full).metadata()).format, "webp");
  assert.equal((await sharp(variants.blur1).metadata()).width, 64);
  assert.equal((await sharp(variants.blur2).metadata()).width, 160);
  const text = Buffer.from("<html>Not a media file</html>");
  await assert.rejects(prepareProfilePhoto(text));
  assert.equal(voiceMediaFormat(text), null);
});
