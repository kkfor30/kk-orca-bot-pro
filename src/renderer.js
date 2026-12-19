// Adapted from Azure12355/orca-bot-groups, MIT. Runs in an isolated world in
// the local Orca sidebar renderer. No access to Electron's preload bridge.
//
// Orca DOM this file relies on (verified on Windows with Orca 1.4.313):
//   [data-bot-sidebar-list-slot]            wrapper around the Bots list
//   [data-bot-sidebar-list]                 the Bots list scroller (TanStack virtualizer scroll element)
//     > first element                       virtual list body; children are
//       > div[data-index]                   one per entry (bot or group chat), React owned
//         > [data-bot-sidebar-entry=<key>]  entry key, e.g. local/<bot uuid>
//           [data-worktree-card-surface]    the clickable row; [data-worktree-card-active] on the current bot
//           [data-worktree-title-inline-rename]  bot name text
//       > div[aria-hidden][style=height]    virtualizer gap / tail spacers
//   [data-bot-sidebar-search]               search mode (grouping pauses while it is open)
/* global OBG_MODEL */
var M = OBG_MODEL
var VERSION = typeof __OBG_VERSION__ === 'string' ? __OBG_VERSION__ : 'dev'
var STORE_KEY = 'orcaBotGroups.windows.v1'
var IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent)

if (window.__orcaBotGroups && typeof window.__orcaBotGroups.dispose === 'function') {
  try {
    window.__orcaBotGroups.dispose()
  } catch (_) {
    /* previous instance already broken */
  }
}

var disposers = []
var storedLayout
var storageFailed = false
var cfg = loadConfig()
// A damaged layout is not a new installation. Leave the original bytes alone.
if (storageFailed) return 'layout'
var pausedReason = ''
var verified = null
var container = null
var containerObserver = null
var syncQueued = false
var disposed = false
var lastLayout = []
var renaming = null // group id being renamed inline
var drag = null
var knownEntries = {}
var runtime = {version:'',labels:{}}
var updateRequest = '', dismissedVersion = ''
var justHidden = null // {key, name, timer} behind the short undo row
var viewKey = STORE_KEY + '.sidebarView'
var foldKey = STORE_KEY + '.deviceFolds'
var byDevice = false
var deviceFolds = new Set()
try { byDevice = window.localStorage.getItem(viewKey) === 'device' } catch (_) {}
readDeviceFolds()

function readDeviceFolds() {
  try {
    var ids = JSON.parse(window.localStorage.getItem(foldKey) || '[]')
    if (Array.isArray(ids)) deviceFolds = new Set(ids)
  } catch (_) { /* The optional view preference never blocks the sidebar. */ }
}

function foldDevices(groups, folded) {
  readDeviceFolds()
  for (const group of groups) {
    if (folded) deviceFolds.add(group.id)
    else deviceFolds.delete(group.id)
  }
  try { window.localStorage.setItem(foldKey, JSON.stringify([...deviceFolds])) } catch (_) {}
  queueSync()
}

function sidebarLayout(entries) {
  return M.sidebarLayout(cfg, entries, byDevice ? deviceFolds : null)
}

function switchView(device) {
  if (disposed || device === byDevice) return
  cancelDrag()
  cancelCategoryDrag()
  closeMenu()
  byDevice = device
  try { window.localStorage.setItem(viewKey, device ? 'device' : 'category') } catch (_) {}
  queueSync()
}

function hostLabel(key){
  var id=key.split('/')[0]
  return runtime.labels[id] || (id==='local'?'本机':id.startsWith('ssh:')?'SSH':id.startsWith('runtime:')?'远程设备':'')
}

function loadConfig() {
  try {
    storedLayout = window.localStorage.getItem(STORE_KEY)
    return storedLayout == null ? M.emptyConfig() : readStoredLayout(storedLayout, M)
  } catch (_) {
    storageFailed = true
    return M.emptyConfig()
  }
}

// A window may be resumed before its queued storage event arrives. Re-read
// before writing. Only simple fold operations are safe to replay on newer data.
function receiveLayout(value) {
  if (disposed || value === storedLayout) return false
  try { cfg = value == null ? M.emptyConfig() : readStoredLayout(value, M) }
  catch (_) { storageFailed = true; pauseSidebar('layout'); return true }
  storedLayout = value
  storageFailed = false
  cancelDrag()
  cancelCategoryDrag()
  closeMenu()
  if (renaming) {
    renaming = null
    container?.querySelector('.obg-rename')?.replaceWith(el('span', {class:'obg-name'}))
  }
  dialog?.changedElsewhere()
  queueSync()
  return true
}

function syncStorage(event) {
  if (disposed) return
  if (event.key === foldKey || event.key === null) {
    readDeviceFolds()
    if (byDevice) queueSync()
  }
  if (event.key !== STORE_KEY && event.key !== null) return
  try { receiveLayout(window.localStorage.getItem(STORE_KEY)) }
  catch (_) { storageFailed = true }
}
window.addEventListener('storage', syncStorage)
disposers.push(function () { window.removeEventListener('storage', syncStorage) })

function saveConfig(next) {
  if (disposed) return false
  var change = typeof next === 'function'
  var current
  try {
    current = window.localStorage.getItem(STORE_KEY)
  } catch (_) {
    storageFailed = true
    cfg = M.normalizeConfig(change ? next(cfg) : next)
    queueSync()
    return true
  }
  if (receiveLayout(current) && (!change || storageFailed)) return false
  cfg = M.normalizeConfig(change ? next(cfg) : next)
  try {
    var value = JSON.stringify(cfg)
    window.localStorage.setItem(STORE_KEY, value)
    storedLayout = value
    storageFailed = false
  } catch (_) {
    storageFailed = true
  }
  queueSync()
  return true
}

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

var ICON_CHEVRON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
var ICON_MORE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>'

function findContainer() {
  return inspectSidebar(document, container).body || null
}

function searching() {
  var s = document.querySelector('[data-bot-sidebar-search] input[type="search"]')
  return !!(s && s.value.trim())
}

// Visible bot name: skips screen-reader-only prefixes such as "未读：".
function titleText(node) {
  if (!node) return ''
  var out = ''
  Array.prototype.forEach.call(node.childNodes, function (c) {
    if (c.nodeType === 3) out += c.textContent
    else if (c.nodeType === 1 && !c.classList.contains('sr-only')) out += titleText(c)
  })
  return out.trim()
}

function readEntries(body) {
  var out = []
  Array.prototype.forEach.call(body.children, function (w) {
    if (!w.hasAttribute('data-index')) return
    var entry = w.querySelector(':scope > [data-bot-sidebar-entry]')
    if (!entry) return
    var key = entry.getAttribute('data-bot-sidebar-entry')
    var title = w.querySelector('[data-worktree-title-inline-rename]')
    var surface = w.querySelector('[data-worktree-card-surface]')
    out.push({
      key: key,
      host: hostLabel(key),
      rawKey: key,
      name: titleText(title) || key,
      index: Number(w.getAttribute('data-index')) || 0,
      wrapper: w,
      surface: surface,
      active: !!(surface && surface.hasAttribute('data-worktree-card-active'))
    })
  })
  return out
}

function hasSpacers(body) {
  return Array.prototype.some.call(body.children, function (c) {
    return c.getAttribute('aria-hidden') === 'true' && !c.hasAttribute('data-obg-header') && c.style.height
  })
}

// Orca numbers rows 0..n-1; a missing number means the virtualizer skipped rows.
function contiguous(entries) {
  var seen = entries.map(function (e) { return e.index }).sort(function (a, b) { return a - b })
  for (var i = 0; i < seen.length; i++) if (seen[i] !== i) return false
  return true
}

