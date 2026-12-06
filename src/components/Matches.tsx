"use client";

import { apiAction } from "@/lib/apiActions";
import { changeMatch } from "@/lib/matchActions";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  supabase,
  getRelationshipGoalLabel,
  type Profile,
} from "@/lib/supabase";
import { getClosureReasonMessage } from "@/lib/closureReasons";
import {
  getDisplayedAge,
  getProfileDetailChips,
} from "@/lib/profileOptions";
import type { VerifiedLocation } from "@/lib/location";
import type { MatchWithProfile } from "@/lib/matching";
import { getUnblurStatus, type UnblurStatus } from "@/lib/unblur";
import { getEffectivePlan, getEntitlements } from "@/lib/entitlements";
import WavePair from "@/components/WavePair";

interface MatchesProps {
  location: VerifiedLocation;
  onLocationRequired: () => void;
  profile: Profile;
  onEditProfile: () => void;
  onOpenChat: (match: MatchWithProfile) => void;
  onProfileUpdated: (updated: Profile) => void;
}

interface LastMessagePreview {
  content: string;
  isMine: boolean;
}

export default function Matches({
  location,
  onLocationRequired,
  profile,
  onEditProfile,
  onOpenChat,
  onProfileUpdated,
}: MatchesProps) {
  const [todaysMatches, setTodaysMatches] = useState<MatchWithProfile[]>([]);
  const [earlierMatches, setEarlierMatches] = useState<MatchWithProfile[]>([]);
  const [unblurByMatch, setUnblurByMatch] = useState<Record<string, UnblurStatus>>(
    {}
  );
  const [lastMessageByMatch, setLastMessageByMatch] = useState<
    Record<string, LastMessagePreview>
  >({});
  const [filterMode, setFilterMode] = useState<"all" | "inbox" | "like" | "save">("all");
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<{
    match: MatchWithProfile;
    source: "today" | "earlier";
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoRemainingRef = useRef<number>(6000);
  const undoStartedAtRef = useRef<number>(0);

  function clearUndoTimer() {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }

  function startUndoTimer(durationMs: number) {
    clearUndoTimer();
    undoStartedAtRef.current = Date.now();
    undoRemainingRef.current = durationMs;
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, durationMs);
  }

  function pauseUndoTimer() {
    if (!undoTimerRef.current) return;
    clearUndoTimer();
    const elapsed = Date.now() - undoStartedAtRef.current;
    undoRemainingRef.current = Math.max(500, undoRemainingRef.current - elapsed);
  }

  function resumeUndoTimer() {
    if (!undoToast || undoTimerRef.current) return;
    startUndoTimer(undoRemainingRef.current);
  }

  useEffect(() => {
    return () => clearUndoTimer();
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setError(null);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          throw new Error("No active session found. Sign in again.");
        }

        const res = await apiAction("allocateMatches", {
          method: "POST",
          body: JSON.stringify({ locationToken: location.token }),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const result = await res.json();
        if (!active) return;
        if (res.status === 403 && result.code === "LOCATION_REQUIRED") {
          onLocationRequired();
          return;
        }
        if (!res.ok) {
          throw new Error(result.error || "Failed to load matches.");
        }

        const todays = result.todaysMatches as MatchWithProfile[];
        const earlier = result.earlierMatches as MatchWithProfile[];
        const allMatchIds = [
          ...todays.map((m) => m.matchId),
          ...earlier.map((m) => m.matchId),
        ];

        const statusMap: Record<string, UnblurStatus> = {};
        const lastMsgMap: Record<string, LastMessagePreview> = {};
        if (allMatchIds.length > 0) {
          const { data: msgRows } = await supabase
            .from("messages")
            .select("match_id, sender_id, content, created_at")
            .in("match_id", allMatchIds)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true });

          for (const id of allMatchIds) {
            const matchMsgs = (msgRows ?? []).filter((m) => m.match_id === id);
            statusMap[id] = getUnblurStatus(matchMsgs);
            const latest = matchMsgs[matchMsgs.length - 1];
            if (latest) {
              lastMsgMap[id] = {
                content: latest.content,
                isMine: latest.sender_id === profile.id,
              };
            }
          }
        }

        if (!active) return;
        setTodaysMatches(todays);
        setEarlierMatches(earlier);
        setUnblurByMatch(statusMap);
        setLastMessageByMatch(lastMsgMap);
        setHiddenCount(result.hiddenByShieldCount);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load matches.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [profile, location, onLocationRequired, refreshVersion]);

  async function handleMatchAction(
    matchId: string,
    action: "like" | "pass" | "save" | "clear" | "dismiss_unmatched"
  ) {
    setActionNotice(null);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) return;

    const targetInToday = todaysMatches.find((m) => m.matchId === matchId);
    const targetInEarlier = earlierMatches.find((m) => m.matchId === matchId);
    const targetItem = targetInToday ?? targetInEarlier;

    const res = await changeMatch(matchId, action, session.access_token);
    const body = await res.json().catch(() => ({}));

    if (res.status === 409 && body.code === "PASS_HAS_MESSAGES") {
      // Refresh this match's state so it switches from Pass to Open chat
      const { data: msgRows } = await supabase
        .from("messages")
        .select("match_id, sender_id, content, created_at")
        .eq("match_id", matchId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });

      if (msgRows && msgRows.length > 0) {
        const latest = msgRows[msgRows.length - 1];
        setLastMessageByMatch((prev) => ({
          ...prev,
          [matchId]: {
            content: latest.content,
            isMine: latest.sender_id === profile.id,
          },
        }));
        setUnblurByMatch((prev) => ({
          ...prev,
          [matchId]: getUnblurStatus(msgRows),
        }));
      }

      const markHasMessages = (list: MatchWithProfile[]) =>
        list.map((m) =>
          m.matchId === matchId ? { ...m, hasMessages: true } : m
        );
      setTodaysMatches((prev) => markHasMessages(prev));
      setEarlierMatches((prev) => markHasMessages(prev));
      setActionNotice(
        body.error ||
          "You have a conversation with this person now. Open the chat to unmatch."
      );
      setRefreshVersion((version) => version + 1);
      return;
    }

    if (!res.ok) {
      setActionNotice(body.error || "Could not update match.");
      return;
    }

    if (action === "pass" && targetItem) {
      setTodaysMatches((prev) => prev.filter((m) => m.matchId !== matchId));
      setEarlierMatches((prev) => prev.filter((m) => m.matchId !== matchId));
      setUndoToast({
        match: targetItem,
        source: targetInToday ? "today" : "earlier",
      });
      startUndoTimer(6000);
      setRefreshVersion((version) => version + 1);
      return;
    }

    if (action === "dismiss_unmatched") {
      setTodaysMatches((prev) => prev.filter((m) => m.matchId !== matchId));
      setEarlierMatches((prev) => prev.filter((m) => m.matchId !== matchId));
      return;
    }

    const updateList = (list: MatchWithProfile[]) =>
      list.map((m) =>
        m.matchId === matchId
          ? { ...m, myAction: action === "clear" ? null : action }
          : m
      );

    setTodaysMatches((prev) => updateList(prev));
    setEarlierMatches((prev) => updateList(prev));
    setRefreshVersion((version) => version + 1);
  }

  async function handleUndoPass() {
    if (!undoToast) return;
    const { match, source } = undoToast;
    clearUndoTimer();
    setUndoToast(null);

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) return;

    const res = await changeMatch(match.matchId, "clear", session.access_token);

    if (res.ok) {
      setRefreshVersion((version) => version + 1);
      const restored: MatchWithProfile = { ...match, myAction: null };
      if (source === "today") {
        setTodaysMatches((prev) =>
          prev.some((m) => m.matchId === restored.matchId)
            ? prev
            : [restored, ...prev]
        );
      } else {
        setEarlierMatches((prev) =>
          prev.some((m) => m.matchId === restored.matchId)
            ? prev
            : [restored, ...prev]
        );
      }
    }
  }

  if (loading) {
    return (
      <div className="border-t border-dusk/15 py-8 text-left text-sm text-ink/80">
        Computing today&apos;s compatibility matches...
      </div>
    );
  }

  const allMatchesCombined = [...todaysMatches, ...earlierMatches];
  const likedCount = allMatchesCombined.filter((m) => m.myAction === "like").length;
  const savedCount = allMatchesCombined.filter((m) => m.myAction === "save").length;

  const inbox = allMatchesCombined.filter((match) => match.hasMessages || match.closedAt);
  const plan = getEffectivePlan(profile.plan, profile.plan_expires_at);
  const dailyCap = getEntitlements(profile.plan, profile.plan_expires_at).dailyMatches;
  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long",
  }).format(new Date());
  const availablePicks = todaysMatches
    .filter((match) => !match.myAction && !match.hasMessages && !match.closedAt)
    .slice(0, dailyCap);
  const visibleMatches = filterMode === "all"
    ? availablePicks
    : filterMode === "inbox"
      ? inbox
      : allMatchesCombined.filter((match) => match.myAction === filterMode);

  const heading = {
    all: "Today's curated picks",
    inbox: "Inbox",
    like: "Liked profiles",
    save: "Saved profiles",
  }[filterMode];

  const emptyMessage = {
    all: "You're caught up. Check back after midnight IST for your next picks.",
    inbox: "Your conversations will appear here.",
    like: "Profiles you like will appear here.",
    save: "Profiles you save will appear here.",
  }[filterMode];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {filterMode === "all" && (
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-teal">{todayLabel}</p>
          )}
          <h1 className="text-3xl font-bold tracking-tight text-dusk sm:text-4xl">{heading}</h1>
          {filterMode === "all" && (
            <p className="mt-2 text-sm text-ink/80">
              {visibleMatches.length} {visibleMatches.length === 1 ? "pick" : "picks"} to review.
              Daily picks refresh at midnight IST.
            </p>
          )}
        </div>
        {filterMode === "all" && (
          <span className="inline-flex items-center gap-2 rounded-full border border-dusk/15 bg-surface px-3 py-1.5 text-xs font-semibold text-dusk">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-marigold" />
            <span className="capitalize">{plan}</span> · {dailyCap} picks a day
          </span>
        )}
      </div>

      {/* Privacy Shield Status */}
      <div className="rounded-2xl border border-teal/30 bg-teal/10 px-5 py-4 text-sm text-ink">
        <p>
          <strong>Privacy Shield:</strong> {hiddenCount}{" "}
          {hiddenCount === 1 ? "profile" : "profiles"} hidden by your Privacy
          Shield
          {profile.hide_same_company && profile.company_domain
            ? ` (company: ${profile.company_domain})`
            : ""}
          {profile.hide_same_college && profile.college_name
            ? ` (college: ${profile.college_name})`
            : ""}
          .
        </p>
        <p className="mt-1 text-xs text-ink/75">
          Company and college affiliations are self-declared and cannot be
          independently verified.
        </p>
      </div>

      {plan !== "free" && (
        <div className="rounded-2xl border border-marigold/40 bg-marigold/15 px-5 py-2.5 text-sm text-ink">
          <strong className="capitalize">{plan} plan active</strong>
          {" · "}Daily match cap raised to {dailyCap}.
        </div>
      )}

      {/* Match views */}
      <div
        role="group"
        aria-label="Filter matches"
        className="flex flex-wrap gap-1 rounded-full bg-dusk/5 p-1 sm:w-fit"
      >
        {(
          [
            { key: "all", label: "Today" },
            { key: "inbox", label: `Inbox (${inbox.length})` },
            { key: "like", label: `Liked (${likedCount})` },
            { key: "save", label: `Saved (${savedCount})` },
          ] as const
        ).map((tab) => {
          const active = filterMode === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilterMode(tab.key)}
              className={`inline-flex min-h-[40px] items-center rounded-full border px-4 text-xs font-medium transition-colors ${
                active
                  ? "border-transparent bg-dusk text-fog"
                  : "border-transparent text-ink/80 hover:bg-dusk/10"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-marigold bg-marigold/20 p-4 text-sm text-ink"
        >
          {error} Refresh the page to try loading your matches again.
        </p>
      )}

      {actionNotice && (
        <p
          role="status"
          className="rounded border border-marigold bg-marigold/20 p-3.5 text-sm font-medium text-ink"
        >
          {actionNotice}
        </p>
      )}

      {visibleMatches.length === 0 ? (
        <div className="rounded-lg border border-dusk/20 bg-dusk/5 p-6 text-left">
          <p className="text-sm text-ink">{emptyMessage}</p>
          {filterMode === "all" && (
            <button
              type="button"
              onClick={onEditProfile}
              className="mt-4 inline-flex min-h-[44px] items-center rounded bg-dusk px-4 text-sm font-medium text-fog hover:bg-dusk/90"
            >
              Update profile preferences
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          {visibleMatches.map((item) => (
            <MatchRow
              key={item.matchId}
              item={item}
              unblur={unblurByMatch[item.matchId]}
              lastMessage={lastMessageByMatch[item.matchId]}
              onOpenChat={() => onOpenChat(item)}
              onAction={(action) => handleMatchAction(item.matchId, action)}
            />
          ))}
        </div>
      )}

      {getEffectivePlan(profile.plan, profile.plan_expires_at) === "free" &&
        filterMode === "all" && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-lg border border-marigold bg-marigold/15 p-5 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-dusk">
              Want more picks in Today?
            </p>
            <p className="text-sm text-ink/85">
              Plus offers up to 7 picks per day, and Pro offers up to 10.
            </p>
          </div>
          <Link
            href="/upgrade"
            className="inline-flex min-h-[44px] shrink-0 items-center rounded bg-dusk px-4 py-2 text-sm font-medium text-fog transition-colors hover:bg-dusk/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none"
          >
            Upgrade
          </Link>
        </div>
      )}

      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          onMouseEnter={pauseUndoTimer}
          onMouseLeave={resumeUndoTimer}
          onFocus={pauseUndoTimer}
          onBlur={resumeUndoTimer}
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg border border-teal bg-dusk px-4 py-2.5 text-sm text-fog shadow-lg"
        >
          <span>Passed.</span>
          <button
            type="button"
            onClick={handleUndoPass}
            className="inline-flex min-h-[44px] items-center rounded border border-teal px-3 text-xs font-semibold text-teal hover:bg-teal/15"
          >
            Undo
          </button>
        </div>
      )}
    </section>
  );
}

function MatchRow({
  item,
  unblur,
  lastMessage,
  onOpenChat,
  onAction,
}: {
  item: MatchWithProfile;
  unblur?: UnblurStatus;
  lastMessage?: LastMessagePreview;
  onOpenChat: () => void;
  onAction: (
    action: "like" | "pass" | "save" | "clear" | "dismiss_unmatched"
  ) => void;
}) {
  const { partner, compatibilityScore, breakdown } = item;
  const blurClass = unblur?.blurClass ?? "blur-xl";
  const level = unblur?.level ?? 1;
  const detailChips = getProfileDetailChips(partner.details);
  const [showPrompts, setShowPrompts] = useState(false);
  const [showAllChips, setShowAllChips] = useState(false);
  const visibleChips = showAllChips ? detailChips : detailChips.slice(0, 5);
  const hasMoreChips = detailChips.length > 5;

  return (
    <article className="maithri-glass-card maithri-enter grid gap-5 border border-dusk/15 bg-surface/95 p-4 shadow-sm sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(14rem,29%)] md:items-start">
      {/* Left: Avatar + Identity + Bio */}
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl sm:h-24 sm:w-24 border border-dusk/25 bg-dusk/10">
          <img
            src={partner.avatar_url || "/avatars/avatar-1.svg"}
            alt={`${partner.full_name} placeholder avatar`}
            className={`h-full w-full object-cover ${blurClass}`}
          />
          {level < 3 && (
            <span className="absolute inset-0 flex items-center justify-center bg-[#12122B]/65 text-xs font-semibold text-[#EEF0F6]">
              Level {level}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-lg font-bold tracking-tight text-dusk sm:text-xl">
              {partner.full_name}, {getDisplayedAge(partner)}
            </h3>
            <span className="text-sm text-ink/80">
              {partner.role_title || "Early-career graduate"} • {partner.city}{" "}
              • Batch {partner.batch}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {partner.moving_label && <span className="text-xs font-medium text-dusk">{partner.moving_label}</span>}
            {partner.distance_label && <span className="text-xs text-ink/80">{partner.distance_label}</span>}
            {item.unmatchedByPartner && (
              <span className="inline-block rounded border border-marigold bg-marigold/25 px-2 py-0.5 text-xs font-semibold text-ink">
                Unmatched
              </span>
            )}
            {getRelationshipGoalLabel(partner.relationship_goal) && (
              <span className="inline-block rounded-full border border-teal/50 bg-teal/15 px-2 py-0.5 text-xs font-medium text-ink">
                {getRelationshipGoalLabel(partner.relationship_goal)}
              </span>
            )}
          </div>

          {partner.bio_prompt && (
            <p className="mt-2 rounded-xl bg-dusk/5 px-3 py-2 font-serif text-sm italic leading-relaxed text-ink/90">
              &ldquo;{partner.bio_prompt}&rdquo;
            </p>
          )}

          {partner.voice_intro_url && (
            <div className="pt-1">
              <p className="mb-1 text-[11px] font-medium text-ink/75">
                Voice introduction
              </p>
              <audio
                controls
                preload="none"
                src={partner.voice_intro_url}
                className="h-9 w-full max-w-xs"
              />
            </div>
          )}

          {detailChips.length > 0 && (
            <div
              aria-label="Profile details and interests"
              className="flex flex-wrap items-center gap-1.5 pt-1"
            >
              {visibleChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-block rounded-full border border-dusk/25 bg-dusk/5 px-2.5 py-0.5 text-xs font-medium text-ink"
                >
                  {chip.label}
                </span>
              ))}
              {hasMoreChips && (
                <button
                  type="button"
                  onClick={() => setShowAllChips((prev) => !prev)}
                  className="inline-flex min-h-[32px] items-center rounded-full px-2 text-xs font-medium text-dusk underline decoration-teal underline-offset-4 hover:bg-dusk/5"
                >
                  {showAllChips
                    ? "Show fewer"
                    : `+${detailChips.length - 5} more`}
                </button>
              )}
            </div>
          )}

          {Array.isArray(partner.prompts) && partner.prompts.length > 0 && (
            <div className="pt-1.5">
              <button
                type="button"
                aria-expanded={showPrompts}
                onClick={() => setShowPrompts((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center rounded-full border border-dusk/20 bg-fog px-3 text-xs font-medium text-dusk hover:bg-dusk/5"
              >
                {showPrompts
                  ? "Hide prompts"
                  : `Read ${partner.prompts.length} prompts`}
              </button>

              {showPrompts && (
                <div className="mt-2 space-y-2">
                  {partner.prompts.map((prompt) => (
                    <div
                      key={prompt.key}
                      className="rounded border border-dusk/15 bg-dusk/5 px-3 py-2"
                    >
                      <p className="text-xs font-semibold text-dusk">
                        {prompt.key}
                      </p>
                      <p className="mt-0.5 font-serif text-sm leading-relaxed text-ink/90">
                        {prompt.answer}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {lastMessage && (
            <div className="flex flex-wrap items-center gap-2 rounded border border-dusk/15 bg-dusk/5 px-3 py-1.5 text-xs">
              {!lastMessage.isMine && (
                <span className="shrink-0 rounded bg-teal/20 px-1.5 py-0.5 font-semibold text-dusk">
                  Your turn to reply
                </span>
              )}
              <p className="min-w-0 flex-1 truncate text-ink/85">
                <strong className="font-medium text-dusk">
                  {lastMessage.isMine ? "You" : partner.full_name.split(/\s+/)[0]}:
                </strong>{" "}
                {lastMessage.content}
              </p>
            </div>
          )}

          <p className="text-xs text-ink/70">
            {unblur?.label ?? "Level 1 (Blurred)"}
          </p>
        </div>
      </div>

      {/* Right: WavePair + breakdown + Open chat / Pass / Remove action */}
      <div className="flex min-w-0 flex-col gap-3 border-t border-dusk/10 pt-4 md:border-t-0 md:pt-0">
        <WavePair
          score={compatibilityScore}
          breakdown={item.reasons ?? breakdown}
          reasonsLocked={item.reasons_locked}
          showDisclaimer
        />

        {item.unmatchedByPartner ? (
          <div className="space-y-2">
            <div className="rounded border border-marigold/60 bg-marigold/15 p-3 text-xs leading-relaxed text-ink">
              <p className="font-semibold text-dusk">This match has ended.</p>
              {getClosureReasonMessage(item.closureReason) && (
                <p className="mt-1 font-serif">
                  &ldquo;{getClosureReasonMessage(item.closureReason)}&rdquo;
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onOpenChat}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-dusk px-4 py-2 text-sm font-medium text-fog hover:bg-dusk/90"
              >
                Open chat (read-only)
              </button>
              <button
                type="button"
                onClick={() => onAction("dismiss_unmatched")}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-dusk/30 bg-fog px-4 py-2 text-xs font-medium text-dusk hover:bg-dusk/10"
              >
                Remove from my list
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: Like (icon), Save (icon), Pass (text, only when no messages exist) */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={item.myAction === "like" ? "Unlike" : "Like"}
                title={item.myAction === "like" ? "Liked" : "Like"}
                aria-pressed={item.myAction === "like"}
                onClick={() =>
                  onAction(item.myAction === "like" ? "clear" : "like")
                }
                className={`inline-flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none ${
                  item.myAction === "like"
                    ? "border-teal bg-teal/20 text-dusk"
                    : "border-dusk/25 bg-fog text-ink hover:bg-dusk/5"
                }`}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill={item.myAction === "like" ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
              </button>

              <button
                type="button"
                aria-label={
                  item.myAction === "save" ? "Remove saved" : "Save"
                }
                title={item.myAction === "save" ? "Saved" : "Save"}
                aria-pressed={item.myAction === "save"}
                onClick={() =>
                  onAction(item.myAction === "save" ? "clear" : "save")
                }
                className={`inline-flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none ${
                  item.myAction === "save"
                    ? "border-marigold bg-marigold/25 text-ink"
                    : "border-dusk/25 bg-fog text-ink hover:bg-dusk/5"
                }`}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill={item.myAction === "save" ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                </svg>
              </button>

              {!item.hasMessages && (
                <button
                  type="button"
                  onClick={() => onAction("pass")}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-dusk/25 bg-fog px-3 text-sm font-medium text-ink transition-colors hover:bg-marigold/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none"
                >
                  Pass
                </button>
              )}
            </div>

            {/* Row 2: Full-width primary Open chat */}
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full bg-dusk px-4 py-2 text-sm font-medium text-fog transition-colors hover:bg-dusk/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
              Open chat
            </button>

            {item.hasMessages && (
              <p className="text-[11px] leading-snug text-ink/70">
                To end this match, open the chat and choose Unmatch.
              </p>
            )}
          </>
        )}
      </div>
    </article>
  );
}
