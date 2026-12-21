// Adapted from Azure12355/orca-bot-groups, MIT. Runs in an isolated world in
// the local Orca sidebar renderer. No access to Electron's preload bridge.
//
// Orca draws the folders, rows, drag and drop and sorting. This file only adds a row of
// buttons above the list, a pin and hide button on the row under the pointer, and keeps the
// folder of hidden entries out of sight.
// Orca DOM this file relies on (verified on Windows with Orca 1.4.315):
//   [data-bot-sidebar-list-slot] > [data-bot-sidebar-list]   the Bots list and its wrapper
//     [data-index] [data-bot-sidebar-entry=<key>]            one row, e.g. local/<bot uuid>
//     [data-index] [data-bot-folder=<id>]                    one folder header
//   [data-worktree-title-inline-rename]                      the row's name
/* global OBG_MODEL, OBG_FOLDERS */
var M = OBG_MODEL
var F = OBG_FOLDERS
var VERSION = typeof __OBG_VERSION__ === 'string' ? __OBG_VERSION__ : 'dev'
var FOLDERS_KEY = 'orca.botSidebarFolders.v1' // Orca's own
var HOME_KEY = 'orcaBotGroups.home.v1'
var STORE_KEY = 'orcaBotGroups.windows.v1' // Layout used before Orca had folders. Never written.

if (window.__orcaBotGroups && typeof window.__orcaBotGroups.dispose === 'function') {
  try { window.__orcaBotGroups.dispose() } catch (_) { /* previous instance already broken */ }
}

var disposers = []
var disposed = false
var pausedReason = ''
var storageFailed = false
var raw, rawHome, live, layout, home, cfg // live: as Orca shows it. layout: the user's folders.
var runtime = {version:'', labels:{}}
var updateRequest = '', dismissedVersion = ''
var justHidden = null // {key, name, timer} behind the short undo row
var reading = null // while folders are open for a moment to read every row

// ---------- storage ----------

// Orca writes the same key without telling this window, so every use reads it again.
function load() {
  if (reading) return false
  const now = window.localStorage.getItem(FOLDERS_KEY), own = window.localStorage.getItem(HOME_KEY)
  if (cfg && now === raw && own === rawHome) return false
  const next = F.open(F.read(now), F.readHome(own), cfg, own !== rawHome)
  raw = now
  rawHome = own
  live = F.read(now)
  ;({layout, home, cfg} = next)
  const record = JSON.stringify(home)
  if (record !== own && (own !== null || Object.keys(home.from).length)) {
    try {
      window.localStorage.setItem(HOME_KEY, record)
      rawHome = record
    } catch (_) { /* Only the way back would be lost. */ }
  }
  // Orca opens the folder of hidden entries by itself when one of them is shown elsewhere.
  if (home.view === 'device' || hasHidden() || live.folders.some(f => f.id === F.PIN || f.id === F.LOOSE)) store(layout, home, [])
  return true
}

const legacyOrder = () => /^1\.4\.315(?:$|[-+])/.test(runtime.version)
const hasHidden = () => layout.folders.some(f => f.id === F.HIDE)

function tellOrca() {
  window.dispatchEvent(new StorageEvent('storage', {key:FOLDERS_KEY}))
}
function put(key, value) {
  if (value === null) window.localStorage.removeItem(key)
  else window.localStorage.setItem(key, value)
}

// Saves both records, or neither. The user's folders are in one of them at every moment:
// saved before the device view replaces them, and given up only once Orca has them back.
function store(nextLayout, nextHome, seen) {
  const device = nextHome.view === 'device'
  nextHome = {...nextHome, saved:device ? nextLayout : null}
  const view = device ? F.byDevice(nextLayout, nextHome, [...seen, ...live.folders.flatMap(f => f.keys), ...live.loose]) : nextLayout
  const shown = F.display(view, !device && legacyOrder(), seen)
  const tail = F.keysOf(shown, F.LOOSE)
  if (tail.length) nextLayout = {...nextLayout, loose:tail}
  const value = F.write(shown), record = JSON.stringify(nextHome)
  if (value === raw && record === rawHome) return true
  const writes = [[HOME_KEY, record, rawHome], [FOLDERS_KEY, value, raw]]
  if (home.saved && !device) writes.reverse()
  let done = 0
  try {
    for (const [key, text, old] of writes) {
      if (text !== old) put(key, text)
      done++
    }
    storageFailed = false
  } catch (_) {
    try { if (done) put(writes[0][0], writes[0][2]) } catch (_) { /* still full */ }
    storageFailed = true
    return false
  }
  const changed = value !== raw
  raw = value
  rawHome = record
  live = shown
  layout = nextLayout
  home = nextHome
  cfg = F.toConfig(layout, home)
  if (changed) tellOrca()
  return true
}