// 未读/需要你 等提示：折叠分类时在组标题上显示一个点。
var ATTENTION = /需要你|未读|新建议|待处理|needs you|unread|waiting|blocked/i
function needsAttention(entry) {
  // The row subtitle reads e.g. "1 个需要你" / "1 needs you".
  var subtitle = entry.surface && entry.surface.querySelector('[data-slot="hover-card-trigger"] .text-muted-foreground')
  if (subtitle && /\d+\s*个需要你|needs? you/i.test(subtitle.textContent)) return true
  var nodes = entry.wrapper.querySelectorAll('[aria-label]')
  for (var i = 0; i < nodes.length; i++) {
    if (ATTENTION.test(nodes[i].getAttribute('aria-label'))) return true
  }
  return false
}

// ---------- styles ----------

var STATIC_CSS = [
  '.obg-tools,.obg-grip,.obg-pin,.obg-hide{display:none}',
  'body.obg-on [data-obg-c]>.obg-tools{display:flex;align-items:center;gap:4px;padding:2px 6px 4px;order:0;flex:none;min-height:29px;container:obgbar / inline-size}',
  '.obg-tools button{border:0;display:inline-flex;align-items:center;gap:3px;background:transparent;color:var(--muted-foreground);padding:3px 6px;border-radius:5px;cursor:pointer;font-size:12px;line-height:18px;white-space:nowrap}',
  '.obg-tools button:hover,.obg-tools button:focus-visible{background:var(--accent);color:var(--foreground)}',
  '.obg-tools .obg-views{display:flex;align-items:center;padding:2px;gap:1px;margin-right:auto;border-radius:8px;background:color-mix(in srgb,var(--muted-foreground) 11%,transparent)}',
  '.obg-views button{justify-content:center;padding:2px 8px;line-height:18px;min-width:0}',
  '.obg-views button[aria-pressed=true]{background:var(--background);color:var(--foreground);font-weight:550;box-shadow:0 1px 3px #1723391a,0 0 0 1px #17233908}',
  '.obg-tools button:focus-visible{outline:1px solid var(--ring);outline-offset:1px}',
  'body.obg-on [data-obg-c]>.obg-tools:has(.obg-update,.obg-undo-hide){flex-wrap:wrap}',
  // Keep the undo row in view when the hidden row was far down the list.
  'body.obg-on [data-obg-c]>.obg-tools:has(.obg-undo-hide){position:sticky;top:0;z-index:5;background:var(--worktree-sidebar,var(--background));box-shadow:0 -12px 0 var(--worktree-sidebar,var(--background))}',
  ':is(.obg-update,.obg-undo-hide){flex:1 0 100%;min-width:0;display:flex;gap:5px;align-items:center;color:var(--muted-foreground);font-size:12px;line-height:16px}',
  '.obg-undo-hide span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.obg-update span{flex:1;min-width:0;white-space:normal;word-break:keep-all;overflow-wrap:anywhere}',
  ':is(.obg-update .obg-download,.obg-undo-hide button){color:var(--foreground);font-weight:550;background:var(--accent);padding:2px 9px}',
  ':is(.obg-update .obg-download,.obg-undo-hide button):hover{box-shadow:inset 0 0 0 1px var(--ring)}',
  '.obg-update .obg-later{font-size:15px;padding:2px 5px}',
  '.obg-tools .obg-create .obg-ic,.obg-h-row .obg-host-icon{width:14px;height:14px}',
  '.obg-h-row .obg-host-icon{color:var(--muted-foreground);margin:0 2px}',
  '@container obgbar (max-width:270px){.obg-create .obg-create-text{display:none}}',
  '@container obgbar (max-width:207px){.obg-views button{padding-inline:4px}.obg-tools>.obg-create{display:none}.obg-tools>.obg-manage{padding-inline:2px}}',
  '[data-obg-devices] .obg-tools .obg-create{display:none}',
  'body.obg-on [data-obg-c]>[data-index]{position:relative}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-pin{display:flex;align-items:center;justify-content:center;position:absolute;left:28px;top:2px;width:19px;height:19px;padding:0;border:1px solid var(--border);border-radius:6px;z-index:3;cursor:pointer;color:var(--foreground);background:var(--background);box-shadow:0 1px 3px #0002;opacity:0;pointer-events:none}',
  '.obg-pin .obg-ic{width:13px;height:13px}',
  'body.obg-on [data-obg-c]>[data-index]:hover>.obg-pin,body.obg-on [data-obg-c]>[data-index]>.obg-pin:focus-visible{opacity:1;pointer-events:auto}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-pin:is(:hover,:focus-visible,[aria-pressed=true]){color:var(--primary);border-color:var(--ring)}',
  '.obg-pin[aria-pressed=true] path{fill:currentColor}',
  // Takes the place of the time, so the row needs no extra room. placeHide() aligns it.
  'body.obg-on [data-obg-c]>[data-index]>.obg-hide{display:flex;align-items:center;justify-content:center;position:absolute;right:8px;top:4px;width:22px;height:22px;padding:0;border:0;border-radius:6px;z-index:3;cursor:pointer;color:var(--muted-foreground);background:transparent;opacity:0;pointer-events:none}',
  '.obg-hide .obg-ic{width:16px;height:16px}',
  'body.obg-on [data-obg-c]>[data-index]:hover>.obg-hide,body.obg-on [data-obg-c]>[data-index]>.obg-hide:focus-visible{opacity:1;pointer-events:auto}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-hide[data-solid]{background:var(--worktree-sidebar,var(--background))}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-hide:is(:hover,:focus-visible){color:var(--foreground);background:color-mix(in srgb,var(--foreground) 11%,var(--worktree-sidebar,var(--background)))}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-hide:focus-visible{outline:1px solid var(--ring)}',
  'body.obg-on [data-obg-c]>[data-index]:is(:hover,:has(>.obg-hide:focus-visible)) [data-obg-age]{opacity:0}',
  // The buttons sit above the native row. Keep its own hover look while one is pointed at.
  'body.obg-on [data-obg-c]>[data-index]:has(>:is(.obg-pin,.obg-hide):hover) [data-obg-fold] svg{opacity:1}',
  'body.obg-on [data-obg-c]>[data-index]:has(>:is(.obg-pin,.obg-hide):hover) .group\\/bot-row.worktree-sidebar-card-hover{background:color-mix(in srgb,var(--worktree-sidebar-foreground,var(--foreground)) 4.5%,transparent)}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-grip{display:flex;position:absolute;align-items:center;justify-content:center;top:7px;left:-4px;width:14px;height:34px;z-index:2;cursor:grab;color:var(--muted-foreground);opacity:0;background:transparent;box-shadow:none;touch-action:none;user-select:none;border:0;padding:0;border-radius:4px}',
  'body.obg-on [data-obg-c]>[data-index]:has([data-worktree-card-surface]:hover)>.obg-grip{opacity:.68}',
  'body.obg-on [data-obg-c]>[data-index]>.obg-grip:is(:hover,:focus-visible){color:var(--foreground);opacity:1}',
  'body.obg-on [data-obg-c] .obg-grip:focus-visible{outline:1px solid var(--ring);outline-offset:-1px}',
  'body.obg-on [data-obg-c] .obg-grip svg{pointer-events:none;flex:none}',
  '@media(prefers-reduced-motion:no-preference){.obg-grip{transition:opacity .12s ease,color .12s ease}}',
  'body.obg-on [data-obg-c] [data-worktree-card-surface] img{-webkit-user-drag:none}',
  'body.obg-on [data-obg-c]:not([data-obg-devices]) [data-worktree-title-inline-rename]{cursor:grab}',
  'body.obg-on [data-obg-c]>[data-obg-hidden]{height:1px!important;min-height:0!important;margin-top:-1px!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important}',
  // Let every entry render: the list grows to its content and the slot scrolls instead.
  'body.obg-on [data-bot-sidebar-list-slot]:has([data-obg-c]){overflow-y:auto;overscroll-behavior-y:contain;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted-foreground) 30%,transparent) transparent}',
  'body.obg-on [data-bot-sidebar-list]:has(>[data-obg-c]){overflow:visible!important;flex:none!important;min-height:auto!important}',
  'body.obg-on [data-obg-c]{display:flex;flex-direction:column}',
  'body.obg-on [data-obg-c]>*{order:999999}',
  '[data-obg-header]{display:flex;flex-direction:column;margin:4px 2px 2px;user-select:none;flex:none}',
  'body.obg-on [data-obg-c] .obg-h-row{height:26px;font-size:12.5px;letter-spacing:0;gap:5px;padding:0 4px;color:color-mix(in srgb,var(--foreground) 81%,var(--muted-foreground))}',
  'body.obg-on [data-obg-c] .obg-count{font-size:11px;font-weight:500;color:var(--muted-foreground);background:color-mix(in srgb,var(--muted-foreground) 11%,transparent)}',
  'body.obg-on [data-obg-c] [data-obg-avatar]{outline:2px solid var(--obg-color)!important;outline-offset:-2px!important;background-color:color-mix(in srgb,var(--obg-color) 21%,var(--background));border-radius:9px!important}',
  '[data-obg-header]:first-child{margin-top:2px}',
  '.obg-h-row{position:relative;display:flex;align-items:center;gap:6px;height:24px;padding:0 4px 0 6px;border-radius:6px;cursor:pointer;color:var(--muted-foreground);font-size:11.5px;font-weight:600;letter-spacing:.02em;outline:none;transition:background-color .12s,color .12s}',
  '.obg-h-row:hover{background:color-mix(in srgb,var(--accent) 70%,transparent);color:var(--foreground)}',
  '.obg-h-row:focus-visible{box-shadow:0 0 0 1.5px var(--ring)}',
  '.obg-chev{display:flex;width:12px;justify-content:center;opacity:.75;transition:transform .15s ease}',
  '[data-obg-collapsed] .obg-chev{transform:rotate(-90deg)}',
  '.obg-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.obg-count{flex:none;min-width:18px;height:16px;padding:0 5px;border-radius:8px;font-size:10.5px;font-weight:600;line-height:16px;text-align:center;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--primary) 12%,transparent);color:color-mix(in srgb,var(--primary) 85%,var(--foreground))}',
  '.obg-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--primary);display:none}',
  '[data-obg-collapsed][data-obg-attention] .obg-dot{display:block}',
  '.obg-spacer{flex:1}',
  '.obg-more{flex:none;display:flex;align-items:center;justify-content:center;width:20px;height:20px;border:0;border-radius:5px;background:transparent;color:inherit;cursor:pointer;opacity:0;transition:opacity .12s,background-color .12s}',
  '.obg-h-row:hover .obg-more,.obg-more[aria-expanded="true"],.obg-more:focus-visible{opacity:1}',
  '.obg-more:hover{background:color-mix(in srgb,var(--foreground) 8%,transparent)}',
  '.obg-rename{flex:1;min-width:0;height:20px;padding:0 6px;border:1px solid var(--ring);border-radius:5px;background:var(--background);color:var(--foreground);font:inherit;font-weight:600;outline:none}',
  '.obg-empty{margin:2px 6px 4px 24px;padding:6px 8px;border:1px dashed color-mix(in srgb,var(--muted-foreground) 30%,transparent);border-radius:6px;font-size:11px;font-weight:400;color:var(--muted-foreground)}',
  '[data-obg-collapsed] .obg-empty{display:none}',
  '[data-obg-drop-header] .obg-h-row{background:color-mix(in srgb,var(--primary) 16%,transparent);color:var(--foreground)}',
  '[data-obg-dragging]{opacity:.35}',
  '.obg-indicator{position:fixed;height:2px;border-radius:1px;background:var(--primary);pointer-events:none;z-index:2147483000;box-shadow:0 0 0 1px color-mix(in srgb,var(--background) 80%,transparent)}',
  '.obg-ghost{position:fixed;pointer-events:none;z-index:2147483001;padding:4px 10px;border-radius:7px;border:1px solid var(--border);background:var(--popover);color:var(--popover-foreground);font-size:12px;box-shadow:0 6px 18px rgba(0,0,0,.14);white-space:nowrap}',
  '.obg-menu{position:fixed;z-index:2147483002;min-width:168px;padding:4px;border:1px solid var(--border);border-radius:8px;background:var(--popover);color:var(--popover-foreground);box-shadow:0 10px 28px rgba(0,0,0,.16);font-size:12.5px}',
  '.obg-menu button{display:flex;width:100%;align-items:center;gap:8px;height:28px;padding:0 10px;border:0;border-radius:5px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}',
  '.obg-menu button:hover,.obg-menu button:focus-visible{background:var(--accent);color:var(--accent-foreground);outline:none}',
  '.obg-menu button[disabled]{opacity:.4;cursor:default;background:transparent}',
  '.obg-menu .obg-danger{color:var(--destructive)}',
  '.obg-colors{display:flex;align-items:center;gap:2px}',
  '[data-obg-header]>.obg-colors{padding:2px 4px 4px 20px}',
  '.obg-menu .obg-colors{padding:3px 6px}',
  '.obg-colors .obg-swatch{position:relative;display:flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;padding:0;border:0;border-radius:50%;background:transparent;cursor:pointer}',
  '.obg-swatch i{width:14px;height:14px;border-radius:50%;background:var(--obg-swatch)}',
  '.obg-swatch.is-custom i{background:conic-gradient(#e5484d,#f5a623,#3cb371,#3b82f6,#9761d5,#e5484d)}',
  '.obg-swatch:hover i{transform:scale(1.14)}',
  '.obg-swatch[aria-pressed=true]{box-shadow:inset 0 0 0 1.5px var(--obg-swatch)}',
  '.obg-swatch:is(:focus-visible,:focus-within){outline:1.5px solid var(--ring);outline-offset:0}',
  '.obg-swatch input{position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;opacity:0;cursor:pointer}',
  '.obg-menu hr{margin:4px 2px;border:0;border-top:1px solid var(--border)}',
  OBG_MANAGER_CSS
].join('\n')

