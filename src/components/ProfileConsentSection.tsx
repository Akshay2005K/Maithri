interface ProfileConsentSectionProps {
  isOver18Confirmed: boolean;
  dpdpConsent: boolean;
  setIsOver18Confirmed: (checked: boolean) => void;
  setDpdpConsent: (checked: boolean) => void;
}

export default function ProfileConsentSection({
  isOver18Confirmed,
  dpdpConsent,
  setIsOver18Confirmed,
  setDpdpConsent,
}: ProfileConsentSectionProps) {
  return (
    <div className="space-y-2 rounded-lg border border-teal/40 bg-teal/10 p-4">
      <h2 className="text-sm font-semibold text-dusk">
        Age verification and DPDP consent
      </h2>
      <label
        htmlFor="prof-over-18"
        className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-ink"
      >
        <input
          id="prof-over-18"
          type="checkbox"
          checked={isOver18Confirmed}
          onChange={(e) => setIsOver18Confirmed(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-teal"
        />
        <span>I confirm that I am 18 years of age or older.</span>
      </label>

      <label
        htmlFor="prof-dpdp-consent"
        className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1 text-sm text-ink"
      >
        <input
          id="prof-dpdp-consent"
          type="checkbox"
          checked={dpdpConsent}
          onChange={(e) => setDpdpConsent(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-teal"
        />
        <span className="leading-relaxed">
          <strong>DPDP consent:</strong> I consent to Maithri storing
          and processing my profile details, birth date, optional profile
          details (such as interests, languages, and lifestyle preferences),
          self-declared company or college, and quiz answers solely for
          generating curated matches and website chat. This consent is
          recorded with a timestamp and I can delete my account and all data
          at any time.
        </span>
      </label>
    </div>
  );
}
