import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shell } from "../shell/actions";
import { TOUR_STEPS, escSkips, placeFor } from "./tour";

export function Tour() {
  const [i, setI] = useState<number | null>(null);
  const [pos, setPos] = useState({ top: 64, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const home = useRef(shell.activeWorkspace()); // where the user was when the tour started; restored on close
  const step = i === null ? null : TOUR_STEPS[i];
  const open = i !== null;
  const close = () => {
    setI(null);
    shell.switchWorkspace(home.current);
  };

  useEffect(() => {
    const start = () => {
      home.current = shell.activeWorkspace();
      setI(0);
    };
    window.addEventListener("tour:start", start);
    return () => window.removeEventListener("tour:start", start);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.key === "Escape" && escSkips(t, e.defaultPrevented)) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useLayoutEffect(() => {
    if (!step) return;
    if (step.workspace) shell.switchWorkspace(step.workspace);
    let el: Element | null = null;
    const place = () => {
      const pop = ref.current;
      if (!pop) return;
      setPos(placeFor(el?.getBoundingClientRect() ?? null, { w: pop.offsetWidth, h: pop.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }));
    };
    // Two frames: React commits the switch, then dockview paints the new anchor.
    let f2 = 0;
    const f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => {
        el = document.querySelector(step.anchor);
        el?.classList.add("tour-target");
        place();
      });
    });
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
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