var staticStyle = el('style', { 'data-obg-style': 'static', text: STATIC_CSS })
var dynamicStyle = el('style', { 'data-obg-style': 'dynamic' })
document.head.appendChild(staticStyle)
document.head.appendChild(dynamicStyle)
disposers.push(function () {
  staticStyle.remove()
  dynamicStyle.remove()
})

function cssKey(key) {
  return '"' + String(key).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

// ---------- sync: config + DOM -> headers and CSS order ----------

function pauseSidebar(reason) {
  pausedReason = reason
  document.body.classList.remove('obg-on')
  dynamicStyle.textContent = ''
  detach()
}

function queueSync() {
  if (syncQueued || disposed || pausedReason) return
  syncQueued = true
  requestAnimationFrame(function () {
    syncQueued = false
    if (disposed || pausedReason) return
    try {
      sync()
    } catch (err) {
      pauseSidebar('render')
      console.warn('[bot-groups] sync failed', err)
    }
  })
}

function attach(body) {
  if (containerObserver) containerObserver.disconnect()
  container = body
  if (!body) return
  body.setAttribute('data-obg-c', '')
  window.addEventListener('pointerdown', onPointerDown, true)
  containerObserver = new MutationObserver(function (records) {
    var foreign = records.some(function (r) {
      var t = r.target
      if (t.nodeType === 1 && t.closest && t.closest('[data-obg-header]')) return false
      if (r.type === 'childList' && t === body) {
        var nodes = Array.prototype.slice.call(r.addedNodes).concat(Array.prototype.slice.call(r.removedNodes))
        return nodes.some(function (n) { return !(n.nodeType === 1 && n.hasAttribute('data-obg-header')) })
      }
      return true
    })
    if (foreign) queueSync()
  })
  containerObserver.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-worktree-card-active', 'data-bot-sidebar-entry'] })
}

function clearFrame(el) {
  el.removeAttribute('data-obg-avatar')
  el.style.removeProperty('--obg-color')
}

function setFrame(entry) {
  if (!entry.wrapper) return
  var group = cfg.groups.find(g => g.id === cfg.assign[entry.key])
  var tint = group && group.color
  var face = entry.wrapper.querySelector('[data-obg-avatar]')
  // Both the mascot and the composite group avatar have a 32px wrapper.
  var target = tint && entry.surface && entry.surface.querySelector('.size-8:not(button):not(svg)')
  if (face && face !== target) clearFrame(face)
  if (target && target.getAttribute('data-obg-avatar') !== tint) {
    target.setAttribute('data-obg-avatar', tint)
    target.style.setProperty('--obg-color', tint)
  }
}

function detach() {
  verified = null
  if (focusList && focusList.getAttribute('tabindex') === '-1') focusList.removeAttribute('tabindex')
  focusList = null
  if (containerObserver) containerObserver.disconnect()
  containerObserver = null
  if (container) {
    closeMenu()
    closeManager()
    window.removeEventListener('pointerdown', onPointerDown, true)
    cleanupDrag()
    cancelCategoryDrag()
    container.querySelectorAll(':scope > .obg-tools, :scope > [data-index] > :is(.obg-grip,.obg-pin,.obg-hide)').forEach(node => {
      if (node.matches('.obg-hide')) node.parentNode.onpointerenter = null
      node.remove()
    })
    container.querySelectorAll('[data-obg-age],[data-obg-fold]').forEach(node => { node.removeAttribute('data-obg-age'); node.removeAttribute('data-obg-fold') })
    container.removeAttribute('data-obg-c')
    container.removeAttribute('data-obg-devices')
    container.querySelectorAll('[data-obg-avatar]').forEach(clearFrame)
    Array.prototype.slice.call(container.querySelectorAll(':scope > [data-obg-header]')).forEach(function (h) { h.remove() })
    Array.prototype.forEach.call(container.querySelectorAll(':scope > [data-obg-hidden]'), function (w) { w.removeAttribute('data-obg-hidden') })
  }
  container = null
}

function showUpdate(bar) {
  const update = runtime.update
  const old = bar.querySelector('.obg-update')
  if (!update || dismissedVersion === update.version) return old?.remove()
  const {version, state} = update
  const key = version + '-' + state
  if (old?.dataset.state === key) return
  const label = {available:'侧栏新版 v' + version, downloading:'正在下载并校验…',
    ready:'v' + version + ' 下次启动生效', error:'更新未完成，已保留原版'}[state]
  const row = el('div', {class:'obg-update','data-state':key}, [
    el('span',{text:label,role:'status',title:state === 'ready' ? '从托盘完全退出 Orca，下次从分组入口启动即可' : label})
  ])
  if (state === 'available' || state === 'error') {
    row.appendChild(el('button',{type:'button',class:'obg-download',text:state === 'error' ? '重试' : '更新',
      title:'从 GitHub 下载并校验 v' + version + '，下次启动时生效，不中断当前会话',
      onclick:event=>{
        if (!event.isTrusted || disposed || !row.isConnected || runtime.update?.version !== version ||
            runtime.update?.state !== state) return
        event.stopPropagation()
        updateRequest = version
      }}))
  }
  if (state !== 'downloading') {
    row.appendChild(el('button',{type:'button',class:'obg-later',text:'×',title:'本次不再提示','aria-label':'关闭更新提示',
      onclick:()=>{dismissedVersion = version; row.remove()}}))
  }
  if (old) old.replaceWith(row)
  else bar.appendChild(row)
}

function forgetHidden() {
  if (justHidden) clearTimeout(justHidden.timer)
  justHidden = null
}
disposers.push(forgetHidden)

function hideEntry(key, name, byKeyboard) {
  if (!saveConfig(current => M.setHidden(current, key, true))) return
  forgetHidden()
  justHidden = {key, name, focus:byKeyboard}
  waitHidden()
}

function waitHidden() {
  const item = justHidden
  clearTimeout(item.timer)
  item.timer = setTimeout(() => {
    // Leave it alone while the user is reaching for the button.
    if (container?.querySelector('.obg-undo-hide:is(:hover,:focus-within)')) return waitHidden()
    if (justHidden === item) justHidden = null
    queueSync()
  }, 6000)
}

function showHidden(bar) {
  const old = bar.querySelector('.obg-undo-hide')
  if (justHidden && !cfg.hidden[justHidden.key]) forgetHidden()
  if (!justHidden) return old?.remove()
  const {key, name, focus} = justHidden
  if (old?.dataset.key === key) return
  const undo = el('button', {type:'button', text:'撤销', 'aria-label':'撤销隐藏 ' + name, onclick:event => {
    event.stopPropagation()
    if (saveConfig(current => M.setHidden(current, key, false))) forgetHidden()
  }})
  const row = el('div', {class:'obg-undo-hide', 'data-key':key}, [
    el('span', {text:'已隐藏 ' + name, role:'status', title:name + '。以后可在「管理分类 → 已隐藏」恢复'}), undo])
  if (old) old.replaceWith(row)
  else bar.insertBefore(row, bar.querySelector('.obg-update'))
  justHidden.focus = false
  if (focus) undo.focus({preventScroll:true})
}

function addControls(body) {
  var bar = body.querySelector(':scope > .obg-tools')
  if (!bar) {
    var views = el('div', { class:'obg-views', role:'group', 'aria-label':'左栏分组方式' }, [
      el('button', { type:'button', 'data-obg-view':'category', text:'按分类', title:'按自定义分类显示，可拖动排序', onclick:()=>switchView(false) }),
      el('button', { type:'button', 'data-obg-view':'device', text:'按设备', title:'按 Bot 和群聊所属设备显示', onclick:()=>switchView(true) })
    ])
    var create = el('button', { class:'obg-create', type:'button', 'aria-label':'新建分类', title:'新建分类', onclick:()=>createGroup(null) },
      [managerIcon('add'),el('span',{class:'obg-create-text',text:'新建分类'})])
    var manage = el('button', { class:'obg-manage', type:'button', text:'管理分类', title:'移动、置顶、隐藏或恢复 Bot 和群聊', onclick: openManager })
    bar = el('div', { class:'obg-tools' }, [views, create, manage])
    bar.addEventListener('pointerdown', function (e) { e.stopPropagation() })
    body.appendChild(bar)
  }
  toggleAttr(body,'data-obg-devices',byDevice)
  showHidden(bar)
  showUpdate(bar)
  bar.querySelector('[data-obg-view=category]').setAttribute('aria-pressed',String(!byDevice))
  bar.querySelector('[data-obg-view=device]').setAttribute('aria-pressed',String(byDevice))
}

function setPinButton(entry) {
  const wrapper = entry.wrapper
  let pin = wrapper.querySelector(':scope > .obg-pin')
  if (!entry.surface || cfg.hidden[entry.key]) return pin?.remove()
  if (!pin) {
    pin = el('button', {type:'button', class:'obg-pin'}, [managerIcon('pin')])
    pin.addEventListener('pointerdown', e => e.stopPropagation())
    pin.addEventListener('click', e => {
      e.stopPropagation()
      const row = readEntries(container).find(item => item.wrapper === wrapper)
      if (!row || row.key !== pin.dataset.key) return
      const enable = pin.getAttribute('aria-pressed') !== 'true'
      if (saveConfig(current => M.setPinned(current, row.key, enable)) && enable) {
        const slot = wrapper.closest('[data-bot-sidebar-list-slot]')
        if (slot) slot.scrollTop = 0
      }
    })
    wrapper.appendChild(pin)
  }
  const pinned = cfg.pinned.includes(entry.key)
  const label = (pinned ? '取消置顶 ' : '置顶 ') + entry.name
  if (pin.dataset.key !== entry.key || pin.title !== label) {
    pin.dataset.key = entry.key
    pin.title = label
    pin.setAttribute('aria-label', label)
    pin.setAttribute('aria-pressed', String(pinned))
  }
}

// Orca draws the time, or a badge for a bot in its own window, at the end of the name line,
// then an optional fold button. Only the time may be covered; the other two are clickable.
function placeHide(wrapper, button) {
  const surface = wrapper.querySelector('[data-worktree-card-surface]')
  const name = surface?.querySelector('[data-worktree-title-inline-rename]')
  if (!name) return
  const age = surface.querySelector('[data-obg-age]')
  const badge = !age && surface.querySelector('.ml-auto')
  const fold = surface.querySelector('[data-obg-fold]')
  const box = wrapper.getBoundingClientRect(), line = name.getBoundingClientRect()
  const right = age ? age.getBoundingClientRect().right + 3 : badge ? badge.getBoundingClientRect().left - 2 :
    fold ? fold.getBoundingClientRect().left - 2 : surface.getBoundingClientRect().right - 5
  button.style.right = Math.round(box.right - right) + 'px'
  button.style.top = Math.round(line.top + line.height / 2 - box.top - 11) + 'px'
  toggleAttr(button, 'data-solid', !age)
}

function setHideButton(entry) {
  const wrapper = entry.wrapper
  let hide = wrapper.querySelector(':scope > .obg-hide')
  if (!entry.surface || cfg.hidden[entry.key]) {
    wrapper.onpointerenter = null
    return hide?.remove()
  }
  const age = entry.surface.querySelector('.ml-auto.tabular-nums:not(button)')
  const fold = entry.surface.querySelector('button[aria-expanded]')
  if (age) toggleAttr(age, 'data-obg-age', true)
  if (fold) toggleAttr(fold, 'data-obg-fold', true)
  if (!hide) {
    const button = hide = el('button', {type:'button', class:'obg-hide'}, [managerIcon('hide')])
    hide.addEventListener('pointerdown', e => e.stopPropagation())
    hide.addEventListener('click', e => {
      e.stopPropagation()
      const row = readEntries(container).find(item => item.wrapper === wrapper)
      if (row && row.key === button.dataset.key) hideEntry(row.key, row.name, e.detail === 0)
    })
    hide.addEventListener('focus', () => placeHide(wrapper, button))
    wrapper.onpointerenter = () => placeHide(wrapper, button)
    wrapper.appendChild(hide)
    if (wrapper.matches(':hover')) placeHide(wrapper, button)
  }
  const label = '从左栏隐藏 ' + entry.name
  if (hide.dataset.key !== entry.key || hide.title !== label) {
    hide.dataset.key = entry.key
    hide.title = label
    hide.setAttribute('aria-label', label)
  }
}

// Six presets and the system picker. Used while naming a category and in both category menus.
function colorChoices(value, pick, custom) {
  const names = ['蓝色','橙色','绿色','紫色','粉色','灰色']
  const row = el('div', {class:'obg-colors', role:'group', 'aria-label':'分类颜色'})
  const mark = color => row.querySelectorAll('.obg-swatch').forEach(node => {
    const own = node.classList.contains('is-custom')
    const on = own ? !M.PALETTE.includes(color) : node.dataset.color === color
    node.setAttribute('aria-pressed', String(on))
    if (own) node.style.setProperty('--obg-swatch', on ? color : 'transparent')
  })
  const choose = color => { mark(color); pick(color) }
  M.PALETTE.forEach((color, i) => {
    const b = el('button', {type:'button', class:'obg-swatch', 'data-color':color, title:names[i], 'aria-label':names[i],
      style:'--obg-swatch:' + color, onclick:e => { e.stopPropagation(); choose(color) }}, [el('i')])
    // Keep the name field focused, so picking a colour does not end the rename.
    b.addEventListener('pointerdown', e => e.stopPropagation())
    b.addEventListener('mousedown', e => e.preventDefault())
    row.appendChild(b)
  })
  if (custom) {
    const input = el('input', {type:'color', value, 'aria-label':'自定义颜色'})
    input.addEventListener('change', () => choose(input.value.toLowerCase()))
    row.appendChild(el('label', {class:'obg-swatch is-custom', title:'自定义颜色'}, [el('i'), input]))
  }
  mark(value.toLowerCase())
  return row
}

function setGrip(entry) {
  var wrapper = entry.wrapper
  if (!wrapper || !entry.surface) return
  var grip = wrapper.querySelector(':scope > .obg-grip')
  if (!grip) {
    grip = el('button', { type:'button', class:'obg-grip',
      title:'拖动排序或移到其他分类，单击选择分类',
      html:'<svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden="true"><circle cx="2" cy="3" r=".95"/><circle cx="6" cy="3" r=".95"/><circle cx="2" cy="7" r=".95"/><circle cx="6" cy="7" r=".95"/><circle cx="2" cy="11" r=".95"/><circle cx="6" cy="11" r=".95"/></svg>' })
    grip.addEventListener('click', function (e) {
      e.stopPropagation()
      var current = wrapper.querySelector(':scope > [data-bot-sidebar-entry]')
      if (current) openManager(current.getAttribute('data-bot-sidebar-entry'))
    })
    wrapper.appendChild(grip)
  }
  grip.title = cfg.pinned.includes(entry.key) ? '在已置顶区内拖动排序' : '拖动排序或移到其他分类，单击选择分类'
  var label = '移动 ' + entry.name
  if (grip.getAttribute('aria-label') !== label) grip.setAttribute('aria-label', label)
}

function sync() {
  var check = inspectSidebar(document, container)
  if (!['ready','waiting','searching'].includes(check.state)) return pauseSidebar(check.state)
  var body = check.body || null
  if (body !== container) {
    detach()
    attach(body)
  }
  var entries = body ? readEntries(body) : []
  if (new Set(entries.map(e => e.key)).size !== entries.length) return pauseSidebar('incompatible')
  var on = !!body && !searching() && entries.length > 0 && entries.some(e => e.surface)
  document.body.classList.toggle('obg-on', on)
  if (!on) {
    cancelCategoryDrag()
    if (body) {
      Array.prototype.slice.call(body.querySelectorAll(':scope > [data-obg-header]')).forEach(function (h) { h.style.display = 'none' })
    }
    if (dynamicStyle.textContent) dynamicStyle.textContent = ''
    lastLayout = []
    return
  }
  addControls(body)
  entries.forEach(function (entry) {
    var hidden = cfg.hidden[entry.key] === true
    toggleAttr(entry.wrapper, 'data-obg-hidden', hidden)
    if (!hidden) setFrame(entry)
    setPinButton(entry)
    setHideButton(entry)
    if (!hidden && !byDevice) setGrip(entry)
    else entry.wrapper.querySelector(':scope > .obg-grip')?.remove()
  })

  // Safety net: if the virtualizer still skipped rows (spacers present), keep counting the
  // bots seen last time so none of them vanishes from its group.
  if (hasSpacers(body) || !contiguous(entries)) {
    var present = {}
    entries.forEach(function (e) { present[e.key] = true })
    Object.keys(knownEntries).forEach(function (k) {
      if (!present[k]) entries.push({ ...knownEntries[k], key:k, wrapper:null, surface:null, active:false })
    })
  } else {
    knownEntries = {}
  }
  entries.forEach(function (e) { knownEntries[e.key] = { name:e.name, index:e.index, rawKey:e.rawKey, host:e.host } })

  var groups = sidebarLayout(entries)
  lastLayout = groups
  var byKey = {}
  entries.forEach(function (e) { byKey[e.key] = e })

  var rules = []
  var wanted = {}
  groups.forEach(function (g, gi) {
    var base = (gi + 1) * 1000
    wanted[g.id] = true
    var header = ensureHeader(body, g)
    header.style.order = String(base)
    header.style.display = ''
    var attention = false
    g.bots.forEach(function (b, bi) {
      if (!b.wrapper) return
      var sel = '[data-obg-c]>[data-index]:has(>[data-bot-sidebar-entry=' + cssKey(b.rawKey) + '])'
      rules.push(sel + '{order:' + (base + 1 + bi) + '}')
      if (g.collapsed) {
        // Not display:none: Orca's virtualizer measures rows, and zero-height rows break its
        // visible-range search so it stops rendering some bots (the current one included).
        // A 1px row cancelled by a -1px margin keeps every row measurable and takes no space.
        rules.push(sel + '{height:1px!important;min-height:0!important;margin-top:-1px!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important}')
        if (byKey[b.key] && byKey[b.key].wrapper && needsAttention(byKey[b.key])) attention = true
      }
    })
    toggleAttr(header, 'data-obg-attention', attention)
  })
  var css = rules.join('\n')
  var changed = dynamicStyle.textContent !== css
  if (changed) dynamicStyle.textContent = css

  Array.prototype.slice.call(body.querySelectorAll(':scope > [data-obg-header]')).forEach(function (h) {
    if (!wanted[h.getAttribute('data-obg-header')]) h.remove()
  })
  if (verified !== body || changed) {
    if (!checkSidebarLayout(body, groups, getComputedStyle)) return pauseSidebar('render')
    verified = body
  }
}

function toggleAttr(node, name, on) {
  if (on && !node.hasAttribute(name)) node.setAttribute(name, '')
  if (!on && node.hasAttribute(name)) node.removeAttribute(name)
}

function ensureHeader(body, g) {
  var header = body.querySelector(':scope > [data-obg-header=' + cssKey(g.id) + ']')
  if (!header) {
    header = el('div', { 'data-obg-header': g.id, 'aria-hidden': 'false' })
    var row = el('div', { class: 'obg-h-row', role: 'button', tabindex: '0' })
    row.appendChild(el('span', { class: 'obg-chev', html: ICON_CHEVRON }))
    if (g.device) row.appendChild(managerIcon('device','obg-host-icon'))
    if (g.pinned) row.appendChild(managerIcon('pin','obg-host-icon'))
    if (!g.builtin) row.appendChild(el('span', { class:'obg-color-dot', 'aria-hidden':'true' }))
    row.appendChild(el('span', { class: 'obg-name' }))
    row.appendChild(el('span', { class: 'obg-count' }))
    row.appendChild(el('span', { class: 'obg-dot', title: '有未读或待处理的提醒，展开分类查看' }))
    row.appendChild(el('span', { class: 'obg-spacer' }))
    var more = el('button', { class: 'obg-more', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: g.device ? '设备分组操作' : '分类操作', html: ICON_MORE })
    if (!g.builtin) {
      row.appendChild(managerIcon('grip', 'obg-head-grip'))
      wireCategoryDrag(row, g.id, false)
    }
    row.appendChild(more)
    header.appendChild(row)
    header.appendChild(el('div', { class: 'obg-empty', text: '拖入 Bot 或群聊' }))
    row.addEventListener('click', function (e) {
      if (e.target.closest('.obg-more') || e.target.closest('.obg-rename')) return
      toggleGroup(header.getAttribute('data-obg-header'))
    })
    row.addEventListener('keydown', function (e) {
      if (e.target !== row) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggleGroup(header.getAttribute('data-obg-header'))
      }
    })
    row.addEventListener('contextmenu', function (e) {
      e.preventDefault()
      e.stopPropagation()
      openMenu(header.getAttribute('data-obg-header'), { x: e.clientX, y: e.clientY }, more)
    })
    more.addEventListener('click', function (e) {
      e.stopPropagation()
      var r = more.getBoundingClientRect()
      openMenu(header.getAttribute('data-obg-header'), { x: r.left, y: r.bottom + 4 }, more)
    })
    // Keep Orca's own pointer handlers (drag reorder) away from our headers.
    header.addEventListener('pointerdown', function (e) { e.stopPropagation() })
    body.appendChild(header)
  }
  if (renaming !== g.id) header.querySelector(':scope > .obg-colors')?.remove()
  toggleAttr(header, 'data-obg-collapsed', g.collapsed)
  var row2 = header.firstChild
  var dot = row2.querySelector('.obg-color-dot')
  if (dot) dot.style.backgroundColor = g.color
  row2.setAttribute('aria-expanded', g.collapsed ? 'false' : 'true')
  row2.setAttribute('aria-label', (g.collapsed ? '展开' : '折叠') + (g.device ? '设备 ' : '分类 ') + g.name + '，' + g.bots.length + ' 项')
  if (renaming !== g.id) {
    var nameEl = header.querySelector('.obg-name')
    if (!nameEl) {
      // The rename input was replaced; restore the label.
      var input = header.querySelector('.obg-rename')
      nameEl = el('span', { class: 'obg-name' })
      if (input) input.replaceWith(nameEl)
    }
    if (nameEl.textContent !== g.name) nameEl.textContent = g.name
  }
  var count = header.querySelector('.obg-count')
  if (count.textContent !== String(g.bots.length)) count.textContent = String(g.bots.length)
  var empty = header.querySelector('.obg-empty')
  const hint = g.allPinned ? '成员均已置顶' : '拖入 Bot 或群聊'
  if (empty.textContent !== hint) empty.textContent = hint
  empty.style.display = g.bots.length === 0 ? '' : 'none'
  return header
}