// A plain config comes from the manager and must not overwrite a newer layout.
function saveConfig(next) {
  if (disposed || reading) return false
  const elsewhere = load()
  if (elsewhere && typeof next !== 'function') {
    dialog?.changedElsewhere()
    return false
  }
  const after = M.normalizeConfig(typeof next === 'function' ? next(cfg) : next)
  const nextLayout = F.toLayout(layout, cfg, after)
  const ok = store(nextLayout, F.learn(home, after, nextLayout), [])
  renderBar()
  return ok
}

function legacy() {
  try {
    const value = window.localStorage.getItem(STORE_KEY)
    const old = value == null ? null : readStoredLayout(value, M)
    return old && (old.groups.length || old.pinned.length || Object.keys(old.hidden).length) ? old : null
  } catch (_) { return null }
}

// New entries, and ones dragged out of a folder, belong under their device too.
function fileLoose(list) {
  const known = new Set(live.folders.flatMap(f => f.keys))
  const loose = [...list.querySelectorAll('[data-index] [data-bot-sidebar-entry]')]
    .map(node => node.getAttribute('data-bot-sidebar-entry')).filter(key => key && !known.has(key))
  if (loose.length) store(layout, home, loose)
}

// Orca without this tool should show the user's own folders, the hidden entries last. The next
// start brings the device view back.
function release() {
  if (pausedReason === 'layout' || (home.view !== 'device' && !hasHidden() && !F.keysOf(live, F.LOOSE).length)) return
  try {
    load()
    disposed = true // This window hears its own storage event and must not file everything again.
    put(FOLDERS_KEY, F.write(layout)) // First: until this works, saved is the only copy.
    put(HOME_KEY, JSON.stringify({...home, saved:null}))
    tellOrca()
  } catch (_) { /* The device folders stay usable, and saved still has the user's. */ }
}

async function switchView(device) {
  if (disposed || (home.view === 'device') === device) return
  // Rows outside every folder are only known while Orca draws them.
  const rows = device ? await readRows() : []
  if (disposed || !rows) return
  load()
  store(layout, {...home, view:device ? 'device' : 'folder'}, rows.map(r => r.key))
  renderBar()
}

// A damaged layout is not a new installation. Leave the original bytes alone.
try { load() } catch (_) { return 'layout' }

// ---------- DOM helpers ----------

function el(tag, attrs, children) {
  var node = document.createElement(tag)
  if (attrs) {
    Object.keys(attrs).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k]
      else if (k === 'html') node.innerHTML = attrs[k]
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k])
      else node.setAttribute(k, attrs[k])
    })
  }
  ;(children || []).forEach(function (c) { if (c) node.appendChild(c) })
  return node
}

function titleText(node) {
  if (!node) return ''
  var out = ''
  Array.prototype.forEach.call(node.childNodes, function (c) {
    if (c.nodeType === 3) out += c.textContent
    else if (c.nodeType === 1 && !c.classList.contains('sr-only')) out += titleText(c)
  })
  return out.trim()
}

