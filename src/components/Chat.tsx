"use client";

import { useEffect, useState } from "react";
import {
  supabase,
  getRelationshipGoalLabel,
  type Profile,
  type SafePartnerProfile,
} from "@/lib/supabase";
import { getDisplayedAge } from "@/lib/profileOptions";
import { countWords, getUnblurStatus } from "@/lib/unblur";
import type { CompatibilityBreakdown } from "@/lib/matching";
import {
  getClosureReasonMessage,
  type ClosureReasonKey,
} from "@/lib/closureReasons";
import WavePair from "@/components/WavePair";
import UnmatchDialog from "@/components/UnmatchDialog";
import UpgradeCallDialog from "@/components/UpgradeCallDialog";
import CallPanel from "@/components/CallPanel";
import { canStartCall, getRequiredPlanForCall } from "@/lib/entitlements";

interface MessageRow {
  id: string;
  match_id: string;
  sender_id: string;
  content: string;
  reply_to_prompt_key: string | null;
  read_at?: string | null;
  created_at: string;
}

interface CallHistoryRow {
  id: string;
  caller_id: string;
  call_type: "audio" | "video";
  status: "missed" | "declined" | "ended";
  created_at: string;
  started_at: string | null;
}

function getCallHistoryLabel(call: CallHistoryRow, userId: string) {
  const type = call.call_type === "audio" ? "voice call" : "video call";
  const outgoing = call.caller_id === userId;
  if (call.status === "missed") {
    return outgoing ? `Unanswered ${type}` : `Missed ${type}`;
  }
  if (call.status === "declined") return `Declined ${type}`;
  if (!call.started_at) return `Cancelled ${type}`;
  return outgoing ? `Outgoing ${type} ended` : `Incoming ${type} ended`;
}

interface DatePlanRow {
  id: string;
  match_id: string;
  created_by: string;
  place_name: string;
  plan_time: string;
  share_token: string;
  expires_at: string;
  created_at: string;
}

function generateShareToken(): string {
  const bytes = new Uint8Array(20);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface ChatProps {
  currentUser: Profile;
  matchId: string;
  partner: SafePartnerProfile;
  compatibilityScore: number;
  breakdown?: CompatibilityBreakdown | null;
  unmatchedByPartner?: boolean;
  closureReason?: string | null;
  onBack: () => void;
  onBlocked: () => void;
}

const REPORT_REASONS = [
  "Inappropriate or disrespectful messages",
  "Suspected fake or spam profile",
  "Harassment or safety concern",
  "Other / prefer not to match",
];

const VENUE_SUGGESTIONS: Record<string, string[]> = {
  Bengaluru: [
    "Third Wave Coffee, Indiranagar",
    "Cubbon Park morning walk",
    "Champaca Bookstore, Vasanth Nagar",
  ],
  Hyderabad: [
    "Roastery Coffee House, Banjara Hills",
    "KBR Park walking trail",
    "Lamakaan Cafe, Banjara Hills",
  ],
  Pune: [
    "Third Wave Coffee, Koregaon Park",
    "Pagdandi Bookstore Cafe, Baner",
    "Vetal Tekdi morning walk",
  ],
  Mumbai: [
    "Subko Coffee, Bandra",
    "Kala Ghoda Cafe, Fort",
    "Marine Drive evening walk",
  ],
  Chennai: [
    "Amethyst Cafe, Royapettah",
    "Beach walk at Besant Nagar",
    "Writer's Cafe, Gopalapuram",
  ],
  NCR: [
    "Blue Tokai, Khan Market",
    "Lodhi Garden morning walk",
    "Kunzum Travel Cafe, Hauz Khas",
  ],
};

function detectSensitiveInfo(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/(?:\+?91[\s-]?)?[6-9]\d{9}\b/.test(trimmed) || /\b\d{10,12}\b/.test(trimmed)) {
    return "Looks like a phone or account number.";
  }
  if (/\b[\w.+-]+@(?:upi|okicici|okhdfcbank|okaxis|oksbi|ybl|ibl|axl|paytm)\b/i.test(trimmed)) {
    return "Looks like a UPI ID.";
  }
  if (/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/.test(trimmed)) {
    return "Looks like an email address.";
  }
  if (/\b(?:upi pin|bank account|ifsc|cvv|otp|send money|transfer money)\b/i.test(trimmed)) {
    return "Mentions financial or verification details.";
  }
  return null;
}

function buildIcebreakers(
  sharedInterests: string[],
  partnerFirstName: string,
  partnerCity: string
): string[] {
  const starters: string[] = [];
  if (sharedInterests.length > 0) {
    starters.push(
      `Hey ${partnerFirstName}, I also enjoy ${sharedInterests[0]} — what got you into it?`
    );
  }
  if (sharedInterests.length > 1) {
    starters.push(
      `Saw we both like ${sharedInterests[1]}! Any favourite spot or recent pick?`
    );
  }
  starters.push(
    `Your answer caught my eye — what does a good weekend in ${partnerCity} look like for you?`
  );
  return starters.slice(0, 3);
}

