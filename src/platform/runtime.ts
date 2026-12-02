// Minimal typings for the artifact runtime (window.claude.use), contract 0.2.99.
// Only the members this app calls. The platform-served .d.ts files are
// authoritative; keep these in step with them.

export type Unsub = () => void;

export interface DbError {
  code: string;
  message: string;
}

export interface DocSnap {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

export interface QuerySnap {
  docs: DocSnap[];
  size: number;
  empty: boolean;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

export interface Query {
  where(field: string, op: string, value: unknown): Query;
  orderBy(field: string, dir?: "asc" | "desc"): Query;
  limit(n: number): Query;
  get(): Promise<QuerySnap>;
  onSnapshot(next: (s: QuerySnap) => void, error?: (e: DbError) => void): Unsub;
}

export interface CollRef extends Query {
  path: string;
  doc(id?: string): DocRef;
}

export interface DocRef {
  id: string;
  path: string;
  get(): Promise<DocSnap>;
  set(data: Record<string, unknown>): Promise<void>;
  update(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: DocSnap) => void, error?: (e: DbError) => void): Unsub;
  collection(path: string): CollRef;
}

export interface DB {
  doc(path: string): DocRef;
  collection(path: string): CollRef;
}

export interface Viewer {
  id: string | null;
  name: string;
  avatarUrl: string;
  color: string;
  email: string | null;
  isOwner: boolean;
  canEdit: boolean;
}

export interface Profile {
  id: string;
  name: string;
  avatarUrl: string;
  color: string;
  isMe: boolean;
  guest: boolean;
}

export interface UserCap {
  isOwner(): Promise<boolean>;
  canEdit(): Promise<boolean>;
  can(name: string): Promise<boolean | null>;
  id(): Promise<string | null>;
  me(): Promise<Viewer>;
  profiles(ids: readonly string[]): Promise<Record<string, Profile>>;
  search(q: string): Promise<Profile[]>;
}

export interface Sender {
  peer: string;
  by: string | null;
  isMe: boolean;
  sameTab: boolean;
  kind: "viewer" | "agent";
  guest: boolean;
}

export interface RoomMessage extends Sender {
  topic: string;
  data?: unknown;
}

export interface Peer extends Sender {
  presence: Readonly<Record<string, unknown>>;
  updatedAt: number;
}

export interface PeersChange {
  peers: readonly Peer[];
  joined: readonly Peer[];
  left: readonly Peer[];
  updated: readonly Peer[];
}

export interface RoomCap {
  emit(topic: string, data?: unknown): Promise<void>;
  on(topic: string, handler: (m: RoomMessage) => void, onError?: (e: DbError) => void): Unsub;
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly Peer[];
  onPeers(handler: (c: PeersChange) => void, onError?: (e: DbError) => void): Unsub;
  connected(): boolean;
}

export interface UploadResult {
  id: string;
  url: string;
  sizeBytes: number;
  contentType: string;
}

export interface AssetsCap {
  upload(blob: Blob, options?: { type?: string }): Promise<UploadResult>;
  list(): Promise<{
    assets: { id: string; url: string; contentType: string; sizeBytes: number; createdAt: string }[];
    usage: { files: number; bytes: number; maxFiles: number; maxBytes: number };
  }>;
  delete(idOrUrl: string): Promise<{ deleted: boolean }>;
}

export type SampleInput = string | { role: "user" | "assistant"; content: string }[];
export interface SampleOptions {
  onText?: (p: { text: string; delta: string }) => void;
  signal?: AbortSignal;
  modelTier?: "quick" | "default" | "complex";
  cache?: boolean;
}
export interface SampleCap {
  (input: SampleInput, opts?: SampleOptions): Promise<{ text: string; truncated: boolean }>;
}

export interface DownloadsCap {
  save(req: { filename: string; data: string | Blob | ArrayBuffer }): Promise<{ status: "saved" | "delivered" }>;
}

export interface DesktopProcess {
  pid: Promise<number | null>;
  on(event: "exit" | "close", listener: (code: number | null, signal: string | null) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  kill(signal?: "SIGTERM" | "SIGKILL"): Promise<unknown>;
}

export interface DesktopCap {
  install: {
    state(): Promise<"available" | "installed" | "unavailable">;
    request(): Promise<"installed" | "cancelled" | "unavailable" | "failed">;
  };
  notification?: { show(o: { body: string }): Promise<void> };
  tray?: {
    set(o: {
      icon?: string;
      title?: string;
      toolTip?: string;
      iconIsTemplate?: boolean;
      menu?: { label?: string; type?: "normal" | "separator"; enabled?: boolean; href?: string; click?: () => void }[];
      click?: () => void;
    }): Promise<boolean>;
    remove(): Promise<void>;
  };
  app?: { dock: { setBadge(text: string): Promise<boolean> } };
  window?: { show(): Promise<void> };
  /** Installed app only, with "full-access": run a program on this computer. */
  childProcess?: {
    spawn(command: string, args?: string[], options?: { cwd?: string; env?: Record<string, string>; shell?: boolean }): DesktopProcess;
    exec(command: string, options?: { timeout?: number }): Promise<{ stdout: string; stderr: string; code: number | null }>;
  };
  os?: { platform(): Promise<string>; homedir(): Promise<string> };
  fs?: { exists(path: string): Promise<boolean> };
  permissions?: { state(name: string): Promise<string> };
}

export interface DictationCap {
  start(o?: { language?: string }): Promise<void>;
  stop(): Promise<void>;
  active(): boolean;
  onPartial(h: (e: { text: string }) => void): Unsub;
  onFinal(h: (e: { text: string }) => void): Unsub;
  onState(h: (e: { state: "idle" | "starting" | "listening" | "finishing"; reason?: string }) => void): Unsub;
}

/** Text to speech in a Claude voice (not offered to viewers outside the artifact's organization). */
export interface TtsCap {
  speak(text: string, o?: { voice?: string; rate?: number }): Promise<unknown>;
  stop(): Promise<unknown> | void;
  onState(h: (e: { state: "idle" | "starting" | "speaking" | "paused"; reason?: string }) => void): Unsub;
}

/** The viewer's own claude.ai connectors (Gmail, Google Calendar), called as the viewer. */
export interface McpCap {
  callTool(server: string, tool: string, input?: unknown): Promise<{ payload?: unknown; structuredContent?: unknown; content?: unknown }>;
  listTools?(server?: string): Promise<{
    servers: { server: string; kind?: string; authStatus: string; tools: { name: string; description: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }[] }[];
  }>;
  describeTool?(server: string, tool: string): Promise<{ inputSchema: unknown }>;
}

export interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

export interface Caps {
  db: DB | null;
  user: UserCap | null;
  room: RoomCap | null;
  assets: AssetsCap | null;
  sample: SampleCap | null;
  downloads: DownloadsCap | null;
  desktop: DesktopCap | null;
  dictation: DictationCap | null;
  tts: TtsCap | null;
  mcp: McpCap | null;
}

export const CAP_NAMES = ["db", "user", "room", "assets", "sample", "downloads", "desktop", "dictation", "tts", "mcp"] as const;

/** Resolve every capability once. Each may be null: design for absence. */
export async function loadCaps(rt: ClaudeRuntime): Promise<Caps> {
  const values = await Promise.all(CAP_NAMES.map((n) => rt.use(n).catch(() => null)));
  const out: Record<string, unknown> = {};
  CAP_NAMES.forEach((n, i) => (out[n] = values[i] ?? null));
  return out as unknown as Caps;
}
