import { useEffect, useRef } from "react";
import { STATES, createSuite, suite } from "./suite/engine";

/*
  Mounts the 6,000-particle field (see suite/engine.js) and tells it which section is crossing the
  middle of the viewport. Blooms once the intro hands over to the site. Calls onReady(false) when WebGL
  isn't available, so sections can fall back to their plain DOM versions.
*/
export default function Suite({ className, onReady }) {
  const ref = useRef(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const engine = createSuite(ref.current, { reduce });
    if (!engine) {
      onReady?.(false);
      return undefined;
    }
    suite.engine = engine;
    onReady?.(true);

    const els = Object.keys(STATES)
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && engine.setState(e.target.id)),
      { rootMargin: "-49.5% 0px -49.5% 0px" }
    );
    els.forEach((el) => io.observe(el));

    const bloom = () => engine.bloom();
    if (window.__portfolioReady) bloom();
    else window.addEventListener("portfolio:ready", bloom);

    return () => {
      io.disconnect();
      window.removeEventListener("portfolio:ready", bloom);
      engine.destroy();
      if (suite.engine === engine) suite.engine = null;
    };
  }, [onReady]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
