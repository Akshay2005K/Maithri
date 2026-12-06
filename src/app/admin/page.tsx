"use client";

import { apiAction } from "@/lib/apiActions";
import { useEffect, useState } from "react";
import AuthForm from "@/components/AuthForm";
import BrandMark from "@/components/BrandMark";
import { supabase } from "@/lib/supabase";

const FILTERS = { open: "Open", in_review: "In review", resolved: "Resolved" };
const EMPTY_QUEUE_COPY = {
  open: "Nothing needs your attention right now. New member reports will appear here.",
  in_review: "Reports you move to this stage will appear here.",
  resolved: "Reports you move to this stage will appear here.",
};
const ACTIONS = {
  review: "Mark in review",
  dismiss: "Dismiss report",
  warn: "Warn account",
  suspend: "Suspend account",
  restore: "Restore access",
};

type Filter = keyof typeof FILTERS;
type Action = keyof typeof ACTIONS;
type Report = { id: string; reason: string | null; created_at: string | null; moderation_status: Filter };
type Queue = { reports: Report[]; total: number };
type Detail = {
  report: Report;
  profile: { id: string; full_name: string; city: string; role_title: string | null } | null;
  suspended: boolean;
  controls: Partial<Record<Action, { href: string; method: "POST"; body: { action: Action } }>>;
  actions: {
    id: string; action: Action; reason: string; notice: string | null;
    actor_id: string; created_at: string;
  }[];
};

const button = "min-h-11 rounded-full border border-dusk/20 bg-surface/65 px-5 py-2 text-xs font-semibold hover:bg-dusk/10 disabled:opacity-50";
const field = "w-full rounded-lg border border-dusk/25 bg-fog px-3 py-2 text-sm text-ink";

async function request<T>(query = "", reportId?: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Sign in with your founder account to continue.");
  const response = await apiAction(reportId ? "moderationReport" : "moderation", {
    headers: { Authorization: `Bearer ${session.access_token}` },
  }, query, reportId);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Moderation is unavailable.");
  return body as T;
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Time unavailable";
}

