"use client";

import { useState } from "react";

interface AccountRemovalSectionProps {
  onDeleteAccount: () => Promise<void>;
  deleting: boolean;
  deleteError: string | null;
}

export default function AccountRemovalSection({
  onDeleteAccount,
  deleting,
  deleteError,
}: AccountRemovalSectionProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div
      id="delete-account"
      className="space-y-3 rounded-lg border border-marigold/60 bg-marigold/10 p-6"
    >
      <h2 className="text-lg font-semibold text-dusk">
        Account and data removal
      </h2>
      <p className="text-xs leading-relaxed text-ink/85">
        Under DPDP rules, you can permanently delete your account, profile,
        matches, and messages at any time.
      </p>

      {deleteError && (
        <p
          role="alert"
          className="rounded border border-marigold bg-marigold/20 p-3 text-xs font-medium text-ink"
        >
          {deleteError}
        </p>
      )}

      {!confirmDelete ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="inline-flex min-h-[44px] items-center rounded border border-dusk/30 bg-fog px-4 text-xs font-medium text-dusk hover:bg-marigold/25"
        >
          Delete account
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-semibold text-ink">
            Permanently delete your account and all data?
          </span>
          <button
            type="button"
            disabled={deleting}
            onClick={onDeleteAccount}
            className="inline-flex min-h-[44px] items-center rounded bg-dusk px-3 text-xs font-medium text-fog disabled:opacity-50"
          >
            {deleting ? "Deleting..." : "Confirm delete"}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(false)}
            className="inline-flex min-h-[44px] items-center rounded border border-dusk/30 px-3 text-xs font-medium text-dusk"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
