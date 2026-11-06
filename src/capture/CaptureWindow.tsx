import * as api from "../lib/api";
import { CaptureInput } from "../today/CaptureInput";

export function CaptureWindow() {
  const hide = () => {
    void api.hideCapture();
  };

  return (
    <div className="capture-window">
      <CaptureInput autoFocus placeholder="Quick capture…" onSaved={hide} onCancel={hide} />
      <div className="capture-window-hint">Enter saves · Esc cancels</div>
    </div>
  );
}
