"use client";

import { useState } from "react";
import { apiAction } from "@/lib/apiActions";
import { cityKey, readDeviceLocation, type VerifiedLocation } from "@/lib/location";
import { supabase } from "@/lib/supabase";

interface EnableLocationProps {
  userId: string;
  savedCity: string | null;
  onEnabled: (location: VerifiedLocation) => void;
}

export default function EnableLocation({ userId, savedCity, onEnabled }: EnableLocationProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [detected, setDetected] = useState<VerifiedLocation | null>(null);

  function requestLocation() {
    setError("");
    setDetected(null);
    if (!navigator.geolocation) {
      setError("Location is unavailable on this device or browser.");
      return;
    }
    setPending(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const location = readDeviceLocation(coords);
        if (!location) throw new Error("Your device did not provide a valid location. Try again.");
        const { data: { session } } = await supabase.auth.getSession();
        if (!session || session.user.id !== userId) throw new Error("Sign in again to check your location.");
        const response = await apiAction("verifyLocation", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ location }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not verify your city.");
        if (savedCity && cityKey(savedCity) !== cityKey(result.city)) {
          setDetected(result);
        } else {
          onEnabled(result);
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Could not verify your city.");
      } finally {
        setPending(false);
      }
    }, ({ code }) => {
      setPending(false);
      setError(code === 1
        ? "Allow location for Maithri in your browser or device settings, then try again."
        : "Your device could not determine your location. Try again.");
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }

  async function useDetectedCity() {
    if (!detected) return;
    setPending(true);
    setError("");
    try {
      const { error: saveError } = await supabase.from("profiles").update({ city: detected.city }).eq("id", userId);
      if (saveError) throw saveError;
      onEnabled(detected);
    } catch {
      setError("Could not update your profile city. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="enable-location-title"
      aria-busy={pending}
      className="mx-auto w-full max-w-[520px] overflow-hidden rounded-[1.5rem] border border-dusk/15 bg-surface shadow-[0_24px_70px_rgba(0,0,0,0.16)]"
    >
      <div className="grid min-h-[96px] place-items-center border-b border-dusk/15 bg-[radial-gradient(ellipse_at_center,rgb(var(--rgb-teal)/0.18),transparent_60%),linear-gradient(rgb(var(--rgb-teal)/0.045),rgb(var(--rgb-teal)/0.045))] sm:min-h-[124px]">
        <div className="grid h-14 w-14 place-items-center rounded-full border border-teal/40 bg-surface sm:h-16 sm:w-16">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-8 w-8 text-teal">
            <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
        </div>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div>
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-teal">One quick check</p>
          <h1 id="enable-location-title" className="text-3xl font-bold tracking-tight text-dusk sm:text-[2rem]">
            Enable location
          </h1>
          <p className="mt-3 font-serif text-base leading-relaxed text-ink/80">
            Allow device location so Maithri can verify your current city before opening matches.
          </p>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {["Your city is used for picks", "Exact coordinates stay hidden from matches"].map((note) => (
            <li key={note} className="flex items-center gap-2.5 rounded-2xl border border-dusk/15 bg-dusk/5 px-3 py-2 text-xs text-ink/80">
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" />
              {note}
            </li>
          ))}
        </ul>
        {detected && (
          <div className="space-y-3 rounded-2xl border border-teal/35 bg-teal/5 p-4">
            <p className="text-sm text-ink">Your profile says {savedCity}. Your device location shows {detected.city}.</p>
            <button type="button" disabled={pending} onClick={useDetectedCity}
              className="min-h-[44px] rounded-full bg-dusk px-5 text-sm font-semibold text-fog disabled:opacity-50">
              Update profile city to {detected.city}
            </button>
          </div>
        )}
        <button type="button" disabled={pending} onClick={requestLocation}
          className="min-h-[44px] w-full rounded-full bg-dusk px-5 font-semibold text-fog transition hover:bg-dusk/85 disabled:opacity-50">
          {pending ? "Checking location." : detected ? "Check location again" : "Enable location"}
        </button>
        {error && <p role="alert" className="rounded-xl border border-marigold/50 bg-marigold/10 p-3 text-sm text-ink">{error}</p>}
      </div>
    </section>
  );
}
