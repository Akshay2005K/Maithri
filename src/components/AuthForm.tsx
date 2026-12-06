"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { PLANS } from "@/lib/plans";
import { PLAN_ENTITLEMENTS } from "@/lib/entitlements";
import { supabase } from "@/lib/supabase";
import WavePair from "@/components/WavePair";
import PasswordInput from "@/components/PasswordInput";
import DemoVideo from "@/components/DemoVideo";

const DEMO_ACCOUNTS = [
  { label: "Demo 1 (Aarav)", email: "aarav@elitmus-demo.in" },
  { label: "Demo 2 (Anya)", email: "anya@elitmus-demo.in" },
];

function formatOtpError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("rate limit") ||
    lower.includes("too many") ||
    lower.includes("429") ||
    lower.includes("for security purposes")
  ) {
    return "Too many requests. Wait 60 seconds before trying again or requesting a new code.";
  }
  if (lower.includes("expired")) {
    return "That verification code has expired. Click Resend code to receive a fresh verification code.";
  }
  if (
    lower.includes("invalid") ||
    lower.includes("token") ||
    lower.includes("otp")
  ) {
    return "That code is wrong. Check the latest verification code in your email or spam folder and try again.";
  }
  return `${rawMessage} Check the code or click Resend code to try again.`;
}

function formatAuthError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("rate limit") ||
    lower.includes("too many") ||
    lower.includes("429") ||
    lower.includes("for security purposes")
  ) {
    return "Too many requests. Wait 60 seconds and try again.";
  }
  return `${rawMessage} Check your email and password and try again.`;
}

