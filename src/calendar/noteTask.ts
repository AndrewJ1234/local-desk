// Pure helpers tracking a Markdown task line that was sent to Apple Reminders.
export const MARKER = /\s<!-- reminder:([^ >]+) -->$/;

const OPEN_TASK = /^\s*- \[ \] (.*)$/;

export function taskText(line: string): string | null {
  const m = OPEN_TASK.exec(line);
  return m ? m[1].replace(MARKER, "") : null;
}

export function markerId(line: string): string | null {
  return MARKER.exec(line)?.[1] ?? null;
}

export function withMarker(line: string, id: string): string {
  return `${line} <!-- reminder:${id} -->`;
}

export function shouldSend(line: string): "already" | "send" | "not-task" {
  if (markerId(line) !== null) return "already";
  return taskText(line) === null ? "not-task" : "send";
}

export function tickDone(doc: string, doneIds: Set<string>): string {
  return doc
    .split("\n")
    .map((line) => {
      const id = markerId(line);
      return id !== null && doneIds.has(id) ? line.replace("- [ ] ", "- [x] ") : line;
    })
    .join("\n");
}