export default function AdminPage() {
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  const [authorizedViewer, setAuthorizedViewer] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [page, setPage] = useState(0);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [action, setAction] = useState<Action | "">("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const sendsNotice = action === "warn" || action === "suspend" || action === "restore";

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setViewer(session?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setAuthorizedViewer(null);
    setQueue(null);
    setDetail(null);
    setSelected(null);
    setError("");
    setFeedback("");
  }, [viewer]);

  useEffect(() => {
    if (!viewer) return;
    let current = true;
    const load = selected
      ? request<Detail>("", selected).then((result) => { if (current) setDetail(result); })
      : request<Queue>(`?status=${filter}&page=${page}`).then((result) => {
        if (!current) return;
        setAuthorizedViewer(viewer);
        if (!result.reports.length && page > 0) setPage(page - 1);
        else setQueue(result);
      });
    void load.catch((error: Error) => { if (current) { setAuthorizedViewer(null); setError(error.message); } });
    return () => { current = false; };
  }, [filter, page, selected, version, viewer]);

  function openReport(id: string | null) {
    setSelected(id);
    setDetail(null);
    setQueue(null);
    setAction("");
    setReason("");
    setNotice("");
    setError("");
    setFeedback("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !action || saving) return;
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const control = detail?.controls[action];
      if (!control) throw new Error("This decision is no longer available.");
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in with your founder account to continue.");
      const response = await fetch(control.href, {
        method: control.method,
        mode: "same-origin",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...control.body, reason, notice }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Decision could not be saved.");
      setFeedback("Decision saved.");
      setAction("");
      setReason("");
      setNotice("");
      setDetail(null);
      setVersion((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Decision could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="border-b border-dusk/15 bg-fog/80">
        <div className="mx-auto flex min-h-16 max-w-[1100px] items-center justify-between gap-3 px-4 sm:px-6">
          <BrandMark />
          <div className="flex shrink-0 items-center gap-2.5">
            {viewer && authorizedViewer === viewer && (
              <span className="hidden items-center gap-2 rounded-full border border-teal/40 bg-teal/10 px-4 py-1.5 text-xs font-semibold text-dusk sm:inline-flex">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-teal" />
                Founder console
              </span>
            )}
            {viewer && (
              <button
                type="button"
                className={button}
                disabled={saving || signingOut}
                onClick={async () => {
                  setSigningOut(true);
                  try {
                    const { error } = await supabase.auth.signOut({ scope: "local" });
                    if (error) throw error;
                  } catch {
                    setError("Could not sign out. Please try again.");
                  } finally {
                    setSigningOut(false);
                  }
                }}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1100px] space-y-5 px-4 py-8 text-sm sm:px-6 sm:py-10 lg:pb-16">
        <div className="space-y-3 pb-3">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">Trust and safety</p>
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-dusk sm:text-3xl">Moderation</h1>
          {viewer && authorizedViewer === viewer && (
            <p className="max-w-3xl font-serif text-sm leading-relaxed text-ink/80">
              Review member reports, record decisions and send account notices. Every decision is kept in the account&apos;s history.
            </p>
          )}
        </div>
        {error && <p role="alert" className="rounded-lg bg-marigold/20 p-4">{error}</p>}
        {feedback && <p role="status" className="rounded-lg bg-teal/15 p-4">{feedback}</p>}
        {viewer === undefined ? <p role="status">Checking access…</p> : !viewer ? (
          <AuthForm founderSignIn />
        ) : authorizedViewer !== viewer ? (
          !error && <p role="status">Checking access.</p>
        ) : selected ? (
          <>
            <button type="button" className={button} disabled={saving} onClick={() => openReport(null)}>Back to reports</button>
            {detail ? (
              <>
                <section className="space-y-3 rounded-2xl border border-dusk/15 bg-surface p-5">
                  <p className="text-sm font-medium text-dusk">{FILTERS[detail.report.moderation_status]} · {formatDate(detail.report.created_at)}</p>
                  <h2 className="text-base font-semibold">{detail.profile?.full_name ?? "Profile unavailable"}</h2>
                  <p className="text-sm">{[detail.profile?.city, detail.profile?.role_title].filter(Boolean).join(" · ")}</p>
                  <p className="break-words whitespace-pre-wrap">{detail.report.reason || "No explanation provided."}</p>
                  {detail.suspended && <p className="font-medium">Account suspended</p>}
                </section>
                <form onSubmit={submit} className="space-y-4 rounded-2xl border border-dusk/15 bg-surface p-5">
                  <label className="block space-y-1">
                    <span className="block text-sm font-medium">Moderation action</span>
                    <select className={field} value={action} disabled={saving} required onChange={(event) => setAction(event.target.value as Action | "")}>
                      <option value="">Choose an action</option>
                      {(Object.keys(ACTIONS) as Action[]).filter((option) => detail.controls[option]).map((option) => (
                        <option value={option} key={option}>{ACTIONS[option]}</option>
                      ))}
                    </select>
                  </label>
                  {action && (
                    <>
                      <label className="block space-y-1">
                        <span className="block text-sm font-medium">Internal reason</span>
                        <textarea className={field} value={reason} maxLength={1000} required disabled={saving} onChange={(event) => setReason(event.target.value)} />
                      </label>
                      {sendsNotice && (
                        <label className="block space-y-1">
                          <span className="block text-sm font-medium">Notice shown to the account holder</span>
                          <textarea className={field} value={notice} maxLength={1000} required disabled={saving} onChange={(event) => setNotice(event.target.value)} />
                        </label>
                      )}
                      <button className={button} disabled={saving || !reason.trim() || (sendsNotice && !notice.trim())}>{saving ? "Saving…" : "Save decision"}</button>
                    </>
                  )}
                </form>
                <section className="space-y-3">
                  <h2 className="text-base font-semibold text-dusk">Account action history</h2>
                  {detail.actions.length === 0 && <p>No moderation actions yet.</p>}
                  <ul className="space-y-2">
                    {detail.actions.map((entry) => (
                      <li key={entry.id} className="space-y-1 break-words rounded-lg border border-dusk/20 p-4">
                        <p className="font-medium">{ACTIONS[entry.action]} · {formatDate(entry.created_at)}</p>
                        <p className="text-sm">{entry.reason}</p>
                        {entry.notice && <p className="text-sm">Account notice · {entry.notice}</p>}
                        <p className="text-xs text-ink/75">Actor {entry.actor_id}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            ) : !error && <p role="status">Loading report…</p>}
          </>
        ) : (
          <section aria-label="Report queue" className="space-y-4">
            <div role="group" aria-label="Report status" className="inline-flex max-w-full flex-wrap gap-1 rounded-full border border-dusk/15 bg-fog/65 p-1.5">
              {(Object.keys(FILTERS) as Filter[]).map((key) => (
                <button key={key} type="button" aria-pressed={filter === key}
                  className={`min-h-11 rounded-full px-4 text-xs font-semibold transition-colors sm:min-h-[50px] sm:px-5 ${filter === key ? "bg-dusk text-fog" : "text-ink/80 hover:bg-dusk/10"}`}
                  onClick={() => {
                    if (key === filter) return;
                    setError("");
                    setQueue(null);
                    setPage(0);
                    setFilter(key);
                  }}>{FILTERS[key]}</button>
              ))}
            </div>
            {queue ? (
              <>
                {queue.reports.length === 0 ? (
                  <div className="space-y-4 rounded-[1.5rem] border border-dashed border-dusk/25 bg-surface/80 bg-[radial-gradient(circle_at_97%_12%,rgb(var(--rgb-teal)/0.13),transparent_110px)] px-5 py-8 sm:px-8 sm:py-10">
                    <div aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-2xl border border-teal/30 bg-teal/10 text-teal sm:h-14 sm:w-14">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-7 w-7">
                        <circle cx="12" cy="12" r="9" />
                        <path d="m8.5 12 2.4 2.4 4.6-5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal">{FILTERS[filter]}</p>
                    <h2 className="text-lg font-bold tracking-tight text-dusk sm:text-xl">No reports in this queue.</h2>
                    <p className="max-w-2xl font-serif text-sm leading-relaxed text-ink/80">{EMPTY_QUEUE_COPY[filter]}</p>
                  </div>
                ) : (
                  <ul className="grid gap-3">
                    {queue.reports.map((report) => (
                      <li key={report.id}>
                        <button type="button" className="w-full break-words rounded-2xl border border-dusk/15 bg-surface p-5 text-left hover:border-teal/50" onClick={() => openReport(report.id)}>
                          <span className="block">{report.reason || "No explanation provided"}</span>
                          <span className="text-xs text-ink/75">{formatDate(report.created_at)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {queue.total > 25 && (
                  <div className="flex items-center gap-3">
                    <button type="button" className={button} disabled={page === 0} onClick={() => { setQueue(null); setPage(page - 1); }}>Previous</button>
                    <span>Page {page + 1} of {Math.ceil(queue.total / 25)}</span>
                    <button type="button" className={button} disabled={(page + 1) * 25 >= queue.total} onClick={() => { setQueue(null); setPage(page + 1); }}>Next</button>
                  </div>
                )}
              </>
            ) : !error && <p role="status">Loading reports…</p>}
          </section>
        )}
      </main>
    </>
  );
}
