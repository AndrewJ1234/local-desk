export type WorkspaceId = "today" | "code" | "notes" | "journal" | "finance";

export const WORKSPACES: { id: WorkspaceId; label: string; key: string }[] = [
  { id: "today", label: "Today", key: "1" },
  { id: "code", label: "Code", key: "2" },
  { id: "notes", label: "Notes", key: "3" },
  { id: "journal", label: "Journal", key: "4" },
  { id: "finance", label: "Finance", key: "5" },
];
