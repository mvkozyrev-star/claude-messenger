// Contacts: the people you keep at hand in the sidebar. Everyone you share a
// chat with is a contact automatically; you can also add anyone who has the
// page, and remove people from the list. Added and removed people are kept on
// this device (outside guests can't write their own data), while the
// automatic part follows your chats on every device.

import { computed, effect, signal } from "@preact/signals";
import * as S from "./store";

interface Saved {
  add: string[];
  hide: string[];
}

const key = () => `cm.contacts.${S.me.value?.uid ?? ""}`;
const saved = signal<Saved>({ add: [], hide: [] });
let loadedFor = "";

function load() {
  const uid = S.me.value?.uid ?? "";
  if (loadedFor === uid) return;
  loadedFor = uid;
  try {
    const v = JSON.parse(localStorage.getItem(key()) || "null") as Partial<Saved> | null;
    const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(0, 500) : []);
    saved.value = { add: ids(v?.add), hide: ids(v?.hide) };
  } catch {
    saved.value = { add: [], hide: [] };
  }
}
function save(v: Saved) {
  saved.value = v;
  try {
    localStorage.setItem(key(), JSON.stringify(v));
  } catch {}
}

// Read this person's saved list once they're known.
effect(() => {
  if (S.me.value?.uid) load();
});

/** People you share a chat with. */
const chatPartners = computed(() => {
  const me = S.me.value?.uid;
  const out = new Set<string>();
  for (const c of S.myConvs.value) for (const u of c.members) if (u !== me) out.add(u);
  return out;
});

/** Your contacts' ids. */
export const contacts = computed(() => {
  const me = S.me.value?.uid;
  const hide = new Set(saved.value.hide);
  const out = new Set<string>();
  for (const u of chatPartners.value) if (!hide.has(u)) out.add(u);
  for (const u of saved.value.add) if (u !== me) out.add(u);
  return out;
});

export function addContact(uid: string) {
  load();
  const v = saved.value;
  save({ add: v.add.includes(uid) ? v.add : [...v.add, uid], hide: v.hide.filter((u) => u !== uid) });
}

export function removeContact(uid: string) {
  load();
  const v = saved.value;
  save({ add: v.add.filter((u) => u !== uid), hide: chatPartners.value.has(uid) && !v.hide.includes(uid) ? [...v.hide, uid] : v.hide });
}
