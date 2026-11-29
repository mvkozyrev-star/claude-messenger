// Your own connectors from Messenger: put something in your Google Calendar,
// or send (or draft) an email from your Gmail. Each call runs as the person
// using the page, with their own claude.ai connectors; Messenger stores
// nothing about it and keeps no addresses. Outside guests, and anyone without
// the connector, don't get the buttons or get a note on how to add it.

import { signal } from "@preact/signals";
import * as S from "./store";

export const CALENDAR = "Google Calendar";
export const MAIL = "Gmail";

/** Whether this page can reach connectors at all. */
export function hasConnectors(): boolean {
  return !!S.platform()?.caps.mcp;
}

/** What the open dialog is for, and what it starts with. */
export interface ActionStart {
  kind: "event" | "mail" | "any";
  conv: string;
  title: string;
  text: string;
}
export const actionOpen = signal<ActionStart | null>(null);

export function startAction(kind: ActionStart["kind"], conv: string, text = "") {
  const c = S.convs.value[conv];
  const title = text ? firstLine(text) : c ? S.convTitle(c) : "";
  actionOpen.value = { kind, conv, title, text };
}

function firstLine(t: string): string {
  const l = t.replace(/@\[[^\]]+\]/g, (m) => `@${S.nameOf(m.slice(2, -1))}`).split("\n").find((x) => x.trim()) ?? "";
  return l.replace(/[*_`#>]/g, "").trim().slice(0, 120);
}

/** A message's text made readable outside Messenger (mentions as names, no Markdown marks). */
export function plain(t: string): string {
  return t
    .replace(/@\[([^\]]+)\]/g, (_m, u: string) => `@${S.nameOf(u)}`)
    .replace(/\*\*|__|`/g, "")
    .slice(0, 8000);
}

export type Outcome = { ok: true; url: string } | { ok: false; text: string; maybeDone: boolean };

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
/** Split typed addresses; returns the bad ones too. */
export function addresses(raw: string): { ok: string[]; bad: string[] } {
  const parts = raw.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  return { ok: parts.filter((x) => EMAIL.test(x)), bad: parts.filter((x) => !EMAIL.test(x)) };
}

function explain(e: unknown, server: string, write: boolean): { ok: false; text: string; maybeDone: boolean } {
  const err = (e ?? {}) as { code?: string; message?: string };
  const code = err.code ?? "upstream_error";
  const ambiguous = write && (code === "server_unavailable" || code === "upstream_error" || code === "tool_error");
  const text: Record<string, string> = {
    server_not_connected: `${server} isn't connected to your Claude account. Add it in claude.ai Settings → Connectors, then try again.`,
    needs_reauth: `${server} needs you to sign in again. Reconnect it in claude.ai Settings → Connectors.`,
    selection_required: `You have more than one ${server} connector. Pick one when Claude asks, then try again.`,
    approval_required: `This needs your OK. Press the button again and choose Allow when Claude asks.`,
    not_in_manifest: `You turned ${server} off for Messenger, or declined it. You can allow it from this page's Permissions menu.`,
    blocked_by_policy: `Your organization doesn't allow ${server} here.`,
    rate_limited: `${server} is busy. Wait a minute and try again.`,
    tool_error: `${server} said: ${String(err.message ?? "it couldn't do that").slice(0, 200)}`,
  };
  const base = text[code] ?? `${server} didn't answer (${code}).`;
  return { ok: false, maybeDone: ambiguous, text: ambiguous ? `${base} It may have gone through anyway: check ${server} before trying again.` : base };
}

function linkIn(p: unknown, keys: string[]): string {
  const o = (p ?? {}) as Record<string, unknown>;
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.startsWith("https://")) return v;
  }
  return "";
}

export interface EventIn {
  summary: string;
  /** Local date and times, "2026-12-01" and "14:30". */
  date: string;
  start: string;
  minutes: number;
  allDay: boolean;
  description: string;
  location: string;
  guests: string[];
  meet: boolean;
}

