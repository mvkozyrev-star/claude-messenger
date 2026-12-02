// The capability declaration published with the artifact, and a local model
// of how the platform evaluates db rules. The local shim enforces the same
// rules, so two localhost tabs hit the same refusals as two real members.
// M0 checks that the real platform agrees with this model (SPIKES.md).

export type Level = "view" | "interact" | "admin" | "owner";
export type Req = Level | "self";

export interface Rule {
  path: string;
  read?: Req;
  write?: Req;
}

export const DB_RULES: Rule[] = [
  { path: "", read: "view", write: "admin" },
  { path: "msg", read: "interact", write: "admin" },
  { path: "msg/{self}", read: "interact", write: "interact" },
  { path: "members", read: "interact", write: "admin" },
  { path: "members/{self}", read: "interact", write: "interact" },
  { path: "keys", read: "interact", write: "admin" },
  { path: "keys/{self}", read: "interact", write: "interact" },
  // Spec change: DM metadata lives under the creator's own subtree,
  // dms/<creatorUid>/d/<dmid>, because a root-level dms/<dmid> is admin-write.
  { path: "dms", read: "interact", write: "admin" },
  { path: "dms/{self}", read: "interact", write: "interact" },
  // M0 only: each viewer's spike results, readable by everyone at interact.
  { path: "spike", read: "interact", write: "admin" },
  { path: "spike/{self}", read: "interact", write: "interact" },
  { path: "data/users/{self}", read: "interact", write: "interact" },
];

export const CAPABILITIES = {
  db: { rules: DB_RULES },
  user: { scopes: ["profile"] },
  room: { topics: { ping: "interact", post: "interact", ack: "interact", probe: "interact", req: "interact" } },
  assets: { upload: "interact" },
  sample: {},
  downloads: true,
  desktop: {},
  dictation: {},
  tts: {},
} as const;

/** Desktop permissions listed in the page's claude-artifacts-manifest tag. */
export const DESKTOP_PERMISSIONS = ["notifications", "menu-bar"] as const;

const RANK: Record<Level, number> = { view: 0, interact: 1, admin: 2, owner: 3 };

function rank(r: Req): number {
  return r === "self" ? Number.POSITIVE_INFINITY : RANK[r];
}

/** The lower of two requirements (the one that gives the viewer more). */
function easier(a: Req, b: Req): Req {
  return rank(a) <= rank(b) ? a : b;
}

/**
 * Minimum level needed for `action` at `path` for viewer `uid`.
 * Model of the contract text in db.d.ts:
 * - root defaults read:view, write:interact; a rule applies to its path and below;
 * - a `{self}` rule names each viewer's own subtree under its prefix; on a
 *   sibling's subtree only the prefix rule applies, and with no prefix rule the
 *   sibling's subtree is private ("self");
 * - on the viewer's own subtree, whichever of the two rules gives more;
 * - data/users/{self} always exists implicitly (private siblings).
 */
export function required(rules: Rule[], path: string, action: "read" | "write", uid: string | null): Req {
  const segs = path === "" ? [] : path.split("/");
  const find = (p: string) => rules.find((r) => r.path === p);
  let req: { read: Req; write: Req } = { read: "view", write: "interact" };
  const root = find("");
  if (root) req = { read: root.read ?? req.read, write: root.write ?? req.write };

  for (let i = 1; i <= segs.length; i++) {
    const parent = segs.slice(0, i - 1).join("/");
    const prefix = segs.slice(0, i).join("/");
    const seg = segs[i - 1]!;
    const selfPath = (parent ? parent + "/" : "") + "{self}";
    let selfRule = find(selfPath);
    if (!selfRule && parent === "data/users") selfRule = { path: selfPath };
    if (selfRule) {
      if (uid !== null && seg === uid) {
        req = {
          read: easier(req.read, selfRule.read ?? req.read),
          write: easier(req.write, selfRule.write ?? req.write),
        };
      } else if (!find(parent) || parent === "data/users") {
        req = { read: "self", write: "self" };
      }
      // else: a declared prefix rule already applied at the parent level.
    }
    const lit = find(prefix);
    if (lit) req = { read: lit.read ?? req.read, write: lit.write ?? req.write };
  }
  return req[action];
}

export function allowed(rules: Rule[], path: string, action: "read" | "write", uid: string | null, level: Level | null): boolean {
  if (level === null) return false;
  return rank(level) >= rank(required(rules, path, action, uid));
}
