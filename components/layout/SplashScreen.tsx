"use client";
import { useEffect, useState } from "react";

/**
 * Overlay shown while the app settles on first load. Plain elements and inline
 * styles (no Chakra) so it renders identically on the server and the client:
 * it is part of the first render and already covers the page when #app-root
 * is revealed. It matches the static #splash-root in app/layout.tsx so the
 * hand-off between them is invisible.
 */
export default function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const [show, setShow] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);

  useEffect(() => {
    // A fixed timer, not window "load": the page mounts under the splash and
    // its images would hold "load" back. The page stays out of Tab/AT reach meanwhile.
    const app = document.getElementById("app-root");
    app?.setAttribute("inert", "");
    let hideTimer: ReturnType<typeof setTimeout>;
    const fadeTimer = setTimeout(() => {
      setFadeOut(true);
      hideTimer = setTimeout(() => {
        app?.removeAttribute("inert");
        setShow(false);
        onFinish();
      }, 500); // Match this with the CSS transition time
    }, 1200);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
      app?.removeAttribute("inert");
    };
    // Run once: the parent passes a new onFinish each render, which would restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!show) return null;

  return (
    <div
      id="splash-overlay"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        background: "#000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        opacity: fadeOut ? 0 : 1,
        transition: "opacity 0.5s ease",
        pointerEvents: fadeOut ? "none" : "auto",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/SKATE_HIVE_VECTOR_FIN.svg" alt="" width={250} style={{ width: 250, height: "auto" }} />
    </div>
  );
}
