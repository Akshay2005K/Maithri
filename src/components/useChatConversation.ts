import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export interface MessageRow {
  id: string;
  match_id: string;
  sender_id: string;
  content: string;
  reply_to_prompt_key: string | null;
  read_at?: string | null;
  created_at: string;
}

export interface CallHistoryRow {
  id: string;
  caller_id: string;
  call_type: "audio" | "video";
  status: "missed" | "declined" | "ended";
  created_at: string;
  started_at: string | null;
}

export interface DatePlanRow {
  id: string;
  match_id: string;
  created_by: string;
  place_name: string;
  plan_time: string;
  share_token: string;
  expires_at: string;
  created_at: string;
}

export function compareChatEvents(
  left: { id: string; created_at: string },
  right: { id: string; created_at: string }
): number {
  const milliseconds = Date.parse(left.created_at) - Date.parse(right.created_at);
  if (milliseconds) return milliseconds;

  // Postgres timestamps can differ below the millisecond precision of Date.parse.
  const subMilliseconds = (value: string) =>
    Number((value.match(/\.\d{3}(\d{1,3})/)?.[1] ?? "").padEnd(3, "0"));
  return subMilliseconds(left.created_at) - subMilliseconds(right.created_at)
    || left.id.localeCompare(right.id);
}

export function insertChatMessage(messages: MessageRow[], message: MessageRow): MessageRow[] {
  if (messages.some(({ id }) => id === message.id)) return messages;
  return [...messages, message].sort(compareChatEvents);
}

export default function useChatConversation(
  matchId: string,
  userId: string,
  unmatchedByPartner: boolean,
  closureReason: string | null,
  setError: (error: string | null) => void
) {
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [callHistory, setCallHistory] = useState<{
    matchId: string;
    rows: CallHistoryRow[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isClosedByPartner, setIsClosedByPartner] =
    useState(unmatchedByPartner);
  const [liveClosureReason, setLiveClosureReason] = useState<string | null>(
    closureReason
  );
  const [datePlan, setDatePlan] = useState<DatePlanRow | null>(null);

  const fetchMessages = useCallback(async () => {
    const [{ data, error: fetchErr }, { data: planData }] = await Promise.all([
      supabase
        .from("messages")
        .select("*")
        .eq("match_id", matchId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true }),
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
        .filter((m) => m.sender_id !== userId && !m.read_at)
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
  }, [matchId, userId, setError]);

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
          setMessages((prev) => insertChatMessage(prev, incoming));
          if (incoming.sender_id !== userId && !incoming.read_at) {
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
            updatedMatch.closed_by !== userId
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
  }, [matchId, userId, fetchMessages]);

  return {
    messages, setMessages, callHistory, loading, datePlan, setDatePlan,
    isClosedByPartner, liveClosureReason, fetchMessages,
  };
}