/** Local "YYYY-MM-DDTHH:MM:00" with no offset; the calendar uses your own time zone. */
function local(date: string, time: string, addMin = 0): string {
  const [y = 0, mo = 1, d = 1] = date.split("-").map(Number);
  const [h = 0, mi = 0] = time.split(":").map(Number);
  const t = new Date(y, mo - 1, d, h, mi + addMin);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}:00`;
}

export async function addEvent(e: EventIn): Promise<Outcome> {
  const mcp = S.platform()?.caps.mcp;
  if (!mcp) return { ok: false, maybeDone: false, text: "Connectors aren't available on this page." };
  const input: Record<string, unknown> = {
    summary: e.summary.slice(0, 300),
    startTime: e.allDay ? local(e.date, "00:00") : local(e.date, e.start),
    endTime: e.allDay ? local(e.date, "00:00", 24 * 60) : local(e.date, e.start, e.minutes),
  };
  if (e.allDay) input.allDay = true;
  if (e.description.trim()) input.description = e.description.slice(0, 8000);
  if (e.location.trim()) input.location = e.location.slice(0, 300);
  if (e.guests.length) input.attendees = e.guests.slice(0, 50).map((email) => ({ email }));
  if (e.meet) input.addGoogleMeetUrl = true;
  try {
    const r = await mcp.callTool(CALENDAR, "create_event", input);
    return { ok: true, url: linkIn(r.payload ?? r.structuredContent, ["htmlLink", "url", "viewUrl"]) };
  } catch (x) {
    return explain(x, CALENDAR, true);
  }
}

export interface MailIn {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
}

export async function sendMail(m: MailIn, draft: boolean): Promise<Outcome> {
  const mcp = S.platform()?.caps.mcp;
  if (!mcp) return { ok: false, maybeDone: false, text: "Connectors aren't available on this page." };
  const input: Record<string, unknown> = { to: m.to.slice(0, 50), subject: m.subject.slice(0, 300), body: m.body.slice(0, 20000) };
  if (m.cc.length) input.cc = m.cc.slice(0, 50);
  try {
    const r = await mcp.callTool(MAIL, draft ? "create_draft" : "send_message", input);
    return { ok: true, url: linkIn(r.payload ?? r.structuredContent, ["viewUrl", "url"]) };
  } catch (x) {
    return explain(x, MAIL, true);
  }
}

// ---- Any connector -------------------------------------------------------
// The page can call the connectors listed in its published manifest
// (connectors.manifest.json at the repository root). The dialog lists what
// this person has connected out of that list, builds a form from each
// tool's own input schema, and shows the answer as text.

export interface ToolInfo {
  name: string;
  description: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}
export interface ServerInfo {
  server: string;
  kind?: string;
  authStatus: string;
  tools: ToolInfo[];
}

export async function listConnectors(): Promise<{ ok: true; servers: ServerInfo[] } | { ok: false; text: string }> {
  const mcp = S.platform()?.caps.mcp;
  if (!mcp?.listTools) return { ok: false, text: "Connectors aren't available on this page." };
  try {
    const r = await mcp.listTools();
    const servers = (r.servers ?? []).filter((s) => s.kind !== "artifact");
    return { ok: true, servers };
  } catch (x) {
    return { ok: false, text: explain(x, "Connectors", false).text };
  }
}

/** One input field, made from a tool's JSON Schema. */
export interface Field {
  name: string;
  label: string;
  help: string;
  required: boolean;
  type: "text" | "long" | "number" | "bool" | "choice" | "list" | "json";
  choices: string[];
}

const LONG = /^(body|text|content|description|markdown|message|notes?|prompt|query_text)$/i;

export function fieldsOf(schema: unknown): Field[] | null {
  const s = schema as { type?: string; properties?: Record<string, unknown>; required?: string[] } | null;
  if (!s || typeof s !== "object" || !s.properties || typeof s.properties !== "object") return null;
  const req = new Set(Array.isArray(s.required) ? s.required : []);
  return Object.entries(s.properties).slice(0, 40).map(([name, raw]) => {
    const p = (raw ?? {}) as { type?: string | string[]; enum?: unknown[]; description?: string; title?: string; items?: { type?: string } };
    const t = Array.isArray(p.type) ? p.type.find((x) => x !== "null") : p.type;
    let type: Field["type"] = "json";
    if (Array.isArray(p.enum) && p.enum.every((x) => typeof x === "string")) type = "choice";
    else if (t === "string") type = LONG.test(name) ? "long" : "text";
    else if (t === "number" || t === "integer") type = "number";
    else if (t === "boolean") type = "bool";
    else if (t === "array" && (p.items?.type === "string" || p.items?.type === "number")) type = "list";
    return {
      name,
      label: (p.title || name).replace(/_/g, " "),
      help: String(p.description ?? "").slice(0, 300),
      required: req.has(name),
      type,
      choices: type === "choice" ? (p.enum as string[]).slice(0, 50) : [],
    };
  });
}

export async function describe(server: string, tool: string): Promise<Field[] | null> {
  const mcp = S.platform()?.caps.mcp;
  if (!mcp?.describeTool) return null;
  try {
    return fieldsOf((await mcp.describeTool(server, tool)).inputSchema);
  } catch {
    return null;
  }
}

/** Turn the typed values into the tool's input; returns an error text for a bad value. */
export function inputOf(fields: Field[], values: Record<string, string | boolean>): { input: Record<string, unknown> } | { bad: string } {
  const input: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === "bool") {
      if (v === true) input[f.name] = true;
      continue;
    }
    const sv = typeof v === "string" ? v.trim() : "";
    if (!sv) {
      if (f.required) return { bad: `${f.label} is needed.` };
      continue;
    }
    if (f.type === "number") {
      const n = Number(sv);
      if (!Number.isFinite(n)) return { bad: `${f.label} must be a number.` };
      input[f.name] = n;
    } else if (f.type === "list") input[f.name] = sv.split(/\s*[,;\n]\s*/).filter(Boolean);
    else if (f.type === "json") {
      try {
        input[f.name] = JSON.parse(sv);
      } catch {
        return { bad: `${f.label} must be JSON, like {"key": "value"} or ["a", "b"].` };
      }
    } else input[f.name] = typeof v === "string" ? v : "";
  }
  return { input };
}

export type RunOutcome = { ok: true; text: string; links: string[] } | { ok: false; text: string };

export async function runTool(server: string, tool: string, input: unknown, write: boolean): Promise<RunOutcome> {
  const mcp = S.platform()?.caps.mcp;
  if (!mcp) return { ok: false, text: "Connectors aren't available on this page." };
  try {
    const r = await mcp.callTool(server, tool, input);
    const body = r.payload ?? r.structuredContent ?? r.content ?? r;
    let text = "";
    if (Array.isArray(body) && body.every((x) => (x as { type?: string })?.type === "text"))
      text = body.map((x) => String((x as { text?: unknown }).text ?? "")).join("\n");
    else if (typeof body === "string") text = body;
    else text = JSON.stringify(body, null, 2) ?? "";
    const links = [...new Set(text.match(/https:\/\/[^\s"'<>\)\]]+/g) ?? [])].slice(0, 8);
    return { ok: true, text: text.slice(0, 20000) || "Done.", links };
  } catch (x) {
    return { ok: false, text: explain(x, server, write).text };
  }
}

/** Fill a tool's fields from a message: its first line into a title-like field, its text into a long field. */
export function prefill(fields: Field[], text: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!text) return out;
  const title = fields.find((f) => f.type === "text" && /^(summary|subject|title|name)$/i.test(f.name));
  if (title) out[title.name] = firstLine(text);
  const long = fields.find((f) => f.type === "long");
  if (long) out[long.name] = plain(text);
  return out;
}
