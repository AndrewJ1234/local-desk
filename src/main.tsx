import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { CaptureWindow } from "./capture/CaptureWindow";
import "./styles.css";
import "./theme/pink.css";
import { initTheme } from "./theme/theme";

initTheme();

const label = "__TAURI_INTERNALS__" in globalThis ? getCurrentWindow().label : "main";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  label === "capture" ? <CaptureWindow /> : <App />,
);
