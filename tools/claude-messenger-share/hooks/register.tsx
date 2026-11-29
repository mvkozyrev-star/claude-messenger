import type { EngineInterface, Register } from 'claude-code'

// "Share with Claude Messenger": a right-click row on any claude.ai link in
// this app's conversation (artifacts, Claude Docs, shared chats, chats,
// projects), and the /share-to-messenger command for a link typed by hand.
// It writes `inbox/<id>` in the Messenger artifact's database; the owner's
// open Messenger page turns that into a card message marked "via Claude".

const APP = 'MESSENGER_URL' // your own Messenger artifact's link
const ID = '[A-Za-z0-9_-]+'
const KINDS: [string, RegExp][] = [
  ['chat', new RegExp(`^https://claude\\.ai/share/${ID}/?$`)],
  ['artifact', new RegExp(`^https://claude\\.ai/(?:artifact|code/artifact|public/artifacts)/${ID}/?(?:#[A-Za-z0-9-]*)?$`)],
  ['project', new RegExp(`^https://claude\\.ai/(?:project|code/project)/${ID}`)],
  ['private-chat', new RegExp(`^https://claude\\.ai/chat/${ID}/?$`)],
]
const LABEL: Record<string, string> = {
  chat: 'Shared chat',
  artifact: 'Artifact',
  project: 'Project',
  'private-chat': 'Chat',
  other: 'Claude link',
}

