import type { Threat } from "../lib/api";
import { hostOf } from "./address";

/** The block page's wording for a refused site. */
export function blockedText(threat: Threat, host: string) {
  return threat === "malware"
    ? { title: "Blocked: known malware site", why: `${host} is on a list of sites that spread malware. Opening it could harm your Mac.` }
    : { title: "Blocked: known scam site", why: `${host} is on a list of phishing sites that pose as real ones to steal passwords and card numbers.` };
}

/** Shown in the page area, in place of the page, when a tab was refused a known bad site. */
export function BlockedPage(props: { url: string; threat: Threat; onBack(): void; onOpenAnyway(): void }) {
  const host = hostOf(props.url) ?? props.url;
  const t = blockedText(props.threat, host);
  return (
    <div className="blocked" role="alert">
      <h2 className="blocked-title">{t.title}</h2>
      <p className="blocked-why">{t.why}</p>
      <p className="blocked-why">Checked on this Mac against bundled lists; nothing was sent anywhere.</p>
      <div className="blocked-actions">
        <button className="primary" autoFocus onClick={props.onBack}>Go back</button>
        <button className="blocked-anyway" onClick={props.onOpenAnyway}>Open anyway (this site, this session)</button>
      </div>
    </div>
  );
}
