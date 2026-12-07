import { useState } from "react";
import * as api from "../lib/api";
import { useRefresh } from "../today/Card";
import { githubLabel, signInToGitHub } from "./signIn";

/** Status-bar text: the signed-in GitHub login, or "Sign in to GitHub". Both open the sign-in terminal. */
export function GitHubStatus() {
  // undefined until the first answer, so the label does not flash.
  const [login, setLogin] = useState<string | null | undefined>(undefined);
  useRefresh(() => void api.githubLogin().then(setLogin, () => setLogin(null)), 60_000);
  if (login === undefined) return null;
  return (
    <button
      className="statusbar-text-btn"
      title="Sign in or switch GitHub account"
      onMouseDown={(e) => e.preventDefault()}
      onClick={signInToGitHub}
    >
      {githubLabel(login)}
    </button>
  );
}
