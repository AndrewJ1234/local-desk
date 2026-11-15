import { useEffect, useRef, type ReactNode } from "react";

export type CardVariant = "panel" | "group";

/** One Today card: a panel (compact view) or a titled group (list view). Children are `<li>` rows. */
export function Card({ variant, title, meta, children }: { variant: CardVariant; title: ReactNode; meta?: ReactNode; children: ReactNode }) {
  const head = (
    <>
      {title} {meta !== undefined && <span className="card-meta">{meta}</span>}
    </>
  );
  return variant === "panel" ? (
    <section className="panel">
      <h2>{head}</h2>
      <ul className="card-rows">{children}</ul>
    </section>
  ) : (
    <>
      <h2 className="group-title">{head}</h2>
      <ul className="group card-rows">{children}</ul>
    </>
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
