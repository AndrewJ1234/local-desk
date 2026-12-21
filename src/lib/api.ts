import { invoke } from "@tauri-apps/api/core";
import type { BrowserData, SpaceColor } from "../browser/tabs";
import type { DayCounts } from "../review/numbers";

export type { DayCounts } from "../review/numbers";

export interface Settings {
  project_dir: string | null;
  capture_shortcut: string;
  launch_at_login: boolean;
  dictation_shortcut: string;
  nudge_enabled: boolean;
  nudge_time: string;
  screen_time_paused: boolean;
  /** Typed into a new terminal by the sparkle button. */
  ai_command: string;
  onboarded: boolean;
  weather_cities: City[];
}
export interface Entry {
  name: string;
  path: string;
  is_dir: boolean;
  modified_ms: number;
}
export interface FileHit {
  path: string;
  rel: string;
  root: "project" | "notes";
  /** The folder `rel` is relative to: the notes folder or a project folder. */
  base: string;
}
export interface NoteMeta {
  path: string;
  rel: string;
  modified_ms: number;
}

export const getSettings = () => invoke<Settings>("get_settings");
export const setProjectDir = (path: string) => invoke<string>("set_project_dir", { path });
export const listDir = (path: string) => invoke<Entry[]>("list_dir", { path });
export const listNotes = () => invoke<NoteMeta[]>("list_notes");
/** File names in notes and in each of `projects` (the open Code project folders). */
export const listFiles = (projects: string[]) => invoke<FileHit[]>("list_files", { projects });
export interface CodeHit {
  path: string;
  rel: string;
  base: string;
  /** 1-based. */
  line: number;
  /** The line without leading spaces, cut at 200 characters. */
  text: string;
}
/** Plain-text, case-insensitive search of the files of `projects`; at most 300 lines. */
export const searchCode = (projects: string[], query: string) =>
  invoke<CodeHit[]>("search_code", { projects, query });
export const readText = (path: string) => invoke<string>("read_text", { path });
export const writeText = (path: string, content: string) =>
  invoke<void>("write_text", { path, content });
export const setZoom = (factor: number) => invoke<void>("set_zoom", { factor });
export const createNote = (name: string) => invoke<string>("create_note", { name });
export const createNoteInFolder = (folder: string, name: string) => invoke<string>("create_note_in_notes_folder", { folder, name });
export const createNotesFolder = (name: string) => invoke<void>("create_notes_folder", { name });
export const listNotesFolders = () => invoke<string[]>("list_notes_folders");
/** Creates an empty file at `rel` (e.g. "src/a.ts") in the open project; returns its path. */
export const createProjectFile = (rel: string) => invoke<string>("create_project_file", { rel });
/** A Rust command error as text: `{ Forbidden: "…" }` → "…"; strings and Errors as they are. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object") {
    const values = Object.values(e);
    if (values.length === 1 && typeof values[0] === "string") return values[0];
  }
  return String(e);
}

// Attachments (src-tauri/src/attachments.rs). Paths and names go in percent-encoded headers.
export interface Attached {
  lines: string[];
  errors: string[];
}
/** ⌘V: sends the file's bytes; images get a "Pasted image …" name, other files keep theirs. */
export const attachBytes = async (note: string, file: File): Promise<string> =>
  invoke<string>("attach_bytes", new Uint8Array(await file.arrayBuffer()), {
    headers: {
      "x-note": encodeURIComponent(note),
      "x-mime": encodeURIComponent(file.type),
      ...(!file.type.startsWith("image/") && file.name && { "x-name": encodeURIComponent(file.name) }),
    },
  });
export const attachDrop = (ticket: number, note: string) => invoke<Attached>("attach_drop", { ticket, note });
export const attachPick = (note: string) => invoke<Attached>("attach_pick", { note });
export const attachmentData = (note: string, link: string) => invoke<string>("attachment_data", { note, link });
export const openAttachment = (note: string, link: string) => invoke<void>("open_attachment", { note, link });
/** A Finder drop on the window; x and y are physical pixels. Nothing is copied until attachDrop. */
export interface Dropped {
  ticket: number;
  x: number;
  y: number;
  count: number;
}
export const onAttachDropped = (cb: (d: Dropped) => void): Promise<UnlistenFn> =>
  listen<Dropped>("attach://dropped", (e) => cb(e.payload));

