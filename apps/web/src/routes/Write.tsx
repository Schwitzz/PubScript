import { useEffect } from "react";
import { WritingView } from "../components/WritingView.js";
import { useProjectStore } from "../store/project-store.js";

export default function Write() {
  const init = useProjectStore((s) => s.init);
  const status = useProjectStore((s) => s.status);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="ps-writing-slot">
      {status === "loading" ? (
        <div className="ps-emptystate">Loading project…</div>
      ) : (
        <WritingView />
      )}
    </div>
  );
}