function toggleGroup(id) {
  var g = lastLayout.filter(function (x) { return x.id === id })[0]
  if (g?.device) return foldDevices([g], !g.collapsed)
  saveConfig(current => M.setCollapsed(current, id, !(g && g.collapsed)))
}

function setAll(collapsed) {
  if (byDevice) {
    foldDevices(lastLayout.filter(g => g.device), collapsed)
    if (lastLayout.some(g => g.pinned)) saveConfig(current => M.setCollapsed(current, M.PINNED, collapsed))
    return
  }
  saveConfig(function (current) {
    var next = M.normalizeConfig(current)
    next.collapsed = {}
    if (collapsed) {
      next.groups.forEach(function (g) { next.collapsed[g.id] = true })
      if (next.pinned.length) next.collapsed[M.PINNED] = true
      if (lastLayout.some(g => g.id === M.UNGROUPED)) next.collapsed[M.UNGROUPED] = true
    }
    return next
  })
}

// ---------- inline rename ----------

function startRename(id, creating) {
  var header = container && container.querySelector(':scope > [data-obg-header="' + id + '"]')
  var nameEl = header && header.querySelector('.obg-name')
  if (!nameEl) return
  renaming = id
  var input = el('input', { class: 'obg-rename', type: 'text', maxlength: '40', value: nameEl.textContent, 'aria-label': '分类名称' })
  nameEl.replaceWith(input)
  if (creating) {
    header.firstChild.after(colorChoices(cfg.groups.find(g => g.id === id).color,
      color => saveConfig(current => M.setColor(current, id, color))))
    header.scrollIntoView({ block: 'nearest' })
  }
  var done = false
  function finish(save) {
    if (done || disposed || renaming !== id) return
    done = true
    renaming = null
    var value = input.value.trim()
    if (save && value) saveConfig(M.renameGroup(cfg, id, value))
    else if (creating) saveConfig(M.deleteGroup(cfg, id))
    var span = el('span', { class: 'obg-name' })
    if (input.isConnected) input.replaceWith(span)
    queueSync()
  }
  input.addEventListener('keydown', function (e) {
    e.stopPropagation()
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') finish(true)
    if (e.key === 'Escape') finish(false)
  })
  input.addEventListener('blur', function () { finish(true) })
  input.addEventListener('click', function (e) { e.stopPropagation() })
  input.addEventListener('pointerdown', function (e) { e.stopPropagation() })
  setTimeout(function () {
    input.focus()
    input.select()
  }, 0)
}