/** Shows the macOS Share menu with the note's text at (x, y) in webview pixels. */
export const shareNote = (path: string, x: number, y: number) => invoke<void>("share_note", { path, x, y });

/** Moves a note (a .md file in the notes folder) to the macOS Trash. */
export const trashNote = (path: string) => invoke<void>("trash_note", { path });

export interface Capture {
  time: string;
  text: string;
  line: number;
}
export const capture = (text: string) => invoke<Capture | null>("capture", { text });
export const todayCaptures = () => invoke<Capture[]>("today_captures");
export const todayPath =() => invoke<string>("today_path");

import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface TermInfo {
  id: number;
  cwd: string;
}
export const termSpawn = (cols: number, rows: number, cwd?: string) =>
  invoke<TermInfo>("term_spawn", { cols, rows, cwd: cwd ?? null });
export const termWrite = (id: number, data: string) => invoke<void>("term_write", { id, data });
export const termResize = (id: number, cols: number, rows: number) =>
  invoke<void>("term_resize", { id, cols, rows });
export const termKill = (id: number) => invoke<void>("term_kill", { id });
/** All terminals' output; register before `termSpawn` so no early output is missed. */
export const onTermOutput = (cb: (id: number, data: string) => void): Promise<UnlistenFn> =>
  listen<{ id: number; data: string }>("term://output", (e) => cb(e.payload.id, e.payload.data));
export const onTermExit = (cb: (id: number) => void): Promise<UnlistenFn> =>
  listen<{ id: number }>("term://exit", (e) => cb(e.payload.id));

export const setCaptureShortcut = (accel: string) =>
  invoke<void>("set_capture_shortcut", { accel });
export const hideCapture = () => invoke<void>("hide_capture");

