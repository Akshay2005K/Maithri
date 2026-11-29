const REPORT_REASONS = [
  "Inappropriate or disrespectful messages",
  "Suspected fake or spam profile",
  "Harassment or safety concern",
  "Other / prefer not to match",
];

interface ChatReportPanelProps {
  partnerName: string;
  blocking: boolean;
  showReportBox: boolean;
  setShowReportBox: (open: boolean) => void;
  reportReason: string;
  setReportReason: (reason: string) => void;
  handleReportAndBlock: () => Promise<void>;
}

export const DEFAULT_REPORT_REASON = REPORT_REASONS[0];

export default function ChatReportPanel({
  partnerName, blocking, showReportBox, setShowReportBox,
  reportReason, setReportReason, handleReportAndBlock,
}: ChatReportPanelProps) {
  return (
    <>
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
            Report and block {partnerName}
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
    </>
  );
}