function createGroup(afterId) {
  if (byDevice) return
  var id = 'g-' + Date.now().toString(36)
  var next = M.addGroup(cfg, '新分类', id)
  if (afterId && afterId !== M.UNGROUPED) {
    var ids = next.groups.map(function (g) { return g.id })
    var target = ids.indexOf(afterId) + 1
    var steps = target - (ids.length - 1)
    if (steps < 0) next = M.moveGroup(next, id, steps)
  }
  if (!saveConfig(next)) return
  // Wait for the header to exist, then rename inline.
  requestAnimationFrame(function () {
    if (disposed || byDevice || !cfg.groups.some(g => g.id === id)) return
    sync()
    startRename(id, true)
  })
}

// ---------- menu ----------

var menu = null
function closeMenu() {
  if (!menu) return
  menu.node.remove()
  if (menu.anchor) menu.anchor.setAttribute('aria-expanded', 'false')
  document.removeEventListener('pointerdown', menu.outside, true)
  document.removeEventListener('keydown', menu.keys, true)
  menu = null
}
disposers.push(closeMenu)

function openMenu(id, at, anchor) {
  closeMenu()
  var custom = !byDevice && id !== M.UNGROUPED && id !== M.PINNED
  var idx = cfg.groups.map(function (g) { return g.id }).indexOf(id)
  var node = el('div', { class: 'obg-menu', role: 'menu' })
  function item(label, fn, opts) {
    opts = opts || {}
    var b = el('button', { type: 'button', role: 'menuitem', text: label })
    if (opts.danger) b.className = 'obg-danger'
    if (opts.disabled) b.disabled = true
    b.addEventListener('click', function (e) {
      e.stopPropagation()
      if (opts.keepOpen) return fn(b)
      closeMenu()
      fn(b)
    })
    node.appendChild(b)
    return b
  }
  if (custom) {
    item('重命名分类', function () { startRename(id) })
    node.appendChild(colorChoices(cfg.groups[idx].color, function (color) {
      closeMenu()
      saveConfig(current => M.setColor(current, id, color))
    }, true))
  }
  if (!byDevice && id !== M.PINNED) item('新建分类', function () { createGroup(id) })
  if (custom) {
    item('上移分类', function () { saveConfig(M.moveGroup(cfg, id, -1)) }, { disabled: idx <= 0 })
    item('下移分类', function () { saveConfig(M.moveGroup(cfg, id, 1)) }, { disabled: idx === -1 || idx >= cfg.groups.length - 1 })
  }
  if (!byDevice && id !== M.PINNED) node.appendChild(el('hr'))
  item('全部折叠', function () { setAll(true) })
  item('全部展开', function () { setAll(false) })
  item('管理分类…', function () { openManager() })
  if (custom) {
    node.appendChild(el('hr'))
    item('删除分类', function (b) {
      if (b.getAttribute('data-confirm') === '1') {
        closeMenu()
        saveConfig(M.deleteGroup(cfg, id))
        return
      }
      b.setAttribute('data-confirm', '1')
      b.textContent = '再点一次确认删除（条目移到未分组）'
    }, { danger: true, keepOpen: true })
  }
  document.body.appendChild(node)
  var w = node.offsetWidth
  var h = node.offsetHeight
  node.style.left = Math.max(8, Math.min(at.x, window.innerWidth - w - 8)) + 'px'
  node.style.top = Math.max(8, Math.min(at.y, window.innerHeight - h - 8)) + 'px'
  if (anchor) anchor.setAttribute('aria-expanded', 'true')
  menu = {
    node: node,
    anchor: anchor,
    outside: function (e) { if (!node.contains(e.target) && e.target !== anchor && !(anchor && anchor.contains(e.target))) closeMenu() },
    keys: function (e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeMenu()
      }
    }
  }
  document.addEventListener('pointerdown', menu.outside, true)
  document.addEventListener('keydown', menu.keys, true)
  var first = node.querySelector('button:not([disabled])')
  if (first) first.focus({ preventScroll: true })
}

