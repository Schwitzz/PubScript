import { useEffect, useState } from "react";
import { useProjectStore } from "../store/project-store.js";

/**
 * Full-screen brand splash shown while the project store is loading
 * (`status !== "ready"`). Uses the vertical logo lockup so the app opens
 * with a polished brand moment before the writing UI appears. Fades out
 * gracefully once the store is ready.
 */
export default function SplashScreen() {
  const status = useProjectStore((s) => s.status);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (status === "ready" && !exiting) {
      // Fade out, then unmount once the 300ms exit animation finishes.
      const t = setTimeout(() => setExiting(true), 300);
      return () => clearTimeout(t);
    }
  }, [status, exiting]);

  if (status === "ready" && exiting) return null;

  return (
    <div className={`ps-splash${exiting ? " ps-splash-exit" : ""}`} aria-hidden="true">
      <img
        src="/logo-lockup.svg"
        alt="PubScript"
        className="ps-splash-logo"
        width="360"
        height="420"
      />
      <div className="ps-splash-status">
        {status === "loading" ? "Loading project…" : "Initializing…"}
      </div>
    </div>
  );
}