export default function Chat({
  currentUser,
  matchId,
  partner,
  compatibilityScore,
  breakdown,
  unmatchedByPartner = false,
  closureReason = null,
  onBack,
  onBlocked,
}: ChatProps) {
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [callHistory, setCallHistory] = useState<{
    matchId: string;
    rows: CallHistoryRow[];
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showReportBox, setShowReportBox] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [blocking, setBlocking] = useState(false);
  const [showUnmatchDialog, setShowUnmatchDialog] = useState(false);
  const [unmatching, setUnmatching] = useState(false);
  const [unmatchError, setUnmatchError] = useState<string | null>(null);
  const [passing, setPassing] = useState(false);
  const [isClosedByPartner, setIsClosedByPartner] =
    useState(unmatchedByPartner);
  const [liveClosureReason, setLiveClosureReason] = useState<string | null>(
    closureReason
  );
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [selectedPromptKey, setSelectedPromptKey] = useState<string>("");

  const [datePlan, setDatePlan] = useState<DatePlanRow | null>(null);
  const [placeName, setPlaceName] = useState("");
  const [planTime, setPlanTime] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [planMessage, setPlanMessage] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [callStartRequest, setCallStartRequest] = useState<{
    callType: "audio" | "video";
    seq: number;
  } | null>(null);
  const [callInlineNotice, setCallInlineNotice] = useState<string | null>(null);
  const [upgradeDialogPlan, setUpgradeDialogPlan] = useState<
    "plus" | "pro" | null
  >(null);

  function handleCallButtonClick(callType: "audio" | "video") {
    setCallInlineNotice(null);
    if (
      !canStartCall(
        currentUser.plan,
        callType,
        currentUser.plan_expires_at
      )
    ) {
      setUpgradeDialogPlan(getRequiredPlanForCall(callType));
      return;
    }
    if (callType === "audio" && unblur.level < 2) {
      setCallInlineNotice("Keep chatting to unlock voice calls");
      return;
    }
    if (callType === "video" && unblur.level < 3) {
      setCallInlineNotice("Keep chatting to unlock video calls");
      return;
    }
    setCallStartRequest((prev) => ({ callType, seq: (prev?.seq ?? 0) + 1 }));
  }

  async function fetchMessages() {
    const [{ data, error: fetchErr }, { data: planData }] = await Promise.all([
      supabase
        .from("messages")
        .select("*")
        .eq("match_id", matchId)
        .order("created_at", { ascending: true }),
      supabase
        .from("date_plans")
        .select("*")
        .eq("match_id", matchId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (fetchErr) {
      setError(`${fetchErr.message} Click Refresh messages to try again.`);
    } else if (data) {
      const rows = data as MessageRow[];
      setMessages(rows);

      const unreadPartnerIds = rows
        .filter((m) => m.sender_id !== currentUser.id && !m.read_at)
        .map((m) => m.id);
      if (unreadPartnerIds.length > 0) {
        const nowIso = new Date().toISOString();
        supabase
          .from("messages")
          .update({ read_at: nowIso })
          .in("id", unreadPartnerIds)
          .then(() => {});
      }
    }
    setDatePlan((planData as DatePlanRow) ?? null);
    setLoading(false);
  }

  useEffect(() => {
    let disposed = false;
    let historyRequest = 0;

    async function fetchCallHistory() {
      const request = ++historyRequest;
      const { data, error: historyError } = await supabase
        .from("calls")
        .select("id, caller_id, call_type, status, created_at, started_at")
        .eq("match_id", matchId)
        .in("status", ["missed", "declined", "ended"])
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(100);
      if (!disposed && request === historyRequest && !historyError) {
        setCallHistory({ matchId, rows: data as CallHistoryRow[] });
      }
    }

    function refreshConversation() {
      void fetchMessages();
      void fetchCallHistory();
    }

    refreshConversation();

    // Live Supabase Realtime subscription for instant new messages & read receipts
    const channel = supabase
      .channel(`chat-${matchId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          const incoming = payload.new as MessageRow;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
          if (incoming.sender_id !== currentUser.id && !incoming.read_at) {
            supabase
              .from("messages")
              .update({ read_at: new Date().toISOString() })
              .eq("id", incoming.id)
              .then(() => {});
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          const updated = payload.new as MessageRow;
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "matches",
          filter: `id=eq.${matchId}`,
        },
        (payload) => {
          const updatedMatch = payload.new as {
            closed_at?: string | null;
            closed_by?: string | null;
            closure_reason?: string | null;
          };
          if (
            updatedMatch.closed_at &&
            updatedMatch.closed_by &&
            updatedMatch.closed_by !== currentUser.id
          ) {
            setIsClosedByPartner(true);
            setLiveClosureReason(updatedMatch.closure_reason ?? null);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "calls",
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          if (["missed", "declined", "ended"].includes(payload.new.status)) {
            void fetchCallHistory();
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void fetchCallHistory();
      });

    // Fallback poll every 15s in case Realtime replication is not enabled
    const interval = setInterval(refreshConversation, 15000);
    return () => {
      disposed = true;
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);

  const timeline = [
    ...messages.map((message) => ({ kind: "message" as const, row: message })),
    ...(callHistory?.matchId === matchId ? callHistory.rows : [])
      .map((call) => ({ kind: "call" as const, row: call })),
  ].sort((a, b) => Date.parse(a.row.created_at) - Date.parse(b.row.created_at));
  const lastOwnMessage = messages.filter((message) => message.sender_id === currentUser.id).pop();
  const unblur = getUnblurStatus(messages);
  const wordCount = countWords(draft);
  const partnerPrompts = Array.isArray(partner.prompts) ? partner.prompts : [];
  const partnerInterests = Array.isArray(partner.details?.interests)
    ? partner.details.interests.filter(
        (item): item is string => typeof item === "string" && item.trim() !== ""
      )
    : [];
  const myInterests = new Set(
    Array.isArray(currentUser.details?.interests)
      ? currentUser.details.interests
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.toLowerCase())
      : []
  );
  const partnerFirstName = partner.full_name.split(/\s+/)[0] || partner.full_name;
  const sharedInterests =
    breakdown?.sharedInterests ??
    partnerInterests.filter((item) => myInterests.has(item.toLowerCase()));
  const icebreakers = buildIcebreakers(
    sharedInterests,
    partnerFirstName,
    partner.city
  );
  const sensitiveWarning = detectSensitiveInfo(draft);
  const myPrompts = Array.isArray(currentUser.prompts)
    ? currentUser.prompts
    : [];
  const isFirstMessage = !loading && messages.length === 0;

  function findPromptAnswer(key: string, senderId: string): string | null {
    // If I sent the message, I replied to partner's prompt; if partner sent it, they replied to mine.
    const pool = senderId === currentUser.id ? partnerPrompts : myPrompts;
    return (
      pool.find((p) => p.key === key)?.answer ??
      partnerPrompts.find((p) => p.key === key)?.answer ??
      myPrompts.find((p) => p.key === key)?.answer ??
      null
    );
  }

  function updateDraft(value: string) {
    setDraft(value);
    setError((current) => current?.startsWith("Write at least 4 words") ? null : current);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    // Enforced in the UI only: the first message in a match must reply to a partner prompt.
    if (isFirstMessage && partnerPrompts.length > 0 && !selectedPromptKey) {
      setError(
        "Pick one of your match's prompts below before sending your first message."
      );
      return;
    }

    if (wordCount < 4) {
      setError(
        `Write at least 4 words so your message goes beyond a one-word opener (currently ${wordCount}/4 words).`
      );
      return;
    }

    setSending(true);
    const { data, error: sendErr } = await supabase
      .from("messages")
      .insert({
        match_id: matchId,
        sender_id: currentUser.id,
        content: draft.trim(),
        reply_to_prompt_key:
          isFirstMessage && selectedPromptKey ? selectedPromptKey : null,
      })
      .select("*")
      .single();

    setSending(false);

    if (sendErr) {
      setError(`${sendErr.message} Check your message and try sending again.`);
      return;
    }

    setMessages((prev) => [...prev, data as MessageRow]);
    setDraft("");
    setSelectedPromptKey("");
  }

  async function handleReportAndBlock() {
    setError(null);
    setBlocking(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      setBlocking(false);
      setError("Sign in again before blocking.");
      return;
    }

    const res = await fetch("/api/block", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        reportedId: partner.id,
        reason: reportReason,
        matchId,
      }),
    });

    const body = await res.json().catch(() => ({}));
    setBlocking(false);

    if (!res.ok) {
      setError(`${body.error || "Could not block user."} Please try blocking again.`);
      return;
    }

    onBlocked();
  }

  async function handleUnmatch(reason: ClosureReasonKey) {
    setUnmatchError(null);
    setUnmatching(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      setUnmatchError("No active session found. Sign in again and retry.");
      setUnmatching(false);
      return;
    }

    const res = await fetch("/api/match-action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ matchId, action: "unmatch", reason }),
    });

    const body = await res.json().catch(() => ({}));
    setUnmatching(false);

    if (!res.ok) {
      setUnmatchError(body.error || "Could not unmatch. Please try again.");
      return;
    }

    setShowUnmatchDialog(false);
    onBlocked();
  }

  async function handlePassInChat() {
    setError(null);
    setPassing(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      setError("No active session found. Sign in again and retry.");
      setPassing(false);
      return;
    }

    const res = await fetch("/api/match-action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ matchId, action: "pass" }),
    });

    const body = await res.json().catch(() => ({}));
    setPassing(false);

    if (res.status === 409 && body.code === "PASS_HAS_MESSAGES") {
      await fetchMessages();
      setError(
        body.error ||
          "You have a conversation with this person now. Open the chat to unmatch."
      );
      return;
    }

    if (!res.ok) {
      setError(body.error || "Could not pass. Please try again.");
      return;
    }

    onBlocked();
  }

  async function handleDismissUnmatched() {
    setError(null);
    setUnmatching(true);

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      setError("No active session found. Sign in again and retry.");
      setUnmatching(false);
      return;
    }

    const res = await fetch("/api/match-action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ matchId, action: "dismiss_unmatched" }),
    });

    const body = await res.json().catch(() => ({}));
    setUnmatching(false);

    if (!res.ok) {
      setError(body.error || "Could not remove match. Please try again.");
      return;
    }

    onBlocked();
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    setPlanError(null);
    setPlanMessage(null);

    const trimmedPlace = placeName.trim();
    if (!trimmedPlace) {
      setPlanError("Enter a public place name before creating a meetup plan.");
      return;
    }
    const parsedTime = new Date(planTime);
    if (!planTime || Number.isNaN(parsedTime.getTime())) {
      setPlanError("Choose a valid date and time for your meetup.");
      return;
    }

    const expiresAt = new Date(
      parsedTime.getTime() + 24 * 60 * 60 * 1000
    ).toISOString();

    setSavingPlan(true);
    const { data, error: insertErr } = await supabase
      .from("date_plans")
      .insert({
        match_id: matchId,
        created_by: currentUser.id,
        place_name: trimmedPlace,
        plan_time: parsedTime.toISOString(),
        share_token: generateShareToken(),
        expires_at: expiresAt,
      })
      .select("*")
      .single();
    setSavingPlan(false);

    if (insertErr) {
      setPlanError(
        `${insertErr.message} Make sure you have exchanged 3+ valid messages from both sides.`
      );
      return;
    }

    setDatePlan(data as DatePlanRow);
    setPlaceName("");
    setPlanTime("");
    setPlanMessage("Meetup plan created. Copy the link below to share with a friend.");
  }

  async function handleCopyPlanLink() {
    if (!datePlan) return;
    setPlanError(null);
    const shareUrl = `${window.location.origin}/plan/${datePlan.share_token}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setPlanMessage("Link copied to clipboard.");
    } catch {
      setPlanMessage(`Copy this link: ${shareUrl}`);
    }
  }

  async function handleDeletePlan() {
    if (!datePlan) return;
    setPlanError(null);
    setPlanMessage(null);
    setDeletingPlan(true);

    const { error: delErr } = await supabase
      .from("date_plans")
      .delete()
      .eq("id", datePlan.id);

    setDeletingPlan(false);

    if (delErr) {
      setPlanError(`${delErr.message} Please try deleting the plan again.`);
      return;
    }

    setDatePlan(null);
    setPlanMessage("Meetup plan deleted.");
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dusk/15 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-dusk">
            Conversation with {partner.full_name}
          </h1>
          <p className="mt-0.5 text-sm text-ink/75">
            Four or more words per message unlock photos over three exchanges.
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center rounded border border-dusk/25 bg-fog px-4 text-sm font-medium text-dusk hover:bg-dusk/10"
        >
          Back to matches
        </button>
      </div>

      {/* Desktop: 2 columns (conversation left, partner panel right). Mobile: partner panel collapsed above messages */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Partner Panel (Right on desktop, collapsed above messages on mobile) */}
        <aside className="maithri-enter order-1 rounded-[20px] border border-dusk/20 bg-fog/85 p-4 backdrop-blur-sm lg:order-2 lg:col-span-5 lg:p-5">
          {/* Mobile collapsed summary bar */}
          <div className="flex items-center justify-between gap-3 lg:hidden">
            <div className="flex min-w-0 items-center gap-3">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-dusk/20 bg-dusk/10">
                <img
                  src={partner.avatar_url || "/avatars/avatar-1.svg"}
                  alt={`${partner.full_name} placeholder avatar`}
                  className={`h-full w-full object-cover transition-[filter] duration-1000 ease-out ${unblur.blurClass}`}
                />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-dusk">
                  {partner.full_name}, {getDisplayedAge(partner)}
                </p>
                <p className="truncate text-xs text-ink/75">{unblur.label}</p>
              </div>
            </div>
            <button
              type="button"
              aria-expanded={mobilePanelOpen}
              aria-controls="chat-partner-details"
              onClick={() => setMobilePanelOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded border border-dusk/25 px-3 text-xs font-medium text-dusk"
            >
              {mobilePanelOpen ? "Hide details" : "Partner details"}
            </button>
          </div>

          {/* Full partner details (always shown on lg+, toggled on mobile) */}
          <div
            id="chat-partner-details"
            className={`${
              mobilePanelOpen ? "mt-4 block border-t border-dusk/15 pt-4" : "hidden"
            } space-y-5 lg:mt-0 lg:block lg:border-t-0 lg:pt-0`}
          >
            <div className="flex items-start gap-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-dusk/25 bg-dusk/10">
                <img
                  src={partner.avatar_url || "/avatars/avatar-1.svg"}
                  alt={`${partner.full_name} placeholder avatar`}
                  className={`h-full w-full object-cover transition-[filter] duration-1000 ease-out ${unblur.blurClass}`}
                />
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-lg font-semibold text-dusk">
                  {partner.full_name}, {getDisplayedAge(partner)}
                </h2>
                <p className="text-sm text-ink/80">
                  {partner.role_title || "Graduate"} • {partner.city} • Batch{" "}
                  {partner.batch}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <span className="inline-block rounded border border-marigold bg-marigold/20 px-2 py-0.5 text-xs font-medium text-ink">
                    Simulated eLitmus verification (prototype)
                  </span>
                  {getRelationshipGoalLabel(partner.relationship_goal) && (
                    <span className="inline-block rounded border border-teal/50 bg-teal/15 px-2 py-0.5 text-xs font-medium text-ink">
                      {getRelationshipGoalLabel(partner.relationship_goal)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {partnerInterests.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-dusk">Interests</h3>
                <div
                  aria-label="Partner interests"
                  className="flex flex-wrap gap-1.5"
                >
                  {partnerInterests.map((interest) => (
                    <span
                      key={interest}
                      className="inline-block rounded-full border border-dusk/25 bg-dusk/5 px-2.5 py-0.5 text-xs font-medium text-ink"
                    >
                      {interest}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="border-y border-dusk/15 py-3">
              <WavePair score={compatibilityScore} />
            </div>

            {/* Unblur status */}
            <div className="space-y-2 rounded border border-dusk/15 bg-dusk/5 p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-dusk">{unblur.label}</span>
                <span className="shrink-0 text-ink/75">
                  {Math.min(unblur.validCount, 3)}/3 messages
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div
                  className={`h-2 rounded ${
                    unblur.level >= 1 ? "bg-teal" : "bg-dusk/15"
                  }`}
                />
                <div
                  className={`h-2 rounded ${
                    unblur.level >= 2 ? "bg-teal" : "bg-dusk/15"
                  }`}
                />
                <div
                  className={`h-2 rounded ${
                    unblur.level >= 3 ? "bg-marigold" : "bg-dusk/15"
                  }`}
                />
              </div>
              <ul className="space-y-0.5 pt-1 text-[11px] text-ink/75">
                <li>Level 1: Blurred until both write 4+ words</li>
                <li>Level 2: Partially unblurred after both write</li>
                <li>Level 3: Unblurred at 3+ valid messages total</li>
              </ul>
            </div>

            {/* Voice / Video Call (Voice at Level 2+, Video at Level 3) */}
            <CallPanel
              matchId={matchId}
              currentUserId={currentUser.id}
              partnerFirstName={partnerFirstName}
              isClosed={isClosedByPartner}
              startRequest={callStartRequest}
              onUpgradeRequired={(plan) => setUpgradeDialogPlan(plan)}
              onNotUnlockedYet={(requiredLevel) =>
                setCallInlineNotice(
                  requiredLevel === 3
                    ? "Keep chatting to unlock video calls"
                    : "Keep chatting to unlock voice calls"
                )
              }
            />

            {/* Plan a meetup (Available only at unblur Level 3) */}
            <div className="space-y-3 rounded-lg border border-dusk/20 bg-dusk/5 p-4">
              <div>
                <h3 className="text-sm font-semibold text-dusk">
                  Plan a meetup
                </h3>
                <p className="mt-0.5 text-xs font-medium text-ink/80">
                  Meet in a public place.
                </p>
              </div>

              {unblur.level < 3 ? (
                <p className="text-xs leading-relaxed text-ink/75">
                  Unlocks at Level 3 after at least 3 meaningful messages from
                  both sides.
                </p>
              ) : datePlan ? (
                <div className="space-y-3 rounded border border-dusk/15 bg-fog p-3.5 text-xs text-ink">
                  <div>
                    <p className="font-semibold text-dusk">
                      {datePlan.place_name}
                    </p>
                    <p className="mt-0.5 text-ink/80">
                      {new Date(datePlan.plan_time).toLocaleString()}
                    </p>
                    <p className="mt-1 text-ink/70">
                      Link expires{" "}
                      {new Date(datePlan.expires_at).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPlanLink}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded bg-dusk px-3 text-xs font-medium text-fog hover:bg-dusk/90"
                    >
                      Copy link for a friend
                    </button>
                    <a
                      href={`/plan/${datePlan.share_token}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-dusk/25 bg-fog px-3 text-xs font-medium text-dusk hover:bg-dusk/10"
                    >
                      Preview shared link
                    </a>
                    <button
                      type="button"
                      disabled={deletingPlan}
                      onClick={handleDeletePlan}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-marigold bg-marigold/20 px-3 text-xs font-medium text-ink disabled:opacity-50"
                    >
                      {deletingPlan ? "Deleting plan..." : "Delete plan"}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreatePlan} className="space-y-3">
                  <div>
                    <p className="mb-1.5 text-[11px] font-medium text-ink/75">
                      Public venue ideas in {partner.city}
                    </p>
                    <div className="mb-2.5 flex flex-wrap gap-1.5">
                      {(
                        VENUE_SUGGESTIONS[partner.city] ?? [
                          `Popular cafe in ${partner.city}`,
                          `Public bookstore or park in ${partner.city}`,
                        ]
                      ).map((idea) => (
                        <button
                          key={idea}
                          type="button"
                          onClick={() => setPlaceName(idea)}
                          className="rounded-full border border-dusk/25 bg-fog px-2.5 py-1 text-[11px] text-ink hover:border-teal hover:bg-teal/10"
                        >
                          {idea}
                        </button>
                      ))}
                    </div>

                    <label
                      htmlFor="plan-place"
                      className="block text-xs font-medium text-ink"
                    >
                      Place name
                    </label>
                    <input
                      id="plan-place"
                      type="text"
                      required
                      value={placeName}
                      onChange={(e) => setPlaceName(e.target.value)}
                      placeholder="e.g. Third Wave Coffee, Indiranagar"
                      className="mt-1 min-h-[44px] w-full rounded border border-dusk/30 bg-fog px-3 py-2 text-xs text-ink placeholder:text-ink/50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="plan-time"
                      className="block text-xs font-medium text-ink"
                    >
                      Date and time
                    </label>
                    <input
                      id="plan-time"
                      type="datetime-local"
                      required
                      value={planTime}
                      onChange={(e) => setPlanTime(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded border border-dusk/30 bg-fog px-3 py-2 text-xs text-ink"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingPlan}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded bg-dusk px-4 text-xs font-medium text-fog hover:bg-dusk/90 disabled:opacity-50"
                  >
                    {savingPlan ? "Creating plan..." : "Create meetup plan"}
                  </button>
                </form>
              )}

              {planMessage && (
                <p className="rounded border border-teal bg-teal/15 p-2.5 text-xs font-medium text-ink">
                  {planMessage}
                </p>
              )}
              {planError && (
                <p
                  role="alert"
                  className="rounded border border-marigold bg-marigold/20 p-2.5 text-xs font-medium text-ink"
                >
                  {planError}
                </p>
              )}
            </div>

            {/* Pass (0 messages) / Unmatch (has messages) / Remove (closed) & Report / Block */}
            <div className="space-y-2.5 pt-1">
              {isClosedByPartner ? (
                <div className="space-y-2 rounded-lg border border-marigold/60 bg-marigold/15 p-3.5 text-xs text-ink">
                  <span className="inline-block rounded border border-marigold bg-marigold/25 px-2 py-0.5 text-[11px] font-semibold text-ink">
                    Unmatched
                  </span>
                  <p className="font-semibold text-dusk">
                    This match has ended.
                  </p>
                  {getClosureReasonMessage(liveClosureReason) && (
                    <p className="font-serif leading-relaxed">
                      &ldquo;{getClosureReasonMessage(liveClosureReason)}&rdquo;
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={unmatching}
                    onClick={handleDismissUnmatched}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-dusk/30 bg-fog px-4 text-xs font-medium text-dusk hover:bg-dusk/10 disabled:opacity-50"
                  >
                    {unmatching ? "Removing..." : "Remove from my list"}
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <button
                  type="button"
                  disabled={passing}
                  onClick={handlePassInChat}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-dusk/25 bg-fog px-4 text-sm font-medium text-dusk hover:bg-marigold/15 disabled:opacity-50"
                >
                  {passing ? "Passing..." : "Pass"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setUnmatchError(null);
                    setShowUnmatchDialog(true);
                    setShowReportBox(false);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-dusk/25 bg-fog px-4 text-sm font-medium text-dusk hover:bg-dusk/10"
                >
                  Unmatch
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowReportBox(!showReportBox);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded border border-dusk/25 bg-fog px-4 text-sm font-medium text-dusk hover:bg-marigold/20"
              >
                {showReportBox ? "Close report options" : "Report and block"}
              </button>

              {showReportBox && (
                <div className="space-y-3 rounded-lg border border-marigold bg-marigold/15 p-4 text-xs text-ink">
                  <p className="text-sm font-semibold text-dusk">
                    Report and block {partner.full_name}
                  </p>
                  <p className="leading-relaxed text-ink/85">
                    Blocking immediately removes this match and hides this
                    person from your future matches.
                  </p>
                  <div>
                    <label
                      htmlFor="chat-report-reason"
                      className="block text-xs font-medium text-ink"
                    >
                      Reason
                    </label>
                    <select
                      id="chat-report-reason"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded border border-dusk/30 bg-fog px-3 py-2 text-xs text-ink"
                    >
                      {REPORT_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={blocking}
                      onClick={handleReportAndBlock}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded bg-dusk px-3 text-xs font-medium text-fog disabled:opacity-50"
                    >
                      {blocking ? "Blocking..." : "Confirm report and block"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowReportBox(false)}
                      className="inline-flex min-h-[44px] items-center rounded border border-dusk/25 bg-fog px-3 text-xs font-medium text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Conversation Panel (Left on desktop, below partner panel on mobile) */}
        <div className="order-2 flex flex-col rounded-lg border border-dusk/20 bg-fog p-4 sm:p-5 lg:order-1 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-dusk/15 pb-3">
            <h2 className="text-base font-semibold text-dusk">Messages</h2>
            <button
              type="button"
              onClick={fetchMessages}
              className="inline-flex min-h-[44px] items-center rounded px-3 text-xs font-medium text-dusk underline decoration-teal underline-offset-4 hover:bg-dusk/5"
            >
              Refresh messages
            </button>
          </div>

          {loading ? (
            <p className="py-10 text-left text-sm text-ink/75">
              Loading conversation...
            </p>
          ) : timeline.length === 0 ? (
            <p className="py-10 text-left font-serif text-sm text-ink/80">
              No messages yet. Write a thoughtful opener of at least four words
              below to start unblurring photos.
            </p>
          ) : (
            <div className="my-4 max-h-96 space-y-3 overflow-y-auto pr-1">
              {timeline.map(({ kind, row: msg }) => {
                if (kind === "call") {
                  return (
                    <p
                      key={`call-${msg.id}`}
                      className="mx-auto w-fit rounded-full border border-dusk/15 bg-dusk/5 px-3 py-1.5 text-center text-xs text-ink/80"
                    >
                      {getCallHistoryLabel(msg, currentUser.id)} ·{" "}
                      <time dateTime={msg.created_at}>
                        {new Date(msg.created_at).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </time>
                    </p>
                  );
                }
                const isMine = msg.sender_id === currentUser.id;
                const isLastMine = msg.id === lastOwnMessage?.id;
                const promptAnswer = msg.reply_to_prompt_key
                  ? findPromptAnswer(msg.reply_to_prompt_key, msg.sender_id)
                  : null;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-4 py-2.5 text-sm leading-relaxed ${
                        isMine
                          ? "bg-dusk text-fog"
                          : "border border-dusk/20 bg-dusk/5 text-ink"
                      }`}
                    >
                      {msg.reply_to_prompt_key && (
                        <blockquote
                          className={`mb-2 border-l-2 pl-2.5 text-xs ${
                            isMine
                              ? "border-marigold text-fog/85"
                              : "border-teal text-ink/80"
                          }`}
                        >
                          <span className="font-sans font-semibold">
                            {msg.reply_to_prompt_key}
                          </span>
                          {promptAnswer && (
                            <span className="mt-0.5 block font-serif">
                              &ldquo;{promptAnswer}&rdquo;
                            </span>
                          )}
                        </blockquote>
                      )}
                      <p className="font-serif">{msg.content}</p>
                    </div>
                    {isLastMine && (
                      <span className="mt-1 px-1 text-[11px] text-ink/70">
                        {msg.read_at ? "Seen" : "Sent"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form
            onSubmit={handleSend}
            className="mt-auto space-y-3 border-t border-dusk/15 pt-4"
          >
            {isClosedByPartner ? (
              <div className="space-y-2.5 rounded-lg border border-marigold bg-marigold/15 p-4 text-xs text-ink">
                <p className="text-sm font-semibold text-dusk">
                  This match has ended.
                </p>
                {getClosureReasonMessage(liveClosureReason) && (
                  <p className="font-serif text-sm leading-relaxed">
                    &ldquo;{getClosureReasonMessage(liveClosureReason)}&rdquo;
                  </p>
                )}
                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <input
                    id="chat-message-input"
                    type="text"
                    disabled
                    value=""
                    placeholder="Conversation is read-only."
                    aria-label="Conversation is read-only"
                    className="min-h-[44px] flex-1 cursor-not-allowed rounded border border-dusk/20 bg-dusk/5 px-3 py-2 text-sm text-ink/60"
                  />
                  <button
                    type="button"
                    disabled={unmatching}
                    onClick={handleDismissUnmatched}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded bg-dusk px-4 text-xs font-medium text-fog hover:bg-dusk/90 disabled:opacity-50"
                  >
                    {unmatching ? "Removing..." : "Remove from my list"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {isFirstMessage && partnerPrompts.length > 0 && (
              <fieldset className="space-y-2 rounded-lg border border-teal/40 bg-teal/10 p-3.5">
                <legend className="text-xs font-semibold text-dusk">
                  Reply to one of {partner.full_name}&apos;s prompts to start
                </legend>
                <div className="space-y-2">
                  {partnerPrompts.map((prompt) => {
                    const selected = selectedPromptKey === prompt.key;
                    return (
                      <button
                        key={prompt.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedPromptKey(prompt.key)}
                        className={`min-h-[44px] w-full rounded border px-3 py-2.5 text-left ${
                          selected
                            ? "border-dusk bg-dusk text-fog"
                            : "border-dusk/25 bg-fog text-ink hover:bg-dusk/5"
                        }`}
                      >
                        <p className="text-xs font-semibold">{prompt.key}</p>
                        <p className="mt-0.5 font-serif text-sm leading-snug">
                          {prompt.answer}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {isFirstMessage && icebreakers.length > 0 && (
              <div className="space-y-2 rounded-lg border border-dusk/15 bg-dusk/5 p-3">
                <p className="text-xs font-semibold text-dusk">
                  Suggested icebreakers{" "}
                  {sharedInterests.length > 0
                    ? `(based on shared interests)`
                    : ""}
                </p>
                <div className="flex flex-wrap gap-2">
                  {icebreakers.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => {
                        updateDraft(starter);
                        if (!selectedPromptKey && partnerPrompts.length > 0) {
                          setSelectedPromptKey(partnerPrompts[0].key);
                        }
                      }}
                      className="min-h-[40px] rounded-full border border-dusk/25 bg-fog px-3 py-1.5 text-left text-xs text-ink hover:border-teal hover:bg-teal/10"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sensitiveWarning && (
              <p
                role="status"
                className="rounded border border-marigold bg-marigold/20 p-2.5 text-xs font-medium text-ink"
              >
                Safety reminder: {sensitiveWarning} Keep personal contact or
                financial details private until you feel comfortable.
              </p>
            )}

            <div>
              <label
                htmlFor="chat-message-input"
                className="block text-xs font-medium text-ink"
              >
                Your message (4 words minimum)
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="chat-message-input"
                  type="text"
                  value={draft}
                  onChange={(e) => updateDraft(e.target.value)}
                  placeholder="Write at least four words..."
                  className="min-h-[44px] min-w-0 flex-1 rounded border border-dusk/30 bg-fog px-3 py-2 text-sm text-ink placeholder:text-ink/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2"
                />
                {(() => {
                  const voiceAllowed = canStartCall(
                    currentUser.plan,
                    "audio",
                    currentUser.plan_expires_at
                  );
                  const videoAllowed = canStartCall(
                    currentUser.plan,
                    "video",
                    currentUser.plan_expires_at
                  );
                  return (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCallButtonClick("audio")}
                        aria-label={
                          voiceAllowed ? "Voice call" : "Voice call (Plus)"
                        }
                        title={voiceAllowed ? "Voice call" : "Plus"}
                        className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-dusk/30 bg-fog text-dusk transition-colors hover:bg-dusk/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none"
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                        </svg>
                        {!voiceAllowed && (
                          <span
                            aria-hidden="true"
                            className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-dusk text-fog"
                          >
                            <svg
                              width="8"
                              height="8"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <rect x="3" y="11" width="18" height="11" rx="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCallButtonClick("video")}
                        aria-label={
                          videoAllowed ? "Video call" : "Video call (Pro)"
                        }
                        title={videoAllowed ? "Video call" : "Pro"}
                        className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded border border-dusk/30 bg-fog text-dusk transition-colors hover:bg-dusk/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 motion-reduce:transition-none"
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <polygon points="23 7 16 12 23 17 23 7" />
                          <rect
                            x="1"
                            y="5"
                            width="15"
                            height="14"
                            rx="2"
                            ry="2"
                          />
                        </svg>
                        {!videoAllowed && (
                          <span
                            aria-hidden="true"
                            className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-dusk text-fog"
                          >
                            <svg
                              width="8"
                              height="8"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <rect x="3" y="11" width="18" height="11" rx="2" />
                              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                          </span>
                        )}
                      </button>

                      <button
                        type="submit"
                        disabled={sending}
                        aria-label={
                          sending ? "Sending message" : "Send message"
                        }
                        title="Send message"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded bg-dusk text-fog transition-colors hover:bg-dusk/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dusk focus-visible:ring-offset-2 disabled:opacity-50 motion-reduce:transition-none"
                      >
                        <svg
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <line x1="22" y1="2" x2="11" y2="13" />
                          <polygon points="22 2 15 22 11 13 2 9 22 2" />
                        </svg>
                      </button>
                    </div>
                  );
                })()}
              </div>
              {callInlineNotice && (
                <p
                  role="status"
                  className="mt-2 rounded border border-dusk/20 bg-dusk/5 px-3 py-2 text-xs font-medium text-dusk"
                >
                  {callInlineNotice}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/75">
              <span>
                Word count:{" "}
                <strong className="text-dusk">{wordCount}/4 minimum</strong>
              </span>
              <span>
                Test replies by opening the other demo account in an incognito
                window.
              </span>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded border border-marigold bg-marigold/20 p-3 text-xs font-medium text-ink"
              >
                {error}
              </p>
            )}
              </>
            )}
          </form>
        </div>
      </div>

      <UnmatchDialog
        open={showUnmatchDialog}
        partnerName={partner.full_name}
        submitting={unmatching}
        error={unmatchError}
        onConfirm={handleUnmatch}
        onClose={() => setShowUnmatchDialog(false)}
      />

      <UpgradeCallDialog
        open={upgradeDialogPlan !== null}
        requiredPlan={upgradeDialogPlan}
        onClose={() => setUpgradeDialogPlan(null)}
      />
    </section>
  );
}
