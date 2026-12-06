import type { SupabaseClient } from "@supabase/supabase-js";
import {
  RELATIONSHIP_GOALS,
  type Profile,
  type RelationshipGoal,
  type SafePartnerProfile,
} from "./supabase";
import { getDisplayedAge } from "./profileOptions";
import { getUnblurStatus } from "./unblur";
import { approximateDistanceLabel, cityKey, type DeviceLocation } from "./location";
import { getEffectivePlan, getEntitlements } from "./entitlements";
import { isOwnedMediaPath, PROFILE_MEDIA_BUCKET } from "./profileMediaServer";

const matchDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function getMatchDate(date = new Date()): string {
  return matchDateFormatter.format(date);
}

export interface CompatibilityFactor {
  key: "q1" | "q2" | "q3" | "q4" | "q5";
  label: string;
  score: number;
}

export interface CompatibilityBreakdown {
  sharedInterests: string[];
  cityLabel: string;
  goalSummary: string;
  factors: CompatibilityFactor[];
}

export type MatchUserAction = "like" | "pass" | "save" | null;

export interface MatchWithProfile {
  matchId: string;
  compatibilityScore: number;
  matchDate: string;
  partner: SafePartnerProfile;
  breakdown?: CompatibilityBreakdown;
  reasons: CompatibilityBreakdown | null;
  reasons_locked: boolean;
  myAction?: MatchUserAction;
  hasMessages: boolean;
  unmatchedByPartner?: boolean;
  closedAt?: string | null;
  closureReason?: string | null;
}

const GOAL_ORDER: Record<RelationshipGoal, number> = Object.fromEntries(
  RELATIONSHIP_GOALS.map((g) => [g.key, g.order])
) as Record<RelationshipGoal, number>;

const NEARBY_CITIES: Record<string, string[]> = {
  bengaluru: ["Bengaluru", "Hyderabad", "Chennai"],
  hyderabad: ["Hyderabad", "Bengaluru", "Chennai"],
  chennai: ["Chennai", "Bengaluru", "Hyderabad"],
  pune: ["Pune", "Mumbai", "Bengaluru"],
  mumbai: ["Mumbai", "Pune", "Bengaluru"],
  ncr: ["NCR", "Bengaluru", "Pune"],
};

function activeDestination(profile: Profile, today: string) {
  if (getEffectivePlan(profile.plan, profile.plan_expires_at) !== "pro" ||
      !profile.move_date || profile.move_date <= today ||
      !profile.destination_city || cityKey(profile.destination_city) === cityKey(profile.city)) return null;
  return { city: profile.destination_city, date: profile.move_date };
}

function toSafePartnerProfile(p: Profile): SafePartnerProfile {
  return {
    id: p.id,
    full_name: p.full_name,
    age: getDisplayedAge(p),
    birth_date: p.birth_date ?? null,
    gender: p.gender,
    city: p.city,
    role_title: p.role_title,
    batch: p.batch,
    bio_prompt: p.bio_prompt,
    avatar_url: /^\/avatars\/avatar-[1-6]\.svg$/.test(p.avatar_url ?? "") ? p.avatar_url : null,
    relationship_goal: p.relationship_goal,
    prompts: p.prompts,
    details: p.details ?? null,
  };
}

function parseCommaList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function listsOverlap(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const setB = new Set(b);
  return a.some((item) => setB.has(item));
}

// A candidate qualifies only if my interested-in includes their gender
// AND their interested-in includes my gender ("everyone" matches all).
export function doesInterestedInIncludeGender(
  interestedIn: string,
  gender: string
): boolean {
  const normInterest = interestedIn.trim().toLowerCase();
  const normGender = gender.trim().toLowerCase();
  if (normInterest === "everyone" || normInterest === "all") return true;
  if (normInterest === "men" || normInterest === "m") {
    return normGender === "man" || normGender === "m";
  }
  if (normInterest === "women" || normInterest === "f") {
    return normGender === "woman" || normGender === "f";
  }
  if (normInterest === "beyond_binary" || normInterest === "other") {
    return normGender === "beyond_binary" || normGender === "other";
  }
  return false;
}

