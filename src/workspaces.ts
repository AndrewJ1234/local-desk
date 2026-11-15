export type WorkspaceId = "browser" | "today" | "code" | "notes" | "habits" | "finance";

export const WORKSPACES: { id: WorkspaceId; label: string; key: string }[] = [
  { id: "browser", label: "Browser", key: "1" },
  { id: "today", label: "Today", key: "2" },
  { id: "code", label: "Code", key: "3" },
  { id: "notes", label: "Notes", key: "4" },
  { id: "habits", label: "Habits", key: "5" },
  { id: "finance", label: "Finance", key: "6" },
];
