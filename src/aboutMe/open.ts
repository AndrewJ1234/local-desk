import * as api from "../lib/api";
import { shell } from "../shell/actions";
import { openPane } from "../shell/panes";

/** Opens notes/About me.md in the editor (created from a template if missing). */
export async function openAboutMe(): Promise<void> {
  try {
    const path = await api.aboutMeOpen();
    shell.switchWorkspace("notes");
    openPane("notes", { kind: "editor", path });
  } catch (e) {
    window.alert(api.errorText(e));
  }
}