var includeOffline = M.includeOffline
// ---------- drag and drop ----------

function onPointerDown(e) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return
  var t = e.target
  if (!(t instanceof Element) || drag || categoryDrag || !container || !container.contains(t) || !document.body.classList.contains('obg-on')) return
  var wrapper = t.closest('[data-obg-c] > [data-index]')
  if (!wrapper || wrapper.hasAttribute('data-obg-hidden')) return
  var grip = t.closest('.obg-grip')
  var surface = wrapper.querySelector('[data-worktree-card-surface]')
  if (!surface || (!grip && (!surface.contains(t) || t.closest('button,input,textarea,select,a,[contenteditable="true"],[data-bot-sidebar-chat]')))) return
  var entry = wrapper.querySelector(':scope > [data-bot-sidebar-entry]')
  if (!entry) return
  // Orca's own drag reorders by its flat order, which no longer matches what is shown.
  e.stopPropagation()
  if (byDevice) return
  drag = {
    pointerId: e.pointerId,
    key: entry.getAttribute('data-bot-sidebar-entry'),
    name: titleText(wrapper.querySelector('[data-worktree-title-inline-rename]')),
    wrapper: wrapper,
    x: e.clientX,
    y: e.clientY,
    started: false,
    target: null
  }
  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('pointercancel', cancelDrag, true)
  window.addEventListener('keydown', onDragKey, true)
  window.addEventListener('blur', cancelDrag)
  window.addEventListener('dragstart', blockNativeDrag, true)
}

