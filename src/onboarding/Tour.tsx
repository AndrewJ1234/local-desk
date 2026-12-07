import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shell } from "../shell/actions";
import { TOUR_STEPS, placeFor } from "./tour";

export function Tour() {
  const [i, setI] = useState<number | null>(null);
  const [pos, setPos] = useState({ top: 64, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const step = i === null ? null : TOUR_STEPS[i];
  const close = () => setI(null);

  useEffect(() => {
    const start = () => setI(0);
    window.addEventListener("tour:start", start);
    return () => window.removeEventListener("tour:start", start);
  }, []);

  useEffect(() => {
    if (i === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i === null]);

  useLayoutEffect(() => {
    if (!step) return;
    if (step.workspace) shell.switchWorkspace(step.workspace);
    const el = document.querySelector(step.anchor);
    el?.classList.add("tour-target");
    const place = () => {
      const pop = ref.current;
      if (!pop) return;
      setPos(placeFor(el?.getBoundingClientRect() ?? null, { w: pop.offsetWidth, h: pop.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }));
    };
    place();
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      el?.classList.remove("tour-target");
    };
  }, [i]);

  if (i === null || !step) return null;
  const last = i === TOUR_STEPS.length - 1;
  return (
    <div ref={ref} className="tour-pop" role="dialog" aria-label={step.title} style={pos}>
      <div className="tour-title">{step.title}</div>
      <div className="tour-body">{step.body}</div>
      <div className="tour-foot">
        <span className="tour-count">{i + 1} of {TOUR_STEPS.length}</span>
        {i > 0 && <button className="tour-link" onClick={() => setI(i - 1)}>Back</button>}
        <button className="tour-link" onClick={close}>Skip</button>
        <button className="tour-next" onClick={() => (last ? close() : setI(i + 1))}>{last ? "Done" : "Next"}</button>
      </div>
    </div>
  );
}