// Note index (read-only). Paths are absolute; `excerpt` marks matches with \u0001…\u0002.
export interface Hit {
  path: string;
  line: number;
  kind: "note" | "capture";
  date_ms: number;
  title: string;
  excerpt: string;
}
export interface SimilarHit extends Hit {
  shared: string[];
}
export interface Connections {
  links_in: Hit[];
  similar: SimilarHit[];
}
export interface GraphNode {
  id: string;
  label: string;
  kind: "note" | "capture" | "tag";
  path: string | null;
  line: number | null;
  degree: number;
}
export interface GraphEdge {
  source: string;
  target: string;
  kind: "link" | "tag" | "similar";
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
export const searchThoughts = (query: string, fromMs?: number, toMs?: number) =>
  invoke<Hit[]>("search_thoughts", { query, fromMs: fromMs ?? null, toMs: toMs ?? null });
export const noteConnections = (path: string) => invoke<Connections>("note_connections", { path });
export const thoughtGraph = () => invoke<Graph>("thought_graph");
export const subjectTimeline = (subject: string) => invoke<Hit[]>("subject_timeline", { subject });
/** Fires after the index finished a sync that changed something. */
export const onIndexChanged = (cb: () => void): Promise<UnlistenFn> =>
  listen("index://changed", () => cb());

// Dictation model (on-device Whisper). The download is the app's only network call, run in Rust.
export type ModelStatus =
  | { state: "missing" }
  | { state: "ready" }
  | { state: "downloading"; done: number; total: number };
export const modelStatus = () => invoke<ModelStatus>("model_status");
export const modelDownload = () => invoke<void>("model_download");
export const modelCancel = () => invoke<void>("model_cancel");
export const modelDelete = () => invoke<void>("model_delete");
export const onModelProgress = (cb: (done: number, total: number) => void): Promise<UnlistenFn> =>
  listen<[number, number]>("model://progress", (e) => cb(e.payload[0], e.payload[1]));
export const onModelDone = (cb: (ok: boolean, error: string | null) => void): Promise<UnlistenFn> =>
  listen<{ ok: boolean; error: string | null }>("model://done", (e) => cb(e.payload.ok, e.payload.error));
export const setDictationShortcut = (accel: string) => invoke<void>("set_dictation_shortcut", { accel });
export const setAiCommand = (command: string) => invoke<void>("set_ai_command", { command });
export const setOnboarded = () => invoke<void>("set_onboarded");
export const setLaunchAtLogin = (enabled: boolean) => invoke<void>("set_launch_at_login", { enabled });
export const setNudge = (enabled: boolean, time: string) => invoke<void>("set_nudge", { enabled, time });
export const micOpenSettings = () => invoke<void>("mic_open_settings");

// Dictation sessions. Audio stays in Rust; only text arrives here.
export const dictationStart = () => invoke<void>("dictation_start");
export const dictationStop = () => invoke<void>("dictation_stop");
export const onDictationPartial = (cb: (text: string) => void): Promise<UnlistenFn> =>
  listen<string>("dictation://partial", (e) => cb(e.payload));
export const onDictationFinal = (cb: (text: string) => void): Promise<UnlistenFn> =>
  listen<string>("dictation://final", (e) => cb(e.payload));
export interface DictationStopped {
  reason: "user" | "silence" | "error";
  message: string | null;
}
export const onDictationStopped = (cb: (s: DictationStopped) => void): Promise<UnlistenFn> =>
  listen<DictationStopped>("dictation://stopped", (e) => cb(e.payload));
export const onNudgeOpen = (cb: () => void): Promise<UnlistenFn> => listen("nudge://open", () => cb());
/** Every File/View menu action: the ids in src/actions.json. */
export const onMenuApp = (cb: (id: string) => void): Promise<UnlistenFn> =>
  listen<string>("menu://app", (e) => cb(e.payload));
/** Browser menu items (location, reload, back, forward, space-1..space-9). */
export const onMenuBrowser = (cb: (id: string) => void): Promise<UnlistenFn> =>
  listen<string>("menu://browser", (e) => cb(e.payload));
/** The Browser menu's keys are on only while the Browser is showing. */
export const menuBrowserKeys = (on: boolean) => invoke<void>("menu_browser_keys", { on });

// Habits (step 4). Screen time is measured in Rust; only daily totals per app/site arrive here.
export interface Habit {
  id: number;
  name: string;
  note: string;
  kind: "marked" | "measured";
  rhythm: "daily" | "weekly";
  goal: number;
  direction: "less" | "limit" | "more" | null;
  limit_min: number | null;
  targets: string[];
  archived: boolean;
}
export interface UsageRow {
  day: string;
  app: string;
  /** A site's registrable domain, or for big-app · Code rows the project folder name; empty when neither. */
  domain: string;
  seconds: number;
}
export interface HabitsData {
  marks: [number, string][];
  usage: UsageRow[];
}
export const habitsList = () => invoke<Habit[]>("habits_list");
export const habitSave = (habit: Habit) => invoke<number>("habit_save", { habit });
export const habitArchive = (id: number) => invoke<void>("habit_archive", { id });
export const habitDelete = (id: number) => invoke<void>("habit_delete", { id });
export const habitMark = (id: number, day: string, on: boolean) => invoke<void>("habit_mark", { id, day, on });
export const habitsData = (from: string, to: string) => invoke<HabitsData>("habits_data", { from, to });
export const screenPause = (on: boolean) => invoke<void>("screen_pause", { on });
export const screenDeleteDay = (day: string) => invoke<void>("screen_delete_day", { day });
export const blocklistGet = () => invoke<string[]>("blocklist_get");
export const blocklistSet = (domains: string[]) => invoke<void>("blocklist_set", { domains });
export const screenWorkspace = (label: string) => invoke<void>("screen_workspace", { label });

// Finance (step 5, part 1). Purchases stay in money.sqlite on this Mac.
export interface MoneyEntry {
  id: number;
  day: string;
  time: string;
  item: string;
  cents: number;
  account: string;
  /** Who owes the owner this money; "" = nobody. */
  owed_by: string;
}
export interface NewMoneyEntry {
  day: string;
  item: string;
  cents: number;
  account: string;
  owed_by: string;
}
export interface MoneyData {
  entries: MoneyEntry[];
  accounts: string[];
  budget_cents: number | null;
}
export const moneyData = (from: string, to: string) => invoke<MoneyData>("money_data", { from, to });
export const moneyAdd = (entries: NewMoneyEntry[]) => invoke<void>("money_add", { entries });
export const moneyDelete = (id: number) => invoke<void>("money_delete", { id });
export const moneyAccountsSet = (names: string[]) => invoke<void>("money_accounts_set", { names });
export const moneyBudgetSet = (cents: number | null) => invoke<void>("money_budget_set", { cents });

// Investing (step 5, part 2). Trades stay in money.sqlite; Rust fetches prices by ticker only.
export interface Trade {
  id: number;
  at: string;
  kind: "buy" | "sell";
  ticker: string;
  shares_e4: number;
  price_cents: number;
  account: string;
}
export type NewTrade = Omit<Trade, "id">;
export interface Price {
  ticker: string;
  cents: number;
  /** Previous trading day's close; null if unknown. */
  prev_cents: number | null;
  fetched_at: string;
}
export interface InvestData {
  trades: Trade[];
  prices: Price[];
}
export const investData = () => invoke<InvestData>("invest_data");
export const investAdd = (trades: NewTrade[]) => invoke<void>("invest_add", { trades });
export const investDelete = (id: number) => invoke<void>("invest_delete", { id });
export const investRefresh = () => invoke<Price[]>("invest_refresh");

// Today cards. Rust fetches public data only (city name or city coordinates; fixed news feeds).
export interface City {
  label: string;
  lat: number;
  lon: number;
}
/** One forecast day; temperatures in °C (the view converts). */
export interface Day {
  /** `YYYY-MM-DD` in the city's own time. */
  date: string;
  high_c: number;
  low_c: number;
  code: number;
  condition: string;
  /** Highest hourly rain chance that day, in percent. */
  rain_pct: number | null;
  /** Highest "feels like" temperature, °C. */
  feels_c: number | null;
  wind_kmh: number | null;
  /** `HH:MM` in the city's own time. */
  sunrise: string | null;
  sunset: string | null;
  /** 24 hourly values (°C, %); shorter if the answer was. */
  hour_temps_c: (number | null)[];
  hour_rain: (number | null)[];
}
export interface Weather {
  temp_c: number;
  code: number;
  condition: string;
  rain: string | null;
  /** Today first, then the next days (up to 7). */
  days: Day[];
  fetched_at: string;
}
export interface CityWeather {
  city: City;
  /** null when the forecast could not be fetched and nothing is cached. */
  now: Weather | null;
}
export interface Headline {
  title: string;
  link: string;
  source: string;
  /** Unix seconds. */
  published: number | null;
}
/** Every saved city, first = the glance city. */
export const todayWeather = () => invoke<CityWeather[]>("today_weather");
export const weatherFindCity = (name: string) => invoke<City[]>("weather_find_city", { name });
/** Replaces the city list (at most 8; order kept). */
export const weatherSetCities = (cities: City[]) => invoke<void>("weather_set_cities", { cities });
/** Today news tabs; must match `GROUPS` in src-tauri/src/markets/news.rs. */
export type NewsGroup = "markets" | "tech" | "finance" | "world" | "science" | "ai";
export const todayNews = (group: NewsGroup) => invoke<Headline[]>("today_news", { group });
export const tickerNews = (tickers: string[]) => invoke<Record<string, Headline[]>>("ticker_news", { tickers });
/** One local-AI line for a held ticker ("" when it has no headlines). Rejects with UI text. */
export const tickerSummary = (ticker: string, pct: number | null) => invoke<string>("ticker_summary", { ticker, pct });

// Browser workspace: child webviews in the main window, placed over the page area (CSS px).
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface BrowserPage {
  id: number;
  url: string;
  /** null when a load finished; the page title when it changed. */
  title: string | null;
}
export const browserOpen = (id: number, input: string, rect: Rect) =>
  invoke<void>("browser_open", { id, input, rect });
/** `null` hides the tab. */
export const browserPlace = (id: number, rect: Rect | null) =>
  invoke<void>("browser_place", { id, rect });
export const browserGo = (id: number, input: string) => invoke<void>("browser_go", { id, input });
export const browserNav = (id: number, action: "back" | "forward" | "reload") =>
  invoke<void>("browser_nav", { id, action });
export const browserAdblockSite = (host: string, off: boolean) =>
  invoke<BrowserData>("browser_adblock_site", { host, off });
export const browserData = () => invoke<BrowserData>("browser_data");
export const browserSpaceAdd = (name: string, color: SpaceColor) =>
  invoke<BrowserData>("browser_space_add", { name, color });
export const browserSpaceRename = (id: number, name: string) =>
  invoke<BrowserData>("browser_space_rename", { id, name });
export const browserSpaceDelete = (id: number) => invoke<BrowserData>("browser_space_delete", { id });
export const browserTabAdd = (space: number, at: number, url: string) =>
  invoke<BrowserData>("browser_tab_add", { space, at, url });
export const browserTabDelete = (id: number) => invoke<BrowserData>("browser_tab_delete", { id });
export const browserTabSeen = (id: number) => invoke<BrowserData>("browser_tab_seen", { id });
export const browserTabKeep = (id: number, keep: boolean) =>
  invoke<BrowserData>("browser_tab_keep", { id, keep });
export const browserSave = (tab: number, folder: number | null, newFolder: string | null, thought: string) =>
  invoke<BrowserData>("browser_save", { tab, folder, newFolder, thought });
export const browserPageDelete = (id: number) => invoke<BrowserData>("browser_page_delete", { id });
export const browserFolderRename = (id: number, name: string) =>
  invoke<BrowserData>("browser_folder_rename", { id, name });
export const browserFolderDelete = (id: number) => invoke<BrowserData>("browser_folder_delete", { id });
export const browserClose = (id: number) => invoke<void>("browser_close", { id });
export const browserFocusMain = () => invoke<void>("browser_focus_main");
export const browserVisible = (id: number | null) => invoke<void>("browser_visible", { id });
export const onBrowserPage = (cb: (p: BrowserPage) => void): Promise<UnlistenFn> =>
  listen<BrowserPage>("browser://page", (e) => cb(e.payload));
export type Threat = "malware" | "phishing";
/** A tab was refused a known malware or scam site; `first`: as its first page (else maybe an iframe). */
export interface BrowserBlocked {
  id: number;
  url: string;
  threat: Threat;
  first: boolean;
}
export const onBrowserBlocked = (cb: (b: BrowserBlocked) => void): Promise<UnlistenFn> =>
  listen<BrowserBlocked>("browser://blocked", (e) => cb(e.payload));
/** A tab's https load found no secure connection (TLS failure or nothing on https). */
export const onBrowserInsecure = (cb: (b: { id: number; url: string }) => void): Promise<UnlistenFn> =>
  listen<{ id: number; url: string }>("browser://insecure", (e) => cb(e.payload));
/** Loads the tab's address over http; its host stays allowed until the app quits. */
export const browserAllowHttp = (id: number, url: string) => invoke<void>("browser_allow_http", { id, url });
/** Opens a blocked host anyway until the app quits. */
export const browserAllowSite = (host: string) => invoke<void>("browser_allow_site", { host });
/** A tab went Back past its first page: Rust cleared its stored address. */
export const onBrowserStart = (cb: (id: number) => void): Promise<UnlistenFn> =>
  listen<number>("browser://start", (e) => cb(e.payload));

export interface Worktree {
  path: string;
  branch: string | null;
  current: boolean;
}
export interface GitStatus {
  branch: string | null;
  head: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  on_branch: number;
  worktrees: Worktree[];
}
export interface Commit {
  hash: string;
  parents: string[];
  subject: string;
  author: string;
  /** Unix seconds. */
  time: number;
  pushed: boolean;
}
/** `null` when the project folder is not a git repository. */
export const gitStatus = () => invoke<GitStatus | null>("git_status");
export const gitLog = (limit: number) => invoke<Commit[]>("git_log", { limit });
export const gitIgnored = (dir: string) => invoke<string[]>("git_ignored", { dir });
export interface GitChange {
  /** Absolute path of a changed file (or of an untracked folder). */
  path: string;
  /** M modified, A added or renamed to, U untracked, D deleted, ! conflict. */
  kind: "M" | "A" | "U" | "D" | "!";
}
/** Changed files in the active project; empty when it is not a git repository. */
export const gitChanges = () => invoke<GitChange[]>("git_changes");
/** The signed-in GitHub login from gh's config; `null` when signed out. Never the token. */
export const githubLogin = () => invoke<string | null>("github_login");
export const notesWithText = (text: string) => invoke<string[]>("notes_with_text", { text });

/** Starts (or reuses) a language server for a Code project. Rejects "missing: …", "forbidden: …" or "failed: …". */
export const lspStart = (language: string, root: string) => invoke<number>("lsp_start", { language, root });
export const lspSend = (id: number, body: string) => invoke<void>("lsp_send", { id, body });
export const lspStop = (id: number) => invoke<void>("lsp_stop", { id });

export type Script = { kind: "npm" | "pnpm" | "yarn" | "cargo" | "make" | "sh"; name: string; dir: string };
export const runScripts = (root: string) => invoke<Script[]>("run_scripts", { root });

export type UpdateInfo = { version: string; notes: string | null };
/** The newer release, or `null` when this app is up to date. */
export const updateCheck = () => invoke<UpdateInfo | null>("update_check");
/** Downloads and installs the update; the app restarts on success. */
export const updateInstall = () => invoke<void>("update_install");

export interface TableRow { path: string; rel: string; folder: string; modified_ms: number; created_ms: number; text: string; props: [string, string][] }
export const notesTable = () => invoke<TableRow[]>("notes_table");

// Mac Calendar + Reminders (EventKit, local only). Fields are snake_case as Rust sends them.
export type Access = "notdetermined" | "granted" | "denied";
export interface CalEvent { id: string; title: string; start_ms: number; end_ms: number; all_day: boolean; calendar_id: string; calendar: string; notes: string }
export interface CalReminder { id: string; title: string; due_ms: number | null; due_has_time: boolean; completed: boolean; list_id: string; list: string; notes: string }
export interface CalSource { id: string; title: string; writable: boolean; is_default: boolean; kind: "event" | "reminder" }
export interface DayView { events: CalEvent[]; reminders: CalReminder[] }
export const calendarStatus = () => invoke<Access>("calendar_status");
export const calendarRequestAccess = () => invoke<Access>("calendar_request_access");
export const calendarOpenSettings = () => invoke<void>("calendar_open_settings");
export const calendarDay = (startMs: number, endMs: number) => invoke<DayView>("calendar_day", { startMs, endMs });
export const calendarSources = () => invoke<CalSource[]>("calendar_sources");
/** Creates when `id` is empty, else updates. Ids change when the start moves: reload after. */
export const eventSave = (event: CalEvent) => invoke<CalEvent>("event_save", { event });
export const eventDelete = (id: string) => invoke<void>("event_delete", { id });
export const reminderSave = (reminder: CalReminder) => invoke<CalReminder>("reminder_save", { reminder });
export const reminderListCreate = (title: string) => invoke<CalSource>("reminder_list_create", { title });
export const reminderSetDone = (id: string, done: boolean) => invoke<void>("reminder_set_done", { id, done });
export const reminderDelete = (id: string) => invoke<void>("reminder_delete", { id });
/** Which of `ids` are completed reminders. */
export const remindersDone = (ids: string[]) => invoke<string[]>("reminders_done", { ids });
/** Opens or creates `meetings/<date> <title>.md` in the notes folder; returns its path. */
export const meetingNote = (date: string, title: string) => invoke<string>("meeting_note", { date, title });

// Weekly Review. Local AI only (Ollama, loopback, Rust side); week starts are Monday ISO dates.
export interface ReviewRule {
  rule: string;
  why: string;
  source: string;
}
export interface ReviewNote {
  week: string;
  summary: string;
  numbers: string[];
  rules: ReviewRule[];
  added: string[];
  dismissed: string[];
}
export const reviewCounts = (from: string, to: string) => invoke<DayCounts[]>("review_counts", { from, to });
export const reviewLoad = (weekStart: string) => invoke<ReviewNote | null>("review_load", { weekStart });
export const reviewSummary = (weekStart: string, numbers: string[], facts: string[], regenerate: boolean) =>
  invoke<ReviewNote>("review_summary", { weekStart, numbers, facts, regenerate });
export const reviewRule = (weekStart: string, rule: string, add: boolean) =>
  invoke<ReviewNote>("review_rule", { weekStart, rule, add });
/** One kept earlier version of a note; `at` is local "YYYY-MM-DDTHH:MM:SS", `who` the change that replaced it. */
export interface NoteVersion {
  id: string;
  who: string;
  at: string;
}
/** Versions of a note, newest first. */
export const historyList = (path: string) => invoke<NoteVersion[]>("history_list", { path });
export const historyRead = (path: string, id: string) => invoke<string>("history_read", { path, id });
export const historyRestore = (path: string, id: string) => invoke<void>("history_restore", { path, id });
export const aboutMeOpen = () => invoke<string>("about_me_open");
export const aboutMeStatus = () => invoke<{ rules: number; cut: boolean } | null>("about_me_status");