function blockNativeDrag(e) {
  e.preventDefault()
}

function onDragKey(e) {
  if (e.key === 'Escape' && drag) {
    e.stopPropagation()
    e.preventDefault()
    cancelDrag()
  }
}

function startDrag() {
  drag.started = true
  try { drag.wrapper.setPointerCapture(drag.pointerId) } catch (_) {}
  drag.wrapper.setAttribute('data-obg-dragging', '')
  drag.ghost = el('div', { class: 'obg-ghost', text: drag.name.trim() || 'Bot' })
  drag.indicator = el('div', { class: 'obg-indicator' })
  drag.indicator.style.display = 'none'
  document.body.appendChild(drag.ghost)
  document.body.appendChild(drag.indicator)
  document.body.style.cursor = 'grabbing'
}

function onPointerMove(e) {
  if (!drag || drag.pointerId !== e.pointerId) return
  if (!drag.wrapper.isConnected) return cancelDrag()
  if (!drag.started) {
    if (Math.abs(e.clientX - drag.x) < 5 && Math.abs(e.clientY - drag.y) < 5) return
    startDrag()
  }
  e.preventDefault()
  drag.ghost.style.left = e.clientX + 12 + 'px'
  drag.ghost.style.top = e.clientY + 8 + 'px'
  drag.x = e.clientX
  drag.y = e.clientY
  if (!drag.frame) updateDrop()
}

function updateDrop() {
  if (!drag) return
  drag.frame = 0
  var slot = document.querySelector('[data-bot-sidebar-list-slot]')
  if (!slot || !drag.wrapper.isConnected) return cancelDrag()
  var r = slot.getBoundingClientRect()
  var y = drag.y
  var previous = slot.scrollTop
  if (drag.x >= r.left && drag.x <= r.right && y >= r.top && y <= r.bottom) {
    if (y < r.top + 28) slot.scrollTop -= 7
    else if (y > r.bottom - 28) slot.scrollTop += 7
  }
  drag.target = dropTarget(drag.x, y)
  paintTarget()
  if (slot.scrollTop !== previous) drag.frame = requestAnimationFrame(updateDrop)
}

// Finds where a drop lands: { groupId, beforeKey, line: {x, y, w} | null, header }.
function dropTarget(x, y) {
  var slot = document.querySelector('[data-bot-sidebar-list-slot]')
  var bounds = slot ? slot.getBoundingClientRect() : null
  if (!bounds || x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null
  var items = []
  lastLayout.forEach(function (g) {
    var header = container.querySelector(':scope > [data-obg-header="' + g.id + '"]')
    if (header) items.push({ kind: 'header', group: g, node: header })
    if (g.collapsed) return
    g.bots.forEach(function (b, i) {
      if (b.wrapper && b.wrapper.isConnected) items.push({ kind: 'bot', group: g, bot: b, next: g.bots[i + 1] || null, node: b.wrapper })
    })
  })
  var best = null
  for (var i = 0; i < items.length; i++) {
    var r = items[i].node.getBoundingClientRect()
    if (r.height === 0) continue
    if (y >= r.top && y <= r.bottom) {
      best = { item: items[i], rect: r }
      break
    }
    if (y > r.bottom) best = { item: items[i], rect: r, below: true }
  }
  if (!best) return null
  var it = best.item
  if (cfg.pinned.includes(drag.key) && !it.group.pinned) return null
  var r2 = best.rect
  if (it.kind === 'header') {
    return { groupId: it.group.id, beforeKey: null, header: it.node, line: null }
  }
  if (it.bot.key === drag.key) return null
  var upper = !best.below && y < r2.top + r2.height / 2
  var beforeKey = upper ? it.bot.key : it.next ? it.next.key : null
  return {
    groupId: it.group.id,
    beforeKey: beforeKey,
    header: null,
    line: { x: r2.left + 6, y: upper ? r2.top - 1 : r2.bottom - 1, w: r2.width - 12 }
  }
}

function paintTarget() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-obg-drop-header]'), function (h) { h.removeAttribute('data-obg-drop-header') })
  var t = drag && drag.target
  if (!t) {
    drag.indicator.style.display = 'none'
    return
  }
  if (t.header) {
    t.header.setAttribute('data-obg-drop-header', '')
    drag.indicator.style.display = 'none'
    return
  }
  drag.indicator.style.display = ''
  drag.indicator.style.left = t.line.x + 'px'
  drag.indicator.style.top = t.line.y + 'px'
  drag.indicator.style.width = t.line.w + 'px'
}

