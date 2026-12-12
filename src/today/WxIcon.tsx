import type { ReactElement } from "react";
import type { Sky } from "./weather";

// Colored weather icons (16-unit grid): yellow sun, grey cloud, blue rain. Colors live in styles.css (.wx-*).
const CLOUD = "M4.5 12.5h7a2.6 2.6 0 0 0 .3-5.2A3.6 3.6 0 0 0 4.9 7a2.8 2.8 0 0 0-.4 5.5z";
const RAYS = "M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1";
const Cloud = ({ up = false }: { up?: boolean }) => <path className="wx-cloud" d={CLOUD} transform={up ? "translate(0 -2)" : undefined} />;

const PARTS: Record<Sky, ReactElement> = {
  sun: (
    <>
      <circle className="wx-sun" cx="8" cy="8" r="3" />
      <path className="wx-sun-ray" d={RAYS} />
    </>
  ),
  partly: (
    <>
      <circle className="wx-sun" cx="10.5" cy="5.5" r="2.6" />
      <Cloud />
    </>
  ),
  cloud: <Cloud />,
  fog: (
    <>
      <Cloud up />
      <path className="wx-fog" d="M3.5 13h9M5 15h6" />
    </>
  ),
  rain: (
    <>
      <Cloud up />
      <path className="wx-drop" d="M5.5 12l-.8 2.4M8.5 12l-.8 2.4M11.5 12l-.8 2.4" />
    </>
  ),
  snow: (
    <>
      <Cloud up />
      <g className="wx-snow">
        <circle cx="5.5" cy="13" r=".9" />
        <circle cx="8.5" cy="14.5" r=".9" />
        <circle cx="11.5" cy="13" r=".9" />
      </g>
    </>
  ),
  storm: (
    <>
      <Cloud up />
      <path className="wx-bolt" d="M8.6 10.5 6.8 13.3h1.8l-1 2.4 2.6-3.4H8.4l1.2-1.8z" />
    </>
  ),
};

export function WxIcon({ sky, size = 16 }: { sky: Sky; size?: number }) {
  return (
    <svg className="wx" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {PARTS[sky]}
    </svg>
  );
}