var managerIcons = {
  check: 'M4 12l5 5L20 6',
  down: 'M6 9l6 6 6-6',
  add: 'M12 5v14 M5 12h14',
  clear: 'M6 6l12 12M18 6 6 18',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  hide: 'M3 3l18 18M10.5 5.2a11 11 0 0 1 11 6.8 16 16 0 0 1-3 4.1M6.3 6.3A14 14 0 0 0 2 12s3.4 7 10 7c1.9 0 3.5-.5 4.9-1.2M9.5 9.5a3.5 3.5 0 0 0 5 5',
  show: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  folder: 'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7ZM3 9h18',
  device: 'M3 5h18v12H3ZM8 21h8M12 17v4',
  pin: 'M15 3l6 6-2 1-2.5-.5-4 5.5.5 3-1.5 1.5-7-7L6 11l3 .5 5.5-4L14 5Z M8 16l-5 5',
  sort: 'M3 5h12M3 10h8M3 15h4M17 9v11m-4-4 4 4 4-4',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-2',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  export: 'M12 16V3M7 8l5-5 5 5M4 15v5h16v-5',
  rows: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  move: 'M2 9h12m-4-4 4 4-4 4M5 14v5h16V6h-4',
  people: 'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21a8 7 0 0 1 16 0M18 4a4 4 0 0 1 0 8M19 15a6 6 0 0 1 3 5'
}
function managerIcon(key) {
  return el('span',{ class:'obg-ic', 'aria-hidden':'true',
    html:'<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+managerIcons[key]+'"/></svg>' })
}

// ---------- styles ----------

var STATIC_CSS = [
  '.obg-tools{display:flex;align-items:center;gap:4px;padding:2px 10px 4px;flex:none;min-height:29px}',
  // Orca hides the list while the section is folded.
  '.obg-tools:has(+.hidden){display:none}',
  '.obg-tools button{border:0;display:inline-flex;align-items:center;gap:3px;background:transparent;color:var(--muted-foreground);padding:3px 6px;border-radius:5px;cursor:pointer;font-size:12px;line-height:18px;white-space:nowrap}',
  '.obg-tools button:hover,.obg-tools button:focus-visible{background:var(--accent);color:var(--foreground)}',
  '.obg-tools .obg-views{display:flex;align-items:center;padding:2px;gap:1px;margin-right:auto;border-radius:8px;background:color-mix(in srgb,var(--muted-foreground) 11%,transparent)}',
  '.obg-views button{justify-content:center;padding:2px 8px;line-height:18px;min-width:0}',
  '.obg-views button[aria-pressed=true]{background:var(--background);color:var(--foreground);font-weight:550;box-shadow:0 1px 3px #1723391a,0 0 0 1px #17233908}',
  '.obg-tools button:focus-visible{outline:1px solid var(--ring);outline-offset:1px}',
  '.obg-tools:has(.obg-note){flex-wrap:wrap}',
  '.obg-note{flex:1 0 100%;min-width:0;display:flex;gap:5px;align-items:center;color:var(--muted-foreground);font-size:12px;line-height:16px}',
  '.obg-note span{flex:1;min-width:0;word-break:keep-all;overflow-wrap:anywhere}',
  '.obg-undo-hide span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.obg-note .obg-do{color:var(--foreground);font-weight:550;background:var(--accent);padding:2px 9px}',
  '.obg-note .obg-do:hover{box-shadow:inset 0 0 0 1px var(--ring)}',
  '.obg-note .obg-later{font-size:15px;padding:2px 5px}',
  // Only beside our own buttons, so hidden entries are never out of reach.
  '[data-bot-sidebar-list-slot]:has(>.obg-tools) [data-index]:has([data-bot-folder="' + F.LOOSE + '"]){display:none}',
  '[data-bot-sidebar-list-slot]:has(>.obg-tools) [data-index]:has([data-bot-folder="' + F.HIDE + '"]){display:none}',
  '.obg-tools .obg-away{position:relative;gap:4px}',
  '.obg-away[hidden]{display:none!important}',
  '.obg-away .obg-ic{width:14px;height:14px}',
  '.obg-away[data-unread]:after{content:"";position:absolute;right:1px;top:2px;width:6px;height:6px;border-radius:50%;background:var(--chat-unread,var(--primary))}',
  '[data-obg-row]{position:relative}',
  '.obg-row{display:contents}',
  '.obg-row button{display:flex;align-items:center;justify-content:center;position:absolute;padding:0;z-index:3;cursor:pointer;opacity:0;pointer-events:none}',
  '[data-obg-row]:hover>.obg-row button,.obg-row button:focus-visible{opacity:1;pointer-events:auto}',
  '.obg-row .obg-pin{width:19px;height:19px;border:1px solid var(--border);border-radius:6px;color:var(--foreground);background:var(--background);box-shadow:0 1px 3px #0002}',
  '.obg-pin .obg-ic{width:13px;height:13px}',
  '.obg-row .obg-pin:is(:hover,:focus-visible,[aria-pressed=true]){color:var(--primary);border-color:var(--ring)}',
  '.obg-pin[aria-pressed=true] path{fill:currentColor}',
  // Takes the place of the time, so the row needs no extra room.
  '.obg-row .obg-hide{width:22px;height:22px;border:0;border-radius:6px;color:var(--muted-foreground);background:transparent}',
  '.obg-hide .obg-ic{width:16px;height:16px}',
  '.obg-row .obg-hide[data-solid]{background:var(--worktree-sidebar,var(--background))}',
  '.obg-row .obg-hide:is(:hover,:focus-visible){color:var(--foreground);background:color-mix(in srgb,var(--foreground) 11%,var(--worktree-sidebar,var(--background)))}',
  '.obg-row button:focus-visible{outline:1px solid var(--ring)}',
  '[data-obg-row]:is(:hover,:has(>.obg-row button:focus-visible)) [data-obg-age]{opacity:0}',
  // The buttons sit above the native row. Keep its own hover look while one is pointed at.
  '[data-obg-row]:has(>.obg-row button:hover) [data-obg-fold] svg{opacity:1}',
  '[data-obg-row]:has(>.obg-row button:hover) .group\\/bot-row.worktree-sidebar-card-hover{background:color-mix(in srgb,var(--worktree-sidebar-foreground,var(--foreground)) 4.5%,transparent)}',
  // Only while readRows() runs: a list as tall as its content makes Orca draw every row.
  '.obg-read [data-bot-sidebar-list-slot]{overflow:hidden;position:relative}',
  '.obg-cover{position:absolute!important;left:0;right:0;z-index:9;background:var(--worktree-sidebar,var(--background))}',
  '.obg-read [data-bot-sidebar-list]{overflow:visible!important;flex:none!important;min-height:auto!important}',
  OBG_MANAGER_CSS
].join('\n')

var staticStyle = el('style', { 'data-obg-style': 'static', text: STATIC_CSS })
document.head.appendChild(staticStyle)
disposers.push(function () { staticStyle.remove() })

function cssKey(key) {
  return '"' + String(key).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

function toggleAttr(node, name, on) {
  if (on && !node.hasAttribute(name)) node.setAttribute(name, '')
  if (!on && node.hasAttribute(name)) node.removeAttribute(name)
}

function findList() {
  return inspectSidebar(document, true).list || null
}

function hostLabel(key) {
  const id = key.split('/')[0]
  return home.labels[id] || (id === 'local' ? '本机' : id.startsWith('ssh:') ? 'SSH' : id.startsWith('runtime:') ? '远程设备' : '')
}

// ---------- reading every row ----------

// Orca only draws rows near the visible part and none inside a folded folder. Open them all
// for a moment, read names and avatars, then put the folders back.
function readRows() {
  if (reading) return reading
  const list = findList()
  if (!list) return Promise.resolve(null)
  // Marked before the folders open: this window hears about that too and must not fold them back.
  reading = Promise.resolve().then(() => openAndRead(list)).finally(() => { reading = null })
  return reading
}

async function openAndRead(list) {
  const value = window.localStorage.getItem(FOLDERS_KEY), top = list.scrollTop
  const folded = new Set(F.read(value).folders.filter(f => f.folded).map(f => f.id))
  const fold = on => {
    const now = F.read(window.localStorage.getItem(FOLDERS_KEY))
    const next = F.write({...now, folders:now.folders.map(f => folded.has(f.id) ? {...f, folded:on} : f)})
    put(FOLDERS_KEY, on && JSON.stringify(JSON.parse(next)) === JSON.stringify(JSON.parse(value)) ? value : next)
    tellOrca()
  }
  // Show a still copy meanwhile, so the sidebar does not jump.
  const cover = list.cloneNode(true)
  cover.removeAttribute('data-bot-sidebar-list')
  cover.inert = true
  cover.classList.add('obg-cover')
  cover.style.top = list.offsetTop + 'px'
  cover.style.height = list.offsetHeight + 'px'
  document.body.classList.add('obg-read')
  list.after(cover)
  cover.scrollTop = top
  let opened = false
  try {
    if (folded.size) { opened = true; fold(false) }
    let last = ''
    for (const end = Date.now() + 2000; Date.now() < end;) {
      await new Promise(done => setTimeout(done, 16))
      if (disposed || !list.isConnected) return null
      const rows = [...list.querySelectorAll('[data-index]')], seen = rows.map(r => r.dataset.index).join()
      const all = rows.length && rows.every((r, i) => Number(r.dataset.index) === i) &&
        !rows.at(-1).nextElementSibling && !list.querySelector('[data-bot-folder] [aria-expanded=false]:not([aria-haspopup])')
      if (all && seen === last) break
      last = seen
    }
    return [...list.querySelectorAll('[data-index]')].map(readRow).filter(Boolean)
  } finally {
    if (opened) fold(true)
    document.body.classList.remove('obg-read')
    list.scrollTop = top
    requestAnimationFrame(() => cover.remove())
  }
}

function readRow(wrapper) {
  const key = wrapper.querySelector('[data-bot-sidebar-entry]')?.getAttribute('data-bot-sidebar-entry')
  if (!key) return null
  const face = wrapper.querySelector('[data-worktree-card-surface] .size-8:not(button):not(svg)')
  const title = wrapper.querySelector('[data-worktree-title-inline-rename]')
  return {
    key, index:Number(wrapper.dataset.index) || 0,
    name:titleText(title) || key,
    unread:!!title?.querySelector('.sr-only'), // Orca says so there for screen readers.
    images:[...(face?.querySelectorAll('img') || [])].filter(i => i.src && i.complete && i.naturalWidth).slice(0, 4).map(picture)
  }
}

// A blob address ends with the row it belongs to.
function picture(img) {
  const src = img.currentSrc || img.src
  if (!src.startsWith('blob:')) return src
  try {
    const canvas = el('canvas', {width:64, height:64})
    canvas.getContext('2d').drawImage(img, 0, 0, 64, 64)
    return canvas.toDataURL()
  } catch (_) { return src }
}

// ---------- the row above the list ----------

function renderBar() {
  const list = findList(), slot = list?.parentElement
  let bar = document.querySelector('.obg-tools')
  if (!list) return bar?.remove()
  if (!bar || bar.nextElementSibling !== list) {
    bar?.remove()
    const view = (device, text, title) => el('button', {type:'button', 'data-device':String(device), text, title, onclick:() => void switchView(device)})
    bar = el('div', {class:'obg-tools'}, [
      el('div', {class:'obg-views', role:'group', 'aria-label':'左栏显示方式'}, [
        view(false, '按文件夹', '按 Orca 的文件夹显示'), view(true, '按设备', '按 Bot 和群聊所属设备显示，文件夹会保留')]),
      el('button', {type:'button', class:'obg-away', onclick:() => void openManager('hidden')}, [managerIcon('hide'), el('span')]),
      el('button', {type:'button', class:'obg-manage', text:'管理', title:'批量移动、置顶、隐藏或恢复 Bot 和群聊', onclick:() => void openManager()})
    ])
    bar.addEventListener('pointerdown', e => e.stopPropagation())
    slot.insertBefore(bar, list)
  }
  for (const b of bar.querySelectorAll('[data-device]')) b.setAttribute('aria-pressed', String((home.view === 'device') === (b.dataset.device === 'true')))
  showAway(bar, list)
  showHidden(bar)
  showLegacy(bar)
  showUpdate(bar)
}

function note(bar, cls, state, text, title, ...actions) {
  const old = bar.querySelector('.' + cls)
  if (!state) return old?.remove()
  if (old?.dataset.state === state) return old
  const row = el('div', {class:'obg-note ' + cls, 'data-state':state}, [el('span', {text, title, role:'status'}), ...actions])
  if (old) old.replaceWith(row)
  else bar.appendChild(row)
  return row
}
const action = (text, label, onclick, cls = 'obg-do') => el('button', {type:'button', class:cls, text, 'aria-label':label, title:label, onclick})

// The header of the hidden folder is still there, out of sight. While the list is scrolled far
// away Orca does not draw it, and what it said last stays.
let away = {}
function showAway(bar, list) {
  const head = list.querySelector('[data-bot-folder="' + F.HIDE + '"]')
  const kept = Object.keys(cfg.hidden).length
  if (!kept) away = {}
  else if (head) {
    away = {count:Number(head.querySelector('button[aria-expanded] > :last-child')?.textContent) || kept,
      unread:!!head.querySelector('.bg-chat-unread,button[aria-expanded] .sr-only'), needs:awaiting(head)?.textContent || ''}
  }
  const button = bar.querySelector('.obg-away'), count = kept && (away.count || kept)
  const text = '查看已隐藏的 ' + count + ' 项' + (away.unread ? '，有未读' : '')
  button.hidden = !count
  toggleAttr(button, 'data-unread', !!away.unread)
  if (button.title !== text) {
    button.title = text
    button.setAttribute('aria-label', text)
    button.lastChild.textContent = count
  }
  note(bar, 'obg-needs', away.needs, '已隐藏的 Bot：' + away.needs, '已隐藏的 Bot 在等你处理',
    action('查看', '查看已隐藏的 Bot 在等什么', () => awaiting(findList()?.querySelector('[data-bot-folder="' + F.HIDE + '"]'))?.click()))
}
// Orca's own button for what the bots of a closed folder wait for.
function awaiting(head) {
  return head?.querySelector(head.querySelector('[data-bot-folder-header]')
    ? 'button[aria-expanded] + div button' : 'button:not([aria-expanded])')
}

function showHidden(bar) {
  if (justHidden && !cfg.hidden[justHidden.key]) forgetHidden()
  if (!justHidden) return note(bar, 'obg-undo-hide')
  const {key, name, focus} = justHidden
  const undo = action('撤销', '撤销隐藏 ' + name, () => {
    if (saveConfig(current => M.setHidden(current, key, false))) forgetHidden()
    renderBar()
  })
  note(bar, 'obg-undo-hide', key, '已隐藏 ' + name, name + '。之后可从「管理」旁的数字找回', undo)
  justHidden.focus = false
  if (focus) undo.focus({preventScroll:true})
}

function showLegacy(bar) {
  const old = home.moved ? null : legacy()
  const done = () => store(layout, {...home, moved:true}, [])
  note(bar, 'obg-legacy', old && 'old', '原来的分组可以转成 Orca 文件夹', '分类、顺序、置顶和隐藏都会转过去，原记录保留',
    action('转换', '把原来的分组转成 Orca 文件夹', () => {
      if (saveConfig(current => F.fromLegacy(current, old))) done()
      renderBar()
    }),
    action('×', '不转换，以后不再提示', () => { done(); renderBar() }, 'obg-later'))
}

function showUpdate(bar) {
  const update = runtime.update
  if (!update || dismissedVersion === update.version) return note(bar, 'obg-update')
  const {version, state} = update
  const label = {available:'侧栏新版 v' + version, downloading:'正在下载并校验…',
    ready:'v' + version + ' 下次启动生效', error:'更新未完成，已保留原版'}[state]
  const buttons = []
  if (state === 'available' || state === 'error') {
    buttons.push(action(state === 'error' ? '重试' : '更新', '从 GitHub 下载并校验 v' + version + '，下次启动时生效，不中断当前会话', event => {
      if (!event.isTrusted || disposed || runtime.update?.version !== version || runtime.update?.state !== state) return
      updateRequest = version
    }, 'obg-do obg-download'))
  }
  if (state !== 'downloading') buttons.push(action('×', '关闭更新提示', () => { dismissedVersion = version; renderBar() }, 'obg-later'))
  note(bar, 'obg-update', version + '-' + state, label, state === 'ready' ? '重启 Orca 后生效' : label, ...buttons)
}

// ---------- pin and hide on the row under the pointer ----------

const rowPin = el('button', {type:'button', class:'obg-pin'}, [managerIcon('pin')])
const rowHide = el('button', {type:'button', class:'obg-hide'}, [managerIcon('hide')])
const rowTools = el('div', {class:'obg-row'}, [rowPin, rowHide])
let row = null

function leaveRow() {
  rowTools.remove()
  row?.removeAttribute('data-obg-row')
  for (const name of ['data-obg-age', 'data-obg-fold']) row?.querySelector('[' + name + ']')?.removeAttribute(name)
  row = null
}
disposers.push(leaveRow)

function enterRow(event) {
  if (disposed || reading || pausedReason || !(event.target instanceof Element) || rowTools.contains(event.target)) return
  const wrapper = event.target.closest('[data-bot-sidebar-list] [data-index]')
  const key = wrapper?.querySelector('[data-bot-sidebar-entry]')?.getAttribute('data-bot-sidebar-entry')
  if (!key || wrapper.closest('[data-bot-sidebar-list]') !== findList()) return
  if (wrapper !== row || !rowTools.isConnected) {
    leaveRow()
    row = wrapper
    row.setAttribute('data-obg-row', '')
    row.appendChild(rowTools)
  } else if (event.type === 'pointerover' && rowTools.dataset.key === key) return
  load()
  labelRow(key)
  placeRow()
}

function labelRow(key) {
  const name = titleText(row.querySelector('[data-worktree-title-inline-rename]')) || key
  const pinned = cfg.pinned.includes(key)
  const set = (button, text) => { button.title = text; button.setAttribute('aria-label', text) }
  rowTools.dataset.key = key
  set(rowPin, (pinned ? '取消置顶 ' : '置顶 ') + name)
  rowPin.setAttribute('aria-pressed', String(pinned))
  set(rowHide, '隐藏 ' + name)
}

// Orca draws the time, or a badge for a bot in its own window, at the end of the name line,
// then an optional fold button. Only the time may be covered; the other two are clickable.
function placeRow() {
  const surface = row.querySelector('[data-worktree-card-surface]')
  const name = surface?.querySelector('[data-worktree-title-inline-rename]')
  if (!name) return
  const age = surface.querySelector('.ml-auto.tabular-nums:not(button)')
  const fold = surface.querySelector('button[aria-expanded]:not([aria-haspopup])')
  if (age) toggleAttr(age, 'data-obg-age', true)
  if (fold) toggleAttr(fold, 'data-obg-fold', true)
  const badge = !age && surface.querySelector('.ml-auto')
  const box = row.getBoundingClientRect(), line = name.getBoundingClientRect()
  const right = age ? age.getBoundingClientRect().right + 3 : badge ? badge.getBoundingClientRect().left - 2 :
    fold ? fold.getBoundingClientRect().left - 2 : surface.getBoundingClientRect().right - 5
  rowHide.style.right = Math.round(box.right - right) + 'px'
  rowHide.style.top = Math.round(line.top + line.height / 2 - box.top - 11) + 'px'
  toggleAttr(rowHide, 'data-solid', !age)
  const face = (surface.querySelector('.size-8:not(button):not(svg)') || surface).getBoundingClientRect()
  rowPin.style.left = Math.round(Math.min(face.right, face.left + 32) - box.left - 14) + 'px'
  rowPin.style.top = Math.round(face.top - box.top - 4) + 'px'
}

for (const button of [rowPin, rowHide]) {
  button.addEventListener('pointerdown', e => e.stopPropagation())
  button.addEventListener('click', e => {
    e.stopPropagation()
    const key = rowTools.dataset.key, wrapper = row
    if (!wrapper || wrapper.querySelector('[data-bot-sidebar-entry]')?.getAttribute('data-bot-sidebar-entry') !== key) return
    const name = titleText(wrapper.querySelector('[data-worktree-title-inline-rename]')) || key
    load()
    const list = findList()
    if (button === rowPin) {
      const on = !cfg.pinned.includes(key)
      if (saveConfig(current => M.setPinned(current, key, on)) && on && list) list.scrollTop = 0
    } else {
      if (!saveConfig(current => M.setHidden(current, key, true))) return
      forgetHidden()
      justHidden = {key, name, focus:e.detail === 0}
      waitHidden()
      renderBar()
    }
    leaveRow()
  })
}
document.addEventListener('pointerover', enterRow, true)
document.addEventListener('focusin', enterRow, true)
disposers.push(function () {
  document.removeEventListener('pointerover', enterRow, true)
  document.removeEventListener('focusin', enterRow, true)
})

function forgetHidden() {
  if (justHidden) clearTimeout(justHidden.timer)
  justHidden = null
}
disposers.push(forgetHidden)

function waitHidden() {
  const item = justHidden
  clearTimeout(item.timer)
  item.timer = setTimeout(() => {
    // Leave it alone while the user is reaching for the button.
    if (document.querySelector('.obg-undo-hide:is(:hover,:focus-within)')) return waitHidden()
    if (justHidden === item) justHidden = null
    if (!disposed) renderBar()
  }, 6000)
}

// ---------- lifecycle ----------

function pauseSidebar(reason) {
  pausedReason = reason
  closeManager()
  leaveRow()
  document.querySelector('.obg-tools')?.remove()
}

// The official folders need Orca 1.4.315. An older app would never show what is written.
function tooOld(version) {
  const have = /^(\d+)\.(\d+)\.(\d+)/.exec(version || '')?.slice(1).map(Number)
  const need = [1, 4, 315]
  if (!have) return false
  const i = have.findIndex((n, i) => n !== need[i])
  return i >= 0 && have[i] < need[i]
}

// Orca can mount the list again at any time, and changes folders without an event here.
function check() {
  if (disposed || pausedReason) return
  if (Date.now() >= leaseDeadline) return window.__orcaBotGroups?.dispose()
  try {
    const {state, list} = inspectSidebar(document, true)
    if (!['ready','waiting','searching'].includes(state)) return pauseSidebar(state)
    if (reading) return
    let changed = false
    try { changed = load() } catch (_) { return pauseSidebar('layout') }
    if (list && (home.view === 'device' || (legacyOrder() && cfg.pinned.length))) fileLoose(list)
    if (changed) dialog?.changedElsewhere()
    renderBar()
  } catch (err) {
    pauseSidebar('render')
    console.warn('[bot-groups] check failed', err)
  }
}

// If the controller exits or stops renewing this view, take the buttons away even when no
// process is left to send an explicit disable. The folders stay: they belong to Orca.
var leaseDeadline = Date.now() + 14000
var poll = setInterval(check, 400)
disposers.push(function () { clearInterval(poll) })

function onStorage(event) {
  if (event.key === FOLDERS_KEY || event.key === HOME_KEY || event.key === null) check()
}
window.addEventListener('storage', onStorage)
window.addEventListener('pagehide', release)
disposers.push(function () {
  window.removeEventListener('storage', onStorage)
  window.removeEventListener('pagehide', release)
})

window.__orcaBotGroups = {
  version: VERSION,
  pulse: function () {
    leaseDeadline = Date.now() + 14000
    const request = updateRequest
    updateRequest = ''
    const {state} = inspectSidebar(document, true)
    return { updateRequest:request, active:!pausedReason && !!document.querySelector('.obg-tools'), searching:state === 'searching', reason:pausedReason }
  },
  setRuntime: function (info) {
    runtime = info
    if (tooOld(info.version)) return pauseSidebar('old')
    if (disposed || pausedReason || reading) return
    load()
    const labels = {...home.labels, ...info.labels}
    if ((legacyOrder() && cfg.pinned.length) || JSON.stringify(labels) !== JSON.stringify(home.labels)) store(layout, {...home, labels}, [])
    renderBar()
    dialog?.refresh()
  },
  dispose: function () {
    release()
    disposed = true
    disposers.forEach(function (fn) {
      try { fn() } catch (_) { /* keep disposing */ }
    })
    document.querySelector('.obg-tools')?.remove()
    if (window.__orcaBotGroups && window.__orcaBotGroups.version === VERSION) delete window.__orcaBotGroups
  }
}
check()
