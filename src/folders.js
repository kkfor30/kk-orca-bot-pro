// Orca 1.4.315 keeps its own bot folders in localStorage. Pinned and hidden entries are two
// ordinary folders there, so nothing is lost when this tool is not running.
// Pure functions: Orca's layout <-> the config used by the manager. Only differences are
// written back, so names, icons and fields this tool does not know stay as Orca saved them.
/* global OBG_MODEL */
var OBG_FOLDERS = (function () {
  'use strict'
  var M = typeof module !== 'undefined' && module.exports ? require('./model.js') : OBG_MODEL
  const LOOSE = 'kk-loose', PIN = 'kk-pinned', HIDE = 'kk-hidden', DEVICE = 'kk-device:'
  const special = {
    [PIN]: {id:PIN, name:'置顶', icon:{type:'emoji', emoji:'📌'}, color:'#397add', folded:false},
    [HIDE]: {id:HIDE, name:'已隐藏', icon:{type:'emoji', emoji:'🙈'}, color:'#5e758b', folded:true}
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  const strings = v => Array.isArray(v) && v.every(k => typeof k === 'string' && k)
  const groupId = id => 'g-' + id
  const folderId = id => id.slice(2)

  // Throws on anything unexpected. The caller must then leave the stored value alone.
  function read(raw) {
    if (raw == null) return {folders:[], loose:[]}
    const data = JSON.parse(raw)
    if (!isRecord(data) || !Array.isArray(data.folders) || (data.loose !== undefined && !strings(data.loose))) throw Error('未知的文件夹数据')
    const ids = new Set()
    for (const f of data.folders) {
      if (!isRecord(f) || typeof f.id !== 'string' || !f.id || ids.has(f.id) || typeof f.name !== 'string' || !strings(f.keys)) throw Error('未知的文件夹数据')
      ids.add(f.id)
    }
    return {...data, loose:data.loose || []}
  }
  const write = layout => layout.folders.length || layout.loose.length ? JSON.stringify(layout) : null

  // This tool's own record. from: where a pinned or hidden entry goes back to.
  // saved: the user's folders while Orca shows the device view, or null when Orca has them.
  function readHome(raw) {
    let data
    try { data = JSON.parse(raw) } catch (_) { /* Only the way back is lost. */ }
    const from = Object.create(null)
    if (isRecord(data?.from)) for (const [key, v] of Object.entries(data.from)) {
      if (isRecord(v)) from[key] = {folder:typeof v.folder === 'string' ? v.folder : null, at:Number.isInteger(v.at) ? v.at : -1, pinned:v.pinned === true}
    }
    let saved = null
    let device = data?.view === 'device'
    try { if (device && data.saved) saved = read(JSON.stringify(data.saved)) } catch (_) { device = false /* Keep what Orca shows. */ }
    return {version:1, from, moved:data?.moved === true, view:device ? 'device' : 'folder', saved,
      folds:strings(data?.folds) ? data.folds : [], labels:isRecord(data?.labels) ? data.labels : {}}
  }

  function split(name) {
    const lead = new Intl.Segmenter(undefined, {granularity:'grapheme'}).segment(name)[Symbol.iterator]().next().value?.segment || ''
    const rest = name.slice(lead.length).trim()
    return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(lead) && rest ? {emoji:lead, name:rest} : {emoji:'', name}
  }
  const title = f => f.icon?.type === 'emoji' ? f.icon.emoji + ' ' + f.name : f.name
  // Hidden entries are the last folder for the user. While this tool runs, Orca gets that folder
  // first and closed: it only draws rows near the visible part, and its header, which the
  // renderer keeps out of sight, tells what the entries in it need.
  function moveHidden(layout, first) {
    const hidden = layout.folders.find(f => f.id === HIDE), rest = layout.folders.filter(f => f !== hidden)
    if (!hidden) return layout
    return {...layout, folders:first ? [{...hidden, folded:true}, ...rest] : [...rest, {...hidden, folded:true}]}
  }
  const keysOf = (layout, id) => layout.folders.find(f => f.id === id)?.keys || []

  // 1.4.316 uses folder:<id> slots to interleave folders and loose bots.
  // Special folders must stay before every slot, including newly discovered bots.
  const isSlot = key => key.startsWith('folder:')
  function orderedRoot(layout) {
    const pin = layout.folders.find(f => f.id === PIN)
    const folders = pin ? [pin, ...layout.folders.filter(f => f !== pin)] : layout.folders
    const loose = layout.loose.filter(k => k !== 'folder:' + PIN && k !== 'folder:' + HIDE)
    return {...layout, folders, loose}
  }

  // 1.4.315 always paints loose rows first. Keep them in an expanded, headerless
  // last folder while pinned, and unwrap it on read, disable or version change.
  function display(layout, legacyOrder, seen) {
    const shown = moveHidden(orderedRoot(layout), true)
    if (!legacyOrder || !keysOf(shown, PIN).length) return shown
    const filed = new Set(shown.folders.flatMap(f => f.keys))
    const keys = [...new Set([...seen, ...shown.loose])].filter(k => !isSlot(k) && !filed.has(k))
    if (!keys.length) return shown
    const tail = {id:LOOSE, icon:'Layers', name:'未分组', folded:false, keys}
    return {...shown, folders:[...shown.folders, tail], loose:[]}
  }

  function toConfig(layout, home) {
    const raw = {version:1, groups:[], assign:{}, order:{[M.UNGROUPED]:layout.loose.filter(k => !isSlot(k))}, pinned:[], collapsed:{}, hidden:{}}
    for (const f of layout.folders) {
      if (f.id === PIN || f.id === HIDE || f.id.startsWith(DEVICE)) continue
      const id = groupId(f.id)
      raw.groups.push({id, name:title(f), color:f.color})
      raw.order[id] = f.keys.slice()
      for (const key of f.keys) raw.assign[key] = id
      if (f.folded) raw.collapsed[id] = true
    }
    const away = [...keysOf(layout, PIN), ...keysOf(layout, HIDE)]
    const back = away.map(key => [key, home.from[key]]).filter(([, v]) => v).sort((a, b) => a[1].at - b[1].at)
    for (const [key, {folder, at}] of back) {
      const id = folder && layout.folders.some(f => f.id === folder) ? groupId(folder) : M.UNGROUPED
      if (id !== M.UNGROUPED) raw.assign[key] = id
      const order = raw.order[id]
      if (id !== M.UNGROUPED || order.length) order.splice(at < 0 ? order.length : Math.min(at, order.length), 0, key)
    }
    raw.pinned = keysOf(layout, PIN).slice()
    for (const key of keysOf(layout, HIDE)) {
      raw.hidden[key] = true
      if (home.from[key]?.pinned) raw.pinned.push(key)
    }
    if (layout.folders.find(f => f.id === PIN)?.folded) raw.collapsed[M.PINNED] = true
    return M.normalizeConfig(raw)
  }

  // Members of one folder as the sidebar should show them.
  function members(cfg, id, hiddenOrder) {
    if (id === HIDE) return [...new Set([...hiddenOrder, ...Object.keys(cfg.hidden)])].filter(k => cfg.hidden[k])
    if (id === PIN) return cfg.pinned.filter(k => !cfg.hidden[k])
    const group = groupId(id), mine = k => cfg.assign[k] === group
    return [...new Set([...(cfg.order[group] || []).filter(mine), ...Object.keys(cfg.assign).filter(mine)])]
      .filter(k => !cfg.hidden[k] && !cfg.pinned.includes(k))
  }

  function toLayout(layout, before, after) {
    const was = new Map(before.groups.map(g => [g.id, g])), now = new Map(after.groups.map(g => [g.id, g]))
    let folders = layout.folders.filter(f => !was.has(groupId(f.id)) || now.has(groupId(f.id))).map(f => ({...f}))
    for (const g of after.groups) {
      const old = was.get(g.id), {emoji, name} = split(g.name)
      let f = folders.find(f => f.id === folderId(g.id))
      if (!f) {
        f = {id:folderId(g.id), name, icon:emoji ? {type:'emoji', emoji} : 'Layers', color:g.color, folded:after.collapsed[g.id] === true, keys:[]}
        const last = folders.findIndex(f => f.id === HIDE)
        folders.splice(last < 0 ? folders.length : last, 0, f)
      } else if (old) {
        if (old.name !== g.name) {
          f.name = name
          if (emoji) f.icon = {type:'emoji', emoji}
          else if (f.icon?.type === 'emoji') f.icon = 'Layers'
        }
        if (old.color !== g.color) f.color = g.color
        if (!!before.collapsed[g.id] !== !!after.collapsed[g.id]) f.folded = after.collapsed[g.id] === true
      }
    }
    const ids = list => list.map(g => g.id).filter(id => was.has(id) && now.has(id))
    if (!same(ids(before.groups), ids(after.groups)) || after.groups.some(g => !was.has(g.id))) {
      const sorted = after.groups.map(g => folders.find(f => f.id === folderId(g.id)))
      folders = folders.map(f => now.has(groupId(f.id)) ? sorted.shift() : f)
    }
    const hiddenOrder = keysOf(layout, HIDE)
    for (const id of [PIN, HIDE]) {
      if (folders.some(f => f.id === id) || !members(after, id, hiddenOrder).length) continue
      const f = {...special[id], keys:[]}
      if (id === PIN) folders.unshift(f)
      else folders.push(f)
    }
    const pin = folders.find(f => f.id === PIN)
    if (pin && !!before.collapsed[M.PINNED] !== !!after.collapsed[M.PINNED]) pin.folded = after.collapsed[M.PINNED] === true
    for (const f of folders) {
      const next = members(after, f.id, hiddenOrder)
      if (f.id === PIN || f.id === HIDE || now.has(groupId(f.id))) if (!same(f.keys, next)) f.keys = next
    }
    folders = folders.filter(f => (f.id !== PIN && f.id !== HIDE) || f.keys.length)
    // An empty list means Orca's own order. Keep it that way instead of freezing a partial one.
    const filed = new Set(folders.flatMap(f => f.keys)), known = new Set(layout.loose)
    const loose = layout.loose.filter(k => !filed.has(k))
    if (layout.loose.length) {
      for (const f of layout.folders) for (const k of f.keys) if (!filed.has(k) && !known.has(k)) { known.add(k); loose.push(k) }
      const order = after.order[M.UNGROUPED] || [], at = k => order.includes(k) ? order.indexOf(k) : order.length
      const sorted = loose.filter(k => !isSlot(k)).sort((a, b) => at(a) - at(b))
      let i = 0
      for (const [index, key] of loose.entries()) if (!isSlot(key)) loose[index] = sorted[i++]
    }
    return {...layout, folders, loose}
  }

  // Remember the way back. cfg is the config just written, or the one before a change made
  // with Orca's own menu, so entries moved there can be restored too. known: what another
  // window has recorded since, which is newer than cfg.
  function learn(home, cfg, layout, known) {
    const from = Object.create(null)
    for (const id of [PIN, HIDE]) for (const key of keysOf(layout, id)) {
      const group = cfg.assign[key]
      from[key] = known?.[key] || {folder:group ? folderId(group) : null, at:(cfg.order[group || M.UNGROUPED] || []).indexOf(key),
        pinned:id === HIDE && cfg.pinned.includes(key)}
    }
    return {...home, from}
  }

  // The user's own folders, whichever view Orca shows right now.
  function open(live, home, before, newer) {
    const tail = live.folders.find(f => f.id === LOOSE)
    if (tail) live = {...live, folders:live.folders.filter(f => f !== tail), loose:[...new Set([...live.loose, ...tail.keys])]}
    let layout = live = moveHidden(orderedRoot(live), false)
    if (home.saved) {
      layout = underDevices(live, home)
      home = {...home, saved:layout, folds:live.folders.filter(f => f.id.startsWith(DEVICE) && f.folded).map(f => f.id.slice(DEVICE.length))}
    }
    home = learn(home, before || toConfig(layout, home), layout, newer && home.from)
    return {layout, home, cfg:toConfig(layout, home)}
  }

  // In the device view only pinning, hiding and folders made in Orca carry over.
  function underDevices(live, home) {
    const cfg = toConfig(home.saved, home), next = JSON.parse(JSON.stringify(cfg))
    const pins = keysOf(live, PIN)
    next.hidden = Object.fromEntries(keysOf(live, HIDE).map(k => [k, true]))
    next.pinned = [...pins, ...cfg.pinned.filter(k => next.hidden[k] && !pins.includes(k))]
    const out = toLayout(home.saved, cfg, next)
    let folders = out.folders.map(f => live.folders.find(x => x.id === f.id && (f.id === PIN || f.id === HIDE)) || f)
    for (const f of live.folders) {
      if (f.id.startsWith(DEVICE) || folders.some(x => x.id === f.id)) continue
      const taken = new Set(f.keys), last = folders.findIndex(x => x.id === HIDE)
      folders = folders.map(x => ({...x, keys:x.keys.filter(k => !taken.has(k))}))
      folders.splice(last < 0 ? folders.length : last, 0, f)
      out.loose = out.loose.filter(k => !taken.has(k))
    }
    return {...out, folders}
  }

  // The same entries, filed by the computer they belong to. seen: entries not in any folder.
  function byDevice(layout, home, seen) {
    const own = id => layout.folders.filter(f => f.id === id)
    const aside = new Set([...keysOf(layout, PIN), ...keysOf(layout, HIDE)])
    const all = new Set([...layout.folders.flatMap(f => f.keys), ...layout.loose, ...seen])
    const hosts = new Map()
    for (const key of all) {
      const host = key.split('/')[0]
      if (isSlot(key) || aside.has(key)) continue
      if (!hosts.has(host)) hosts.set(host, [])
      hosts.get(host).push(key)
    }
    const {compare} = new Intl.Collator('zh-CN', {numeric:true, sensitivity:'accent'})
    const name = host => home.labels[host] || (host === 'local' ? '本机' : host.startsWith('ssh:') ? 'SSH' : '远程设备')
    const count = new Map()
    const folders = [...hosts.keys()].sort((a, b) => compare(name(a), name(b)) || (a < b ? -1 : 1)).map(host => {
      const n = (count.get(name(host)) || 0) + 1
      count.set(name(host), n)
      return {id:DEVICE + host, name:name(host) + (n > 1 ? ' · ' + n : ''), icon:host === 'local' ? 'House' : 'Network',
        color:'#5e758b', folded:home.folds.includes(host), keys:hosts.get(host)}
    })
    return {...layout, folders:[...own(PIN), ...folders, ...own(HIDE)], loose:[]}
  }

  // One-time move from the layout this tool used before Orca had folders.
  function fromLegacy(current, old) {
    const next = JSON.parse(JSON.stringify(current))
    const mine = new Set(current.groups.map(g => g.id))
    const placed = new Set([...Object.keys(current.assign), ...current.pinned, ...Object.keys(current.hidden)])
    for (const g of old.groups) if (!mine.has(g.id)) next.groups.push({...g})
    for (const [key, id] of Object.entries(old.assign)) if (!placed.has(key)) next.assign[key] = id
    for (const g of old.groups) if (!mine.has(g.id)) {
      next.order[g.id] = (old.order[g.id] || []).slice()
      if (old.collapsed[g.id]) next.collapsed[g.id] = true
    }
    next.pinned.push(...old.pinned.filter(k => !placed.has(k)))
    for (const key of Object.keys(old.hidden)) if (!placed.has(key)) next.hidden[key] = true
    return M.normalizeConfig(next)
  }
  return {PIN, HIDE, LOOSE, display, read, write, moveHidden, readHome, toConfig, toLayout, learn, open, byDevice, fromLegacy, keysOf}
})()
if (typeof module !== 'undefined' && module.exports) module.exports = OBG_FOLDERS
