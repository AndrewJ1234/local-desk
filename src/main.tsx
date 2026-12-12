import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { CaptureWindow } from "./capture/CaptureWindow";
import "./styles.css";
import "./theme/pink.css";
import { initTheme } from "./theme/theme";
import { applyPrefs } from "./settings/prefs";

initTheme();
applyPrefs();

const label = "__TAURI_INTERNALS__" in globalThis ? getCurrentWindow().label : "main";
// The capture window is transparent (tauri.conf.json): its page background must be too.
if (label === "capture") document.documentElement.classList.add("capture-root");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  label === "capture" ? <CaptureWindow /> : <App />,
);