const QUIZ_FACTOR_LABELS: {
  key: "q1" | "q2" | "q3" | "q4" | "q5";
  label: string;
}[] = [
  { key: "q1", label: "Work-life rhythm" },
  { key: "q2", label: "Weekend battery" },
  { key: "q3", label: "Financial style" },
  { key: "q4", label: "Conflict style" },
  { key: "q5", label: "City flexibility" },
];

function profileInterests(profile: Profile): Set<string> {
  return new Set(Array.isArray(profile.details?.interests) ? profile.details.interests : []);
}

function relationshipGoalDistance(a: Profile, b: Profile): number {
  return a.relationship_goal && b.relationship_goal
    ? Math.abs(GOAL_ORDER[a.relationship_goal] - GOAL_ORDER[b.relationship_goal])
    : 0;
}

export function computeCompatibilityBreakdown(
  a: Profile,
  b: Profile
): CompatibilityBreakdown {
  const theirInterests = profileInterests(b);
  const sharedInterests = [...profileInterests(a)].filter((item) => theirInterests.has(item));

  const cityLabel =
    cityKey(a.city) === cityKey(b.city)
      ? `Same city (${b.city})`
      : `Nearby city (${b.city})`;

  const goalDiff = relationshipGoalDistance(a, b);
  const goalSummary =
    goalDiff === 0 ? "Same relationship goal" : "Compatible relationship goals";

  const factors: CompatibilityFactor[] = QUIZ_FACTOR_LABELS.map((item) => {
    const diff = Math.abs((a[item.key] ?? 3) - (b[item.key] ?? 3));
    return {
      key: item.key,
      label: item.label,
      score: Math.round(100 - (diff / 4) * 100),
    };
  });

  return {
    sharedInterests,
    cityLabel,
    goalSummary,
    factors,
  };
}

export function computeCompatibilityScore(a: Profile, b: Profile): number {
  const diffs = [
    Math.abs((a.q1 ?? 3) - (b.q1 ?? 3)),
    Math.abs((a.q2 ?? 3) - (b.q2 ?? 3)),
    Math.abs((a.q3 ?? 3) - (b.q3 ?? 3)),
    Math.abs((a.q4 ?? 3) - (b.q4 ?? 3)),
    Math.abs((a.q5 ?? 3) - (b.q5 ?? 3)),
  ];
  const quizScore = 100 - diffs.reduce((sum, diff) => sum + diff, 0) * 5;
  const myInterests = profileInterests(a);
  const theirInterests = profileInterests(b);
  const sharedCount = [...myInterests].filter((interest) => theirInterests.has(interest)).length;
  const totalInterests = myInterests.size + theirInterests.size - sharedCount;
  // Missing interest data is neutral. When both lists are present, overlap
  // can change the score by up to 15% without dominating the quiz.
  const interestWeight = myInterests.size && theirInterests.size
    ? 0.85 + 0.15 * (sharedCount / totalInterests)
    : 1;
  return Math.max(0, Math.round(quizScore * interestWeight - 10 * relationshipGoalDistance(a, b)));
}

