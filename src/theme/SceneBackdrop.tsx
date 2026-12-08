// The theme's pixel scene behind a page: faint and fading out toward the text ("subtle"),
// or at full strength. Renders nothing when the scene is off or the theme has none.
import { useEffect, useState } from "react";
import { on } from "../lib/events";
import { sceneFor } from "./scenes";
import { loadScene, loadTheme } from "./theme";

const current = () => {
  const level = loadScene();
  return { level, src: sceneFor(loadTheme(), level !== "off") };
};

export function SceneBackdrop() {
  const [scene, setScene] = useState(current);
  useEffect(() => on("theme-changed", () => setScene(current())), []);
  return scene.src ? <img className={`scene-backdrop ${scene.level}`} src={scene.src} alt="" aria-hidden /> : null;
}