export default function AuthForm({ founderSignIn = false }: { founderSignIn?: boolean }) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    const trimmedEmail = email.trim();

    if (!founderSignIn && isSignUp) {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
      });

      if (signUpError) {
        setError(formatAuthError(signUpError.message));
      } else if (
        data.user &&
        data.user.identities &&
        data.user.identities.length === 0
      ) {
        setError(
          "An account with this email already exists. Switch to Sign in instead."
        );
      } else {
        setOtpStep(true);
        setOtp("");
        setCooldown(60);
        setMessage(`We emailed a verification code to ${trimmedEmail}.`);
      }
    } else {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (signInError) {
        if (signInError.message.toLowerCase().includes("email not confirmed")) {
          setOtpStep(true);
          setOtp("");
          setCooldown(0);
          setMessage(
            `Your email (${trimmedEmail}) is not confirmed yet. Enter the verification code below or click Resend code.`
          );
        } else {
          setError(formatAuthError(signInError.message));
        }
      }
    }

    setLoading(false);
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const cleanedToken = otp.trim();
    if (!/^\d{6,8}$/.test(cleanedToken)) {
      setError(
        "Enter the full verification code from your email (6 to 8 digits) and try again."
      );
      return;
    }

    setLoading(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: cleanedToken,
      type: "signup",
    });
    setLoading(false);

    if (verifyError) {
      setError(formatOtpError(verifyError.message));
    }
  }

  async function handleResendCode() {
    if (cooldown > 0 || resending) return;
    setError(null);
    setMessage(null);
    setResending(true);

    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
    });

    setResending(false);

    if (resendError) {
      setError(formatOtpError(resendError.message));
      return;
    }

    setCooldown(60);
    setMessage(`A fresh verification code was sent to ${email.trim()}.`);
  }

  return (
    <section className={founderSignIn
      ? "maithri-enter w-full max-w-md"
      : "maithri-enter grid grid-cols-1 gap-8 py-4 md:grid-cols-12 md:items-start md:gap-x-10 md:gap-y-16 md:py-8 lg:gap-x-12"}>
      {/* Left column: Hero headline, one-sentence explanation, static WavePair */}
      {!founderSignIn && <div className="space-y-6 md:col-span-7">
        <p className="inline-block rounded-full border border-marigold/60 bg-marigold/15 px-3.5 py-1 text-xs font-medium text-ink">
          Where Connections Become Meaningful.
        </p>

        <h1 className="max-w-[12em] text-4xl font-bold leading-[1.01] tracking-tight text-dusk sm:text-5xl lg:text-6xl">
          Curated daily matches,<br />
          <span className="decoration-marigold/65 underline decoration-[0.15em] underline-offset-[0.06em]">never a swipe deck.</span>
        </h1>

        <p className="max-w-xl font-serif text-base leading-relaxed text-ink/90 sm:text-lg">
          Built for early-career graduates who want real conversations before
          seeing photos and a privacy shield that keeps coworkers out of your
          feed.
        </p>

        <div className="flex flex-wrap items-center gap-5">
          <DemoVideo />
          <a href="#how-maithri-works" className="text-sm font-semibold text-dusk underline decoration-teal underline-offset-4">
            How it works
          </a>
        </div>

        <dl className="grid grid-cols-3 gap-2 sm:gap-3">
          {[["5–10", "curated picks a day"], ["3", "levels of photo reveal"], ["0", "swipes, ever"]].map(([value, label]) => (
            <div key={label} className="flex flex-col rounded-2xl border border-dusk/15 bg-surface p-3 sm:p-4">
              <dt className="text-xs text-ink/75">{label}</dt>
              <dd className="order-first text-xl font-bold text-dusk sm:text-2xl">{value}</dd>
            </div>
          ))}
        </dl>

        <Image
          src="/maithri-hero.jpg"
          alt="Illustration of two people messaging in front of a heart"
          width={980}
          height={980}
          sizes="(min-width: 1180px) 640px, (min-width: 768px) 55vw, 100vw"
          className="h-auto w-full rounded-[1.75rem] border border-dusk/15 bg-surface"
        />

        <div className="maithri-glass-card space-y-4 border border-dusk/15 bg-fog/80 p-5">
          <WavePair
            score={92}
            label="92% compatibility — aligned waves mean shared values"
            size="lg"
          />
          <div className="grid grid-cols-3 gap-2 border-t border-dusk/10 pt-3 text-center text-xs text-ink/80">
            <div className="rounded-lg border border-dusk/15 bg-dusk/5 px-2 py-2">
              1. Blurred start
            </div>
            <div className="rounded-lg border border-dusk/15 bg-dusk/5 px-2 py-2">
              2. Voice unlocks
            </div>
            <div className="rounded-lg border border-teal/40 bg-teal/10 px-2 py-2 font-semibold text-dusk">
              3. Clear + Video
            </div>
          </div>
        </div>
      </div>}

      {/* Right column: Sign in / Sign up / OTP verification + demo credentials */}
      <div className="space-y-5 md:col-span-5">
        <div className="maithri-glass-card border border-dusk/20 bg-surface p-6 shadow-sm sm:p-8">
          {!founderSignIn && !otpStep && (
            <div role="group" aria-label="Account mode" className="mb-6 grid grid-cols-2 gap-1 rounded-full border border-dusk/15 bg-dusk/5 p-1">
              {[false, true].map((signUp) => (
                <button key={String(signUp)} type="button"
                  aria-label={signUp ? "Switch to sign up" : "Switch to sign in"}
                  aria-pressed={isSignUp === signUp}
                  disabled={loading}
                  onClick={() => {
                    setIsSignUp(signUp);
                    setError(null);
                    setMessage(null);
                  }}
                  className={`min-h-10 rounded-full px-3 text-sm font-semibold ${isSignUp === signUp ? "bg-dusk text-fog" : "text-ink/75 hover:bg-dusk/5"}`}>
                  {signUp ? "Sign up" : "Sign in"}
                </button>
              ))}
            </div>
          )}
          {otpStep ? (
            <>
              <h2 className="text-2xl font-bold tracking-tight text-dusk">
                Enter the verification code we emailed you
              </h2>
              <p className="mt-1 text-xs text-ink/75">
                Verification for <strong>{email.trim()}</strong>
              </p>

              <form onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="auth-otp"
                    className="block text-sm font-medium text-ink"
                  >
                    Email verification code
                  </label>
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    required
                    value={otp}
                    onChange={(e) =>
                      setOtp(e.target.value.replace(/\D/g, "").slice(0, 8))
                    }
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-dusk/20 bg-fog px-3 py-2 text-base tracking-widest text-ink placeholder:tracking-normal placeholder:text-ink/50"
                    placeholder="Enter 6–8 digit code"
                  />
                  <p className="mt-1.5 text-xs text-ink/75">
                    Didn&apos;t get it? Check your spam folder.
                  </p>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="rounded border border-marigold bg-marigold/20 p-3 text-xs font-medium text-ink"
                  >
                    {error}
                  </p>
                )}
                {message && (
                  <p className="rounded border border-teal bg-teal/15 p-3 text-xs font-medium text-ink">
                    {message}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] w-full rounded-full bg-dusk px-4 py-2.5 text-sm font-medium text-fog hover:bg-dusk/90 disabled:opacity-50"
                >
                  {loading ? "Verifying code..." : "Verify email"}
                </button>
              </form>

              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={cooldown > 0 || resending}
                  onClick={handleResendCode}
                  className="min-h-[44px] w-full rounded border border-dusk/25 bg-fog px-4 py-2 text-sm font-medium text-dusk hover:bg-dusk/10 disabled:opacity-50"
                >
                  {resending
                    ? "Sending code..."
                    : cooldown > 0
                      ? `Resend code (${cooldown}s)`
                      : "Resend code"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOtpStep(false);
                    setOtp("");
                    setError(null);
                    setMessage(null);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center rounded text-sm font-medium text-dusk underline decoration-teal underline-offset-4 hover:bg-dusk/5"
                >
                  Back to sign in
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-2xl font-bold tracking-tight text-dusk">
                {founderSignIn ? "Founder sign-in" : isSignUp ? "Create an account" : "Sign in"}
              </h2>
              <p className="mt-1 text-xs text-ink/75">
                {founderSignIn ? "Use the Maithri account configured for moderation." : "Where Connections Become Meaningful."}
              </p>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-ink"
                  >
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1.5 min-h-[44px] w-full rounded-xl border border-dusk/20 bg-fog px-3 py-2 text-sm text-ink placeholder:text-ink/50"
                    placeholder="you@example.com"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-ink"
                  >
                    Password
                  </label>
                  <PasswordInput
                    id="auth-password"
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                  />
                  {!isSignUp && (
                    <Link href="/reset-password" className="inline-flex min-h-11 items-center text-sm text-dusk underline">
                      Forgot password?
                    </Link>
                  )}
                </div>

                {error && (
                  <p
                    role="alert"
                    className="rounded border border-marigold bg-marigold/20 p-3 text-xs font-medium text-ink"
                  >
                    {error}
                  </p>
                )}
                {message && (
                  <p className="rounded border border-teal bg-teal/15 p-3 text-xs font-medium text-ink">
                    {message}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] w-full rounded-full bg-dusk px-4 py-2.5 text-sm font-medium text-fog hover:bg-dusk/90 disabled:opacity-50"
                >
                  {loading
                    ? isSignUp
                      ? "Sending code..."
                      : "Signing in..."
                    : isSignUp
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>

              {!founderSignIn && <button
                type="button"
                onClick={() => {
                  setIsSignUp(!isSignUp);
                  setError(null);
                  setMessage(null);
                }}
                className="mt-3 flex min-h-[44px] w-full items-center justify-center rounded text-sm font-medium text-dusk underline decoration-teal underline-offset-4 hover:bg-dusk/5"
              >
                {isSignUp
                  ? "Already have an account? Sign in"
                  : "Need an account? Sign up"}
              </button>}
              {!founderSignIn && !isSignUp && (
                <Link href="/admin" className="flex min-h-11 items-center justify-center text-sm text-dusk underline">
                  Founder sign-in
                </Link>
              )}
            </>
          )}
        </div>

        {/* Collapsible Evaluator demo credentials drawer */}
        {!founderSignIn && !isSignUp && !otpStep && (
          <details className="group rounded-[1.5rem] border border-dusk/15 bg-surface px-5 py-4 text-sm text-ink">
            <summary className="flex min-h-7 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-dusk [&::-webkit-details-marker]:hidden">
              Evaluator demo accounts
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180">
                <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
              </svg>
            </summary>
            <p className="mt-2 text-sm text-ink">
              Choose Aarav or Anya, then sign in. These accounts are shared,
              so conversations and plans can change. The badge at the top
              shows your current plan.
            </p>
            <p className="mt-2 text-xs text-ink/80">
              Shared password: <code>elitmus2026</code>
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword("elitmus2026");
                  }}
                  className="min-h-[44px] flex-1 rounded-xl border border-dusk/25 bg-fog px-3 py-2 text-xs font-medium text-dusk transition-colors hover:bg-teal/15"
                >
                  Use {acc.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-ink/80">
              Open Inbox to see available conversations. To see how photos
              become clearer as a conversation progresses, select Try the demo
              on the signed-out landing page.
            </p>
          </details>
        )}
      </div>
      {!founderSignIn && (
        <div className="space-y-10 md:col-span-12 md:space-y-14">
          <section id="how-maithri-works" className="scroll-mt-24">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-teal">How Maithri works</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-dusk sm:text-4xl">Slower by design. Better for it.</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              {[
                ["A short, curated list", "Five to ten picks a day, chosen with help from a five-question compatibility quiz."],
                ["Words before faces", "Photos start blurred and reveal gradually as both members exchange messages of at least four words."],
                ["Privacy that works for you", "Privacy Shield can hide people from your company or college. Your exact location stays private."],
              ].map(([title, description]) => (
                <article key={title} className="rounded-[1.75rem] border border-dusk/15 bg-surface p-6">
                  <h3 className="text-lg font-bold text-dusk">{title}</h3>
                  <p className="mt-2 font-serif text-sm leading-relaxed text-ink/80">{description}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="landing-plans" className="grid gap-6 rounded-[1.75rem] border border-dusk/15 bg-gradient-to-br from-[#4A0E5C] to-[#381147] p-6 text-[#F6EAFB] sm:p-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B754]">Plans</p>
              <h2 id="landing-plans" className="mt-2 text-3xl font-bold tracking-tight">Start free. Upgrade when it clicks.</h2>
              <p className="mt-3 font-serif text-sm leading-relaxed text-[#EBD7F1]">Every plan includes curated picks, chat and Privacy Shield. Paid plans add more picks and calls.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {PLANS.map((plan) => (
                <article key={plan.id} className={`rounded-2xl border p-4 ${plan.id === "plus" ? "border-[#53C8C5]/65 bg-[#FFFFFF]/15" : "border-[#FFFFFF]/15 bg-[#FFFFFF]/5"}`}>
                  <h3 className="text-sm font-semibold">{plan.name}</h3>
                  <p className="mt-1 text-xl font-bold">₹{plan.monthlyPriceInr}{plan.monthlyPriceInr > 0 && "/mo"}</p>
                  <p className="mt-2 text-xs leading-relaxed text-[#EBD7F1]">
                    {PLAN_ENTITLEMENTS[plan.id].dailyMatches} daily picks · {plan.id === "free" ? "Text chat" : plan.id === "plus" ? "Voice calls" : "Video calls · Moving to a New City"}
                  </p>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