function cleanupDrag() {
  window.removeEventListener('pointermove', onPointerMove, true)
  window.removeEventListener('pointerup', onPointerUp, true)
  window.removeEventListener('pointercancel', cancelDrag, true)
  window.removeEventListener('keydown', onDragKey, true)
  window.removeEventListener('blur', cancelDrag)
  window.removeEventListener('dragstart', blockNativeDrag, true)
  if (!drag) return
  if (drag.started) {
    if (drag.frame) cancelAnimationFrame(drag.frame)
    if (drag.wrapper.hasPointerCapture(drag.pointerId)) drag.wrapper.releasePointerCapture(drag.pointerId)
    drag.wrapper.removeAttribute('data-obg-dragging')
    drag.ghost.remove()
    drag.indicator.remove()
    document.body.style.cursor = ''
    Array.prototype.forEach.call(document.querySelectorAll('[data-obg-drop-header]'), function (h) { h.removeAttribute('data-obg-drop-header') })
    // The pointerup after a drag must not open the bot.
    var swallow = function (ev) {
      ev.stopPropagation()
      ev.preventDefault()
    }
    window.addEventListener('click', swallow, true)
    setTimeout(function () { window.removeEventListener('click', swallow, true) }, 0)
  }
  drag = null
}

function cancelDrag() {
  cleanupDrag()
}
disposers.push(cancelDrag)

function onPointerUp(e) {
  if (!drag || drag.pointerId !== e.pointerId) return
  var d = drag
  if (d.started) d.target = d.wrapper.isConnected && dropTarget(e.clientX, e.clientY)
  cleanupDrag()
  if (d.started && d.target) {
    if (d.target.groupId === M.PINNED) {
      saveConfig(M.setPinned(cfg, d.key, true, d.target.header ? undefined : d.target.beforeKey))
      return
    }
    var next = M.moveBot(cfg, M.includeOffline(cfg, readEntries(container)), d.key, d.target.groupId, d.target.beforeKey)
    saveConfig(d.target.header ? M.setCollapsed(next, d.target.groupId, false) : next)
  }
}

// ---------- ⌘↑ / ⌘↓ ----------

function editableFocused() {
  var a = document.activeElement
  if (!a || a === document.body) return false
  if (a.closest('.xterm, .monaco-editor, [role="textbox"], [contenteditable=""], [contenteditable="true"]')) return true
  return /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)
}

function onKeyDown(e) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  var mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  if (!mod || e.altKey || e.shiftKey || e.isComposing) return
  if (editableFocused() || menu || dialog) return
  if (!container || !container.isConnected || !document.body.classList.contains('obg-on')) return
  var list = container.parentElement
  if (!list || list.getClientRects().length === 0) return
  if (document.activeElement !== list && !container.contains(document.activeElement)) return
  var entries = readEntries(container)
  var groups = sidebarLayout(entries)
  var current = entries.filter(function (x) { return x.active })[0]
  var step = M.neighbour(groups, current ? current.key : null, e.key === 'ArrowUp' ? 'up' : 'down')
  e.preventDefault()
  e.stopImmediatePropagation()
  if (!step.target) return
  var target = entries.filter(function (x) { return x.key === step.target })[0]
  if (!target || !target.surface) return
  target.surface.click()
  target.wrapper.scrollIntoView({ block: 'nearest' })
  keepSidebarFocus()
}

// Opening a bot focuses its chat composer; take focus back so the next ⌘↑/⌘↓ still switches.
var focusList = null
function keepSidebarFocus() {
  var list = container && container.parentElement
  if (!list) return
  var tries = 0
  ;(function check() {
    if (disposed || !list.isConnected || container?.parentElement !== list) return
    tries += 1
    var a = document.activeElement
    if (a && a.closest && a.closest('.ProseMirror')) {
      if (!list.hasAttribute('tabindex')) {
        list.setAttribute('tabindex', '-1')
        focusList = list
      }
      list.focus({ preventScroll: true })
      return
    }
    if (tries < 15) setTimeout(check, 20)
  })()
}

window.addEventListener('keydown', onKeyDown, true)
disposers.push(function () { window.removeEventListener('keydown', onKeyDown, true) })

// ---------- lifecycle ----------

// If the controller exits or stops renewing this view, let the native list
// take over even when no process is left to send an explicit disable.
var leaseDeadline = Date.now() + 14000

// The Bots list can be unmounted and mounted again (section folded, layout switch); a light
// poll notices a new list body without observing the whole document.
var poll = setInterval(function () {
  if (Date.now() >= leaseDeadline) {
    window.__orcaBotGroups?.dispose()
    return
  }
  if (pausedReason) return
  var check = inspectSidebar(document, container)
  if (!['ready','waiting','searching'].includes(check.state)) return pauseSidebar(check.state)
  if ((check.body || null) !== container || (container && !document.body.classList.contains('obg-on'))) queueSync()
}, 400)
disposers.push(function () { clearInterval(poll) })
function onSearchInput(e) {
  if (e.target && e.target.closest && e.target.closest('[data-bot-sidebar-search]')) queueSync()
}
document.addEventListener('input', onSearchInput, true)
disposers.push(function () { document.removeEventListener('input', onSearchInput, true) })

queueSync()

window.__orcaBotGroups = {
  version: VERSION,
  pulse: function () {
    leaseDeadline = Date.now() + 14000
    // Some releases load workspace styles after the first frame. Avoid a
    // computed-style read while React is updating or the window is hidden.
    if (!pausedReason && !syncQueued && !document.hidden && verified && verified === container &&
        container.isConnected && !searching() && document.body.classList.contains('obg-on')) {
      try {
        if (!checkSidebarLayout(container, lastLayout, getComputedStyle)) pauseSidebar('render')
      } catch (_) { pauseSidebar('render') }
    }
    const request = updateRequest
    updateRequest = ''
    return { updateRequest:request, active: !!container && container === verified && document.body.classList.contains('obg-on'),
      searching: searching(), reason: pausedReason }
  },
  setRuntime: function(info) {
    runtime = info
    queueSync()
    if(dialog) dialog.refresh()
  },
  exportConfig: function () { return JSON.parse(JSON.stringify(cfg)) },
  importConfig: function (raw) { saveConfig(M.normalizeConfig(raw)) },
  openManager: openManager,
  status: function () {
    var body = findContainer()
    return {
      version: VERSION,
      attached: !!body && body === container,
      active: document.body.classList.contains('obg-on'),
      storageFailed: storageFailed,
      groups: lastLayout.map(function (g) { return { id: g.id, name: g.name, count: g.bots.length, collapsed: g.collapsed } })
    }
  },
  step: function (direction) {
    onKeyDown({ key: direction === 'up' ? 'ArrowUp' : 'ArrowDown', metaKey: IS_MAC, ctrlKey: !IS_MAC, altKey: false, shiftKey: false, preventDefault: function () {}, stopImmediatePropagation: function () {} })
  },
  dispose: function () {
    disposed = true
    disposers.forEach(function (fn) {
      try {
        fn()
      } catch (_) {
        /* keep disposing */
      }
    })
    detach()
    document.body.classList.remove('obg-on')
    if (window.__orcaBotGroups && window.__orcaBotGroups.version === VERSION) delete window.__orcaBotGroups
  }
}
