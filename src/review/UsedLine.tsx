import { openAboutMe } from "../aboutMe/open";

export type AboutMeStatus = { rules: number; cut: boolean } | null;

/** Faint line under the summary: the review's AI read the About me note. Click opens it. */
export function UsedLine({ status }: { status: AboutMeStatus }) {
  if (!status) return null;
  const text = status.cut
    ? "Used About me (first 2,000 chars)"
    : `Used About me · ${status.rules} ${status.rules === 1 ? "rule" : "rules"}`;
  return (
    <button className="review-used" onClick={() => void openAboutMe()}>
      {text}
    </button>
  );
}
