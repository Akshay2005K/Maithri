"use client";

import { useRef } from "react";

export default function DemoVideo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  function openDemo() {
    dialog.current?.showModal();
    // Keep manual playback available if the browser rejects autoplay.
    void video.current?.play().catch(() => {});
  }

  function resetVideo() {
    const player = video.current;
    if (!player) return;
    player.pause();
    player.currentTime = 0;
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={openDemo}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-dusk/25 bg-surface px-5 text-sm font-semibold text-dusk hover:bg-dusk/10"
      >
        <span aria-hidden="true" className="text-xs">▶</span>
        Try the demo
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="demo-video-title"
        onClose={resetVideo}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-auto rounded-xl border border-dusk/20 bg-fog p-4 text-ink shadow-xl backdrop:bg-black/70"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="demo-video-title" className="text-base font-semibold text-dusk">
            Maithri demo
          </h2>
          <form method="dialog">
            <button
              type="submit"
              className="min-h-[44px] rounded-lg border border-dusk/30 px-3 text-sm font-medium text-dusk hover:bg-dusk/10"
            >
              Close
            </button>
          </form>
        </div>
        <video
          ref={video}
          src="/maithri-demo.webm"
          aria-label="Captioned Maithri walkthrough"
          className="aspect-video max-h-[65dvh] w-full rounded-lg bg-black"
          controls
          muted
          playsInline
          preload="none"
        />
      </dialog>
    </>
  );
}
