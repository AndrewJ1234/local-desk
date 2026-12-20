import type { Threat } from "../lib/api";
import { hostOf } from "./address";

/** Why a tab shows this page instead of the site: a known bad site, or no secure connection. */
export type Stop = Threat | "insecure";

/** The page's wording; after the tab's first page a refused bad site may be an iframe, so it
 * says the page tried to open it. */
export function blockedText(stop: Stop, host: string, first: boolean) {
  if (stop === "insecure")
    return {
      title: "This site has no secure connection",
      why: `${host} did not answer over https, so it was not loaded unencrypted. Others on your network could see or change what you send.`,
      note: "Load anyway uses http for this site until you quit.",
      anyway: "Load anyway (this site, this session)",
    };
  const who = first ? `${host} is` : `This page tried to open ${host}, which is`;
  const note = "Checked on this Mac against bundled lists; nothing was sent anywhere.";
  const anyway = "Open anyway (this site, this session)";
  return stop === "malware"
    ? { title: "Blocked: known malware site", why: `${who} on a list of sites that spread malware. Opening it could harm your Mac.`, note, anyway }
    : { title: "Blocked: known scam site", why: `${who} on a list of phishing sites that pose as real ones to steal passwords and card numbers.`, note, anyway };
}

/** Shown in the page area, in place of the page, when a tab stopped before loading a site. */
export function BlockedPage(props: { url: string; stop: Stop; first: boolean; onBack(): void; onOpenAnyway(): void }) {
  const host = hostOf(props.url) ?? props.url;
  const t = blockedText(props.stop, host, props.first);
  return (
    <div className="blocked" role="alert">
      <h2 className="blocked-title">{t.title}</h2>
      <p className="blocked-why">{t.why}</p>
      <p className="blocked-why">{t.note}</p>
      <div className="blocked-actions">
        <button className="primary" autoFocus onClick={props.onBack}>Go back</button>
        <button className="blocked-anyway" onClick={props.onOpenAnyway}>{t.anyway}</button>
      </div>
    </div>
  );
}