// Runs server-side via adminClient so clients cannot bypass the daily cap,
// Privacy Shield, blocks, or read other users' quiz answers and company domains.
export async function getOrCreateTodaysMatchesForUser(
  me: Profile,
  adminClient: SupabaseClient,
  markTiming: (stage: string) => void = () => {}
): Promise<{
  todaysMatches: MatchWithProfile[];
  earlierMatches: MatchWithProfile[];
  hiddenByShieldCount: number;
}> {
  const today = getMatchDate();

  const [matchResult, blockResult, profileResult, suspendedResult] =
    await Promise.all([
      adminClient
        .from("matches")
        .select("*")
        .or(`user_a.eq.${me.id},user_b.eq.${me.id}`),
      adminClient
        .from("reports_blocks")
        .select("reporter_id, reported_id")
        .or(`reporter_id.eq.${me.id},reported_id.eq.${me.id}`),
      adminClient.from("profiles").select("*"),
      adminClient.from("account_moderation").select("user_id").eq("suspended", true),
    ]);

  const readError = matchResult.error ?? blockResult.error ?? profileResult.error ?? suspendedResult.error;
  if (readError) throw new Error(readError.message);
  markTiming("candidate_reads");
  const { data: existingMatches } = matchResult;
  const { data: blocks } = blockResult;
  const suspendedIds = new Set(suspendedResult.data?.map((row) => row.user_id));
  const allProfiles = profileResult.data?.filter((profile) => !suspendedIds.has(profile.id));

  // Bidirectional block check: anyone I blocked OR who blocked me
  const blockedIds = new Set(
    (blocks ?? []).map((b) =>
      b.reporter_id === me.id ? b.reported_id : b.reporter_id
    )
  );
  const profileMap = new Map(
    (allProfiles ?? []).map((p) => [p.id, p as Profile])
  );

  const isVisible = (m: NonNullable<typeof existingMatches>[number]) => {
    const partnerId = m.user_a === me.id ? m.user_b : m.user_a;
    if (blockedIds.has(partnerId)) return false;

    const actionMap =
      m.action_state && typeof m.action_state === "object"
        ? (m.action_state as Record<string, string>)
        : {};
    const myState = actionMap[me.id];
    const partnerState = actionMap[partnerId];

    // Hide if I passed or unmatched/dismissed, or if the partner passed (quiet removal)
    if (myState === "pass" || myState === "unmatched") return false;
    if (partnerState === "pass") return false;

    // If closed/unmatched, hide from the person who closed it, keep visible for the other person
    const closedAt = m.closed_at ?? m.unmatched_at;
    const closedBy = m.closed_by ?? m.unmatched_by;
    if (closedAt && closedBy === me.id) return false;

    return true;
  };

  const dailyCap = getEntitlements(me.plan, me.plan_expires_at).dailyMatches;

  // Filter eligible candidates & count Privacy Shield removals
  let hiddenByShieldCount = 0;
  const eligible: { candidate: Profile; score: number }[] = [];
  const destination = activeDestination(me, today);
  const homeCity = cityKey(me.city);
  const allowedCities = new Set(destination
    ? [cityKey(destination.city)]
    : (NEARBY_CITIES[homeCity] ?? [me.city]).map(cityKey));

  for (const candidate of (allProfiles ?? []) as Profile[]) {
    if (candidate.id === me.id) continue;
    if (candidate.is_incognito) continue;
    if (blockedIds.has(candidate.id)) continue;

    // Deal-breakers check (bidirectional)
    const candidateAge = getDisplayedAge(candidate);
    const myAge = getDisplayedAge(me);
    const myBreakers = me.deal_breakers ?? {};
    const theirBreakers = candidate.deal_breakers ?? {};

    if (
      myBreakers.non_smoker_only &&
      candidate.details?.smoking === "smoker"
    ) {
      continue;
    }
    if (
      theirBreakers.non_smoker_only &&
      me.details?.smoking === "smoker"
    ) {
      continue;
    }
    if (typeof myBreakers.min_age === "number" && candidateAge < myBreakers.min_age) {
      continue;
    }
    if (typeof myBreakers.max_age === "number" && candidateAge > myBreakers.max_age) {
      continue;
    }
    if (typeof theirBreakers.min_age === "number" && myAge < theirBreakers.min_age) {
      continue;
    }
    if (typeof theirBreakers.max_age === "number" && myAge > theirBreakers.max_age) {
      continue;
    }

    // Mutual gender / interested-in check + same/nearby city check
    if (
      !doesInterestedInIncludeGender(me.looking_for, candidate.gender) ||
      !doesInterestedInIncludeGender(candidate.looking_for, me.gender)
    ) {
      continue;
    }
    if (!allowedCities.has(cityKey(candidate.city))) continue;

    // Privacy Shield: hide same company domain(s) or same college(s) (comma-separated)
    const sameCompany = listsOverlap(
      parseCommaList(me.company_domain),
      parseCommaList(candidate.company_domain)
    );
    const sameCollege = listsOverlap(
      parseCommaList(me.college_name),
      parseCommaList(candidate.college_name)
    );

    const hiddenByMyShield =
      (me.hide_same_company && sameCompany) ||
      (me.hide_same_college && sameCollege);
    const hiddenByTheirShield =
      (candidate.hide_same_company && sameCompany) ||
      (candidate.hide_same_college && sameCollege);

    if (hiddenByMyShield) {
      hiddenByShieldCount++;
      continue;
    }
    if (hiddenByTheirShield) {
      continue;
    }

    // Only consider matches with compatible relationship goals.
    if (!me.relationship_goal || !candidate.relationship_goal) continue;
    const goalDiff = relationshipGoalDistance(me, candidate);
    if (goalDiff >= 2) continue;

    eligible.push({ candidate, score: computeCompatibilityScore(me, candidate) });
  }

  const allocationParams = {
    p_viewer: me.id,
    p_day: today,
    p_cap: dailyCap,
    p_candidates: eligible.map(({ candidate, score }) => ({
      partner_id: candidate.id,
      score,
    })),
  };
  markTiming("candidate_filter");
  const allocate = () => adminClient.rpc("allocate_daily_picks", allocationParams);
  let allocation = await allocate();
  for (const delay of [50, 150]) {
    // A request can hold multiple pair locks. PostgreSQL rolls back a
    // deadlock victim, so the entire allocation can be retried.
    if (allocation.error?.code !== "40P01") break;
    await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * delay));
    allocation = await allocate();
  }
  if (allocation.error) throw new Error(allocation.error.message);
  markTiming("allocate");

  const todaysRows = ((allocation.data ?? []) as NonNullable<typeof existingMatches>).filter(isVisible);
  const todayIds = new Set(todaysRows.map((match) => match.id));
  const activeRows = (existingMatches ?? []).filter(isVisible);
  const allDisplayedMatchIds = [...new Set([...todayIds, ...activeRows.map((match) => match.id)])];
  const messagesByMatch = new Map<
    string,
    { sender_id: string; content: string }[]
  >();
  if (allDisplayedMatchIds.length > 0) {
    const { data: msgRows, error: messageError } = await adminClient
      .from("messages")
      .select("match_id, sender_id, content")
      .in("match_id", allDisplayedMatchIds);

    if (messageError) throw new Error(messageError.message);
    for (const row of msgRows ?? []) {
      const list = messagesByMatch.get(row.match_id) ?? [];
      list.push({ sender_id: row.sender_id, content: row.content });
      messagesByMatch.set(row.match_id, list);
    }
  }
  markTiming("messages");

  const earlierRows = activeRows.filter((match) =>
    !todayIds.has(match.id) &&
    (messagesByMatch.has(match.id) ||
      ["like", "save"].includes(match.action_state?.[me.id]) ||
      Boolean(match.closed_at ?? match.unmatched_at))
  );

  const locations = new Map<string, DeviceLocation>();
  if (me.share_approximate_distance && allDisplayedMatchIds.length) {
    const eligibleIds = new Set([me.id]);
    for (const match of [...todaysRows, ...earlierRows]) {
      const partnerId = match.user_a === me.id ? match.user_b : match.user_a;
      if (profileMap.get(partnerId)?.share_approximate_distance) eligibleIds.add(partnerId);
    }
    const { data, error } = await adminClient.from("approximate_locations")
      .select("user_id, latitude, longitude")
      .in("user_id", [...eligibleIds])
      .gte("captured_at", new Date(Date.now() - 86400000).toISOString());
    if (error) throw new Error(error.message);
    for (const row of data ?? []) locations.set(row.user_id, row);
  }

  const toMatchWithProfile = async (
    rows: typeof todaysRows
  ): Promise<MatchWithProfile[]> => {
    const items = await Promise.all(
      rows.map(async (m): Promise<MatchWithProfile | null> => {
        const partnerId = m.user_a === me.id ? m.user_b : m.user_a;
        const partner = profileMap.get(partnerId);
        if (!partner) return null;
        const actionMap =
          m.action_state && typeof m.action_state === "object"
            ? (m.action_state as Record<string, string>)
            : {};
        const rawAction = actionMap[me.id];
        const myAction: MatchUserAction =
          rawAction === "like" || rawAction === "pass" || rawAction === "save"
            ? rawAction
            : null;

        const safePartner = toSafePartnerProfile(partner);
        const moving = activeDestination(partner, today);
        if (moving) {
          const month = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" })
            .format(new Date(moving.date));
          safePartner.moving_label = `Moving to ${moving.city} in ${month}`;
        }
        const mine = locations.get(me.id);
        const theirs = locations.get(partnerId);
        if (mine && theirs) safePartner.distance_label = approximateDistanceLabel(mine, theirs);
        const matchMsgs = messagesByMatch.get(m.id) ?? [];
        const hasMessages = matchMsgs.length > 0;
        const closedAt = (m.closed_at ?? m.unmatched_at ?? null) as string | null;
        const closedBy = (m.closed_by ?? m.unmatched_by ?? null) as string | null;
        const unmatchedByPartner = Boolean(closedAt && closedBy !== me.id);

        // If partner uploaded a real photo, serve only the signed URL matching the current unblur level
        if (partner.photo_paths && typeof partner.photo_paths === "object") {
          const unblur = getUnblurStatus(matchMsgs);
          const levelPath =
            unblur.level === 3
              ? partner.photo_paths.full
              : unblur.level === 2
                ? partner.photo_paths.blur2
                : partner.photo_paths.blur1;

          if (isOwnedMediaPath(levelPath, partnerId) &&
              (unblur.level === 3 || levelPath.startsWith(`${partnerId}/photo-v2-`))) {
            const { data: signed } = await adminClient.storage
              .from(PROFILE_MEDIA_BUCKET)
              .createSignedUrl(levelPath, 3600);
            if (signed?.signedUrl) {
              safePartner.avatar_url = signed.signedUrl;
              safePartner.has_uploaded_photo = true;
            }
          }
        }

        if (isOwnedMediaPath(partner.voice_intro_path, partnerId)) {
          const { data: signedVoice } = await adminClient.storage
            .from(PROFILE_MEDIA_BUCKET)
            .createSignedUrl(partner.voice_intro_path, 3600);
          if (signedVoice?.signedUrl) {
            safePartner.voice_intro_url = signedVoice.signedUrl;
          }
        }

        const canSeeReasons = getEntitlements(
          me.plan,
          me.plan_expires_at
        ).matchReasons;
        const reasons = canSeeReasons
          ? computeCompatibilityBreakdown(me, partner)
          : null;

        return {
          matchId: m.id,
          compatibilityScore: m.compatibility_score,
          matchDate: todayIds.has(m.id) ? today : m.match_date,
          partner: safePartner,
          ...(reasons ? { breakdown: reasons } : {}),
          reasons,
          reasons_locked: !canSeeReasons,
          myAction,
          hasMessages,
          unmatchedByPartner,
          closedAt,
          closureReason: (m.closure_reason as string | null) ?? null,
        };
      })
    );

    return items
      .filter((item): item is MatchWithProfile => item !== null)
      .sort((a, b) => b.compatibilityScore - a.compatibilityScore);
  };

  const [todaysMatches, earlierMatches] = await Promise.all([
    toMatchWithProfile(todaysRows),
    toMatchWithProfile(earlierRows),
  ]);
  markTiming("render_data");

  return {
    todaysMatches,
    earlierMatches,
    hiddenByShieldCount,
  };
}
