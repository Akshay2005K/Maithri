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
    <section className="mx-auto max-w-lg space-y-4 rounded-lg border border-dusk/20 bg-fog p-6">
      <h1 className="text-2xl font-semibold text-dusk">Enable location</h1>
      <p className="text-sm text-ink">Allow device location so Maithri can verify your current city before opening matches.</p>
      {detected && (
        <div className="space-y-2">
          <p className="text-sm text-ink">Your profile says {savedCity}. Your device location shows {detected.city}.</p>
          <button type="button" disabled={pending} onClick={useDetectedCity}
            className="min-h-[44px] rounded bg-dusk px-4 text-sm font-medium text-fog disabled:opacity-50">
            Update profile city to {detected.city}
          </button>
        </div>
      )}
      <button type="button" disabled={pending} onClick={requestLocation}
        className="min-h-[44px] rounded border border-dusk/30 px-4 text-sm font-medium text-dusk disabled:opacity-50">
        {pending ? "Checking location…" : detected ? "Check location again" : "Enable location"}
      </button>
      {error && <p role="alert" className="text-sm text-ink">{error}</p>}
    </section>
  );
}
