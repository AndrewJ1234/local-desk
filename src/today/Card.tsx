import { useEffect, useRef, type ReactNode } from "react";

/** One Today section: a small label (with optional meta on the right) over `<li>` rows. No box. */
export function Card({ title, meta, className, children }: { title: ReactNode; meta?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={className ? `today-sec ${className}` : "today-sec"}>
      <h2 className="today-label">
        {title}
        {meta !== undefined && <span className="card-meta">{meta}</span>}
      </h2>
      <ul className="card-rows">{children}</ul>
    </section>
  );
}

/** Runs `load` now, every `ms`, and when the window gets focus again. Rust caches, so this is cheap. */
export function useRefresh(load: () => void, ms: number) {
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => {
    const run = () => fn.current();
    run();
    const t = window.setInterval(run, ms);
    window.addEventListener("focus", run);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", run);
    };
  }, [ms]);
}