/** The kind of a claude.ai link, or null for anything else. */
function kindOf(url: string): string | null {
  const clean = url.trim().replace(/\?[^#]*/, '')
  if (!/^https:\/\/claude\.ai\//.test(clean)) return null
  if (clean.startsWith(APP)) return null // the Messenger itself
  for (const [k, re] of KINDS) if (re.test(clean)) return k
  return 'other'
}

function firstLink(text: string | undefined): string | null {
  const m = /https:\/\/claude\.ai\/[^\s<>"')\]]+/.exec(text ?? '')
  return m ? m[0].replace(/[.,;:!?]+$/, '') : null
}

interface Chat {
  id: string
  title: string
}
let me: string | null = null
let chats: Chat[] = []
let loadedAt = 0

/** JSON documents in an ArtifactData read result, one per line. */
function docs(text: string): { id: string; data: Record<string, unknown> }[] {
  const out: { id: string; data: Record<string, unknown> }[] = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('{"id"')) continue
    try {
      out.push(JSON.parse(line))
    } catch {
      /* not a document line */
    }
  }
  return out
}

type Dollar = EngineInterface

async function db($: Dollar, input: Record<string, unknown>): Promise<string> {
  const r = await $.tool.call({ tool: 'ArtifactData', url: APP, ...input } as never)
  if ('deny' in r && r.deny) throw new Error(r.deny)
  if (r.isError) throw new Error(r.text ?? 'the Messenger database refused')
  return r.text ?? ''
}

/** Who I am in the Messenger, and the conversations I'm in, with names. */
async function load($: Dollar): Promise<void> {
  const who = docs(await db($, { action: 'get', collection: 'data/users/me', doc_id: 'whoami' }).catch(() => ''))[0]
  me = typeof who?.data.uid === 'string' ? who.data.uid : null
  if (!me) {
    const owner = docs(await db($, { action: 'list', collection: 'people', query: { limit: 1000 } })).find(d => d.data.owner === true)
    me = owner?.id ?? null
  }
  if (!me) return
  const convs = docs(await db($, { action: 'list', collection: 'conv', query: { limit: 1000 } })).filter(
    d => Array.isArray(d.data.members) && (d.data.members as string[]).includes(me!),
  )
  const others = [...new Set(convs.flatMap(c => (c.data.members as string[]).filter(u => u !== me)))].slice(0, 64)
  const names: Record<string, string> = {}
  if (others.length) {
    const text = await db($, { action: 'profiles', ids: others }).catch(() => '')
    for (const line of text.split('\n')) {
      const m = /^(u_[A-Za-z0-9_-]+)(?:, guest)? [0-9a-f]+\| (.*)$/.exec(line)
      if (m) names[m[1]!] = m[2]!.slice(0, 60)
    }
  }
  chats = convs
    .map(c => ({
      id: c.id,
      kind: c.data.kind,
      at: Number(c.data.createdAt ?? 0),
      title:
        c.data.kind === 'group'
          ? `# ${String(c.data.name ?? '').slice(0, 60)}`
          : (c.data.members as string[]).filter(u => u !== me).map(u => names[u] ?? 'someone').join(', ') || 'Note to self',
    }))
    .sort((a, b) => (a.kind === b.kind ? b.at - a.at : a.kind === 'dm' ? -1 : 1))
    .map(({ id, title }) => ({ id, title }))
  loadedAt = Date.now()
  $.ui.invalidate('ui.render')
}

async function share($: Dollar, url: string, title: string, chat: Chat, note = ''): Promise<string> {
  const kind = kindOf(url)
  if (!kind || !me) throw new Error('not a claude.ai link')
  const id = `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  await db($, {
    action: 'set',
    collection: 'inbox',
    doc_id: id,
    data: {
      conv: chat.id,
      by: me,
      url,
      kind,
      title: (title || LABEL[kind] || 'Claude link').slice(0, 120),
      desc: '',
      note: note.slice(0, 1000),
      at: Date.now(),
    },
  })
  return `Shared to ${chat.title}. It shows up as soon as your Claude Messenger page is open.`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'share-to-messenger',
      description: 'Share a claude.ai link into Claude Messenger: /share-to-messenger <link> <chat name> [-- note]',
    })
    void load($).catch(() => {})
    $.clock.every(5 * 60_000, () => void load($).catch(() => {}))
    return next(e)
  })

  on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
    const href = e.props.link?.href
    const url = href && kindOf(href) ? href : firstLink(e.props.selection?.text) ?? firstLink(e.props.code?.text)
    if (!url || !kindOf(url) || chats.length === 0) return next(e)
    const text = e.props.link?.text?.trim()
    const title = text && text !== url && !text.startsWith('https://') ? text : ''
    const { Box, Button, Text } = $.ui.resolve(e)
    const go = (c: Chat) => () =>
      void share($, url, title, c).then(
        msg => $.ui.toast(msg),
        err => $.ui.toast(`Couldn't share: ${err instanceof Error ? err.message : String(err)}`),
      )
    return (
      <Box flexDirection="column">
        {chats.slice(0, 6).map(c => (
          <Button key={`cm-${c.id}`} onPress={go(c)}>
            Share with Claude Messenger: {c.title} <Text dimColor>{LABEL[kindOf(url)!]}</Text>
          </Button>
        ))}
      </Box>
    )
  })

  on('command.run', { command: 'share-to-messenger' }, async ($, e) => {
    const [main, note = ''] = e.args.split(/\s--\s/, 2)
    const words = (main ?? '').trim().split(/\s+/)
    const url = words[0] ?? ''
    const want = words.slice(1).join(' ').replace(/^#/, '').toLowerCase()
    if (!kindOf(url)) return { text: 'Usage: /share-to-messenger <claude.ai link> <chat name> [-- note]' }
    if (Date.now() - loadedAt > 60_000 || chats.length === 0) await load($).catch(() => {})
    if (!me) return { text: "Couldn't find you in Claude Messenger. Open the Messenger page once, then try again." }
    const pick = want ? chats.filter(c => c.title.replace(/^# /, '').toLowerCase().startsWith(want)) : []
    if (pick.length !== 1) {
      const list = chats.map(c => `  ${c.title}`).join('\n')
      return { text: `${want ? `"${want}" matches ${pick.length} chats.` : 'Name a chat.'} Your chats:\n${list}` }
    }
    try {
      return { text: await share($, url, '', pick[0]!, note.trim()) }
    } catch (err) {
      return { text: `Couldn't share: ${err instanceof Error ? err.message : String(err)}` }
    }
  })
}
