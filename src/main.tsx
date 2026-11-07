import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { CaptureWindow } from "./capture/CaptureWindow";
import "./fonts.css";
import "./styles.css";

const label = "__TAURI_INTERNALS__" in globalThis ? getCurrentWindow().label : "main";

const render = () =>
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    label === "capture" ? <CaptureWindow /> : <App />,
  );

// xterm measures its cell size once, when it opens: load the mono face first so the grid
// fits the real glyphs. The file is local, so this costs milliseconds; render regardless.
void document.fonts.load('13px "IBM Plex Mono"').finally(render);
