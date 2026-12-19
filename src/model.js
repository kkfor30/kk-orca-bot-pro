// Pure grouping logic shared by the injected renderer runtime and the Node tests.
// No DOM, no Orca APIs: everything here takes plain data and returns plain data.
/* eslint-disable no-var */
var OBG_MODEL = (function () {
  'use strict'

  var UNGROUPED = '__ungrouped'
  var PINNED = '__pinned'
  var CONFIG_VERSION = 1

  var PALETTE = ['#397add', '#d77b24', '#189979', '#9761d5', '#c84976', '#5e758b']
  function colorFor(value, index) {
    return typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : PALETTE[index % PALETTE.length]
  }

  function emptyConfig() {
    return {
      version: CONFIG_VERSION,
      groups: [],
      // botKey -> groupId
      assign: {},
      // groupId -> [botKey] display order inside the group
      order: {},
      pinned: [],
      collapsed: {},
      hidden: {}
    }
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v)
  }

  // Accepts anything (corrupt storage, older versions) and returns a valid config.
  function normalizeConfig(raw) {
    var cfg = emptyConfig()
    if (!isPlainObject(raw)) return cfg
    var seen = Object.create(null)
    if (Array.isArray(raw.groups)) {
      raw.groups.forEach(function (g) {
        if (!isPlainObject(g) || typeof g.id !== 'string' || !g.id || !/^g-[A-Za-z0-9-]{1,80}$/.test(g.id) || seen[g.id]) return
        var name = typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 40) : '未命名分组'
        seen[g.id] = true
        cfg.groups.push({ id: g.id, name: name, color: colorFor(g.color,cfg.groups.length) })
      })
    }
    if (isPlainObject(raw.assign)) {
      Object.keys(raw.assign).forEach(function (k) {
        var gid = raw.assign[k]
        if (typeof gid === 'string' && seen[gid]) cfg.assign[k] = gid
      })
    }
    if (isPlainObject(raw.order)) {
      Object.keys(raw.order).forEach(function (gid) {
        if ((seen[gid] || gid === UNGROUPED) && Array.isArray(raw.order[gid])) {
          cfg.order[gid] = raw.order[gid].filter(function (k, i, a) {
            return typeof k === 'string' && a.indexOf(k) === i
          })
        }
      })
    }
    if (Array.isArray(raw.pinned)) {
      cfg.pinned = [...new Set(raw.pinned.filter(key => typeof key === 'string' && key))]
    }
    if (isPlainObject(raw.hidden)) {
      Object.keys(raw.hidden).forEach(function (key) {
        if (raw.hidden[key] === true) cfg.hidden[key] = true
      })
    }
    if (isPlainObject(raw.collapsed)) {
      Object.keys(raw.collapsed).forEach(function (gid) {
        if ((seen[gid] || gid === UNGROUPED || gid === PINNED) && raw.collapsed[gid] === true) cfg.collapsed[gid] = true
      })
    }
    return cfg
  }

  function clone(cfg) {
    return JSON.parse(JSON.stringify(cfg))
  }

  // Keep ordering even if the current host filter omits some entries.
  function includeOffline(cfg, entries) {
    const present = new Set(entries.map(x => x.key))
    const combined = entries.slice()
    for (const key of Object.values(cfg.order).flat()) {
      if (!present.has(key)) {
        combined.push({key, name:'', index:combined.length})
        present.add(key)
      }
    }
    return combined
  }

  function groupOf(cfg, key) {
    var gid = cfg.assign[key]
    return gid && cfg.groups.some(function (g) { return g.id === gid }) ? gid : UNGROUPED
  }

  // Builds the display layout: groups in order, each with its bots in order.
  // Bots without a saved position come after the saved ones, in Orca's order.
  function layout(cfg, entries, includeHidden) {
    var buckets = {}
    var groups = cfg.groups.concat([{ id: UNGROUPED, name: '未分组' }])
    groups.forEach(function (g) { buckets[g.id] = [] })
    entries.forEach(function (e) {
      if (includeHidden || !cfg.hidden || cfg.hidden[e.key] !== true) buckets[groupOf(cfg, e.key)].push(e)
    })
    return groups
      .map(function (g) {
        var saved = cfg.order[g.id] || []
        var bots = buckets[g.id].slice().sort(function (a, b) {
          var ia = saved.indexOf(a.key)
          var ib = saved.indexOf(b.key)
          if (ia === -1 && ib === -1) return a.index - b.index
          if (ia === -1) return 1
          if (ib === -1) return -1
          return ia - ib
        })
        return {
          id: g.id,
          name: g.name,
          color: g.color,
          builtin: g.id === UNGROUPED,
          collapsed: cfg.collapsed[g.id] === true,
          bots: bots
        }
      })
      .filter(function (g) {
        // 「未分组」只在有 Bot 时出现；自建分组即使为空也显示，方便拖入。
        return !g.builtin || g.bots.length > 0 || !cfg.groups.length
      })
  }

  // Project the existing layout onto host identities. A folded category still
  // contributes members, whereas hidden entries have already been filtered out.
  function deviceLayout(categories, folded) {
    const devices = new Map()
    for (const category of categories) for (const entry of category.bots) {
      const prefix = entry.rawKey.split('/')[0]
      const native = prefix === 'local' || prefix.startsWith('runtime:') || prefix.startsWith('ssh:')
      const id = 'device:' + (native ? prefix : 'label:' + (entry.host || ''))
      if (!devices.has(id)) {
        devices.set(id, { id, name:entry.host || '未识别设备', device:true, builtin:true,
          collapsed:folded.has(id), bots:[] })
      }
      devices.get(id).bots.push(entry)
    }
    const groups = [...devices.values()]
    const { compare } = new Intl.Collator('zh-CN', { numeric:true, sensitivity:'accent' })
    groups.sort((a,b) => compare(a.name,b.name) || a.id.localeCompare(b.id))
    // Two paired hosts can have the same display name, especially before
    // the CLI has returned their aliases. Never combine their fold states.
    const seen = new Map()
    for (const group of groups) {
      const n = (seen.get(group.name) || 0) + 1
      seen.set(group.name, n)
      if (n > 1) group.name += ' · ' + n
    }
    return groups
  }

  // Pinning changes the sidebar projection only. The manager and drag/drop
  // still see the original categories, including each pinned item's position.
  function sidebarLayout(cfg, entries, deviceFolds) {
    const categories = layout(cfg, entries)
    const groups = deviceFolds ? deviceLayout(categories, deviceFolds) : categories
    if (!cfg.pinned.length) return groups
    const visible = new Map(groups.flatMap(g => g.bots.map(b => [b.key, b])))
    const pins = cfg.pinned.map(key => visible.get(key)).filter(Boolean)
    if (!pins.length) return groups
    const moved = new Set(pins)
    for (const group of groups) {
      const count = group.bots.length
      group.bots = group.bots.filter(b => !moved.has(b))
      group.allPinned = count > 0 && !group.bots.length
    }
    return [{ id:PINNED, name:'已置顶', builtin:true, pinned:true,
      collapsed:cfg.collapsed[PINNED] === true, bots:pins },
      ...groups.filter(g => !g.builtin || g.bots.length)]
  }

  function setPinned(cfg, key, enabled, beforeKey) {
    const next = clone(cfg)
    if (enabled && beforeKey === key) return next
    next.pinned = next.pinned.filter(k => k !== key)
    if (enabled) {
      const index = beforeKey === undefined ? 0 : next.pinned.indexOf(beforeKey)
      next.pinned.splice(index < 0 ? next.pinned.length : index, 0, key)
    }
    if (enabled || !next.pinned.length) delete next.collapsed[PINNED]
    return next
  }

  // Only rearrange the manager's view. Stable ties keep the user's layout order.
  function managerOrder(members, mode) {
    const rows = members.slice()
    if (mode === 'native') return rows.sort((a, b) => a.index - b.index)
    if (mode === 'attention') return rows.sort((a, b) => Number(!!b.attention) - Number(!!a.attention))
    if (mode !== 'device' && mode !== 'name') return rows
    const { compare } = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'accent' })
    if (mode === 'name') return rows.sort((a, b) => compare(a.displayName, b.displayName))
    return rows.sort((a, b) => Number(!a.host) - Number(!b.host) || compare(a.host || '', b.host || ''))
  }

  // Flat display order, as the sidebar shows it.
  function displayOrder(groups) {
    var out = []
    groups.forEach(function (g) {
      g.bots.forEach(function (b) {
        out.push({ key: b.key, groupId: g.id, hidden: g.collapsed })
      })
    })
    return out
  }

  // ⌘↑/⌘↓: the neighbour among visible bots. Collapsed groups are skipped.
  // When the current bot sits in a collapsed group, its position still anchors the step.
  // Returns { target: key } | { boundary: true } | { none: true }.
  function neighbour(groups, currentKey, direction) {
    var flat = displayOrder(groups)
    var visible = flat.filter(function (r) { return !r.hidden })
    if (visible.length === 0) return { none: true }
    var pos = -1
    for (var i = 0; i < flat.length; i++) if (flat[i].key === currentKey) pos = i
    if (pos === -1) {
      return { target: (direction === 'up' ? visible[visible.length - 1] : visible[0]).key }
    }
    var step = direction === 'up' ? -1 : 1
    for (var j = pos + step; j >= 0 && j < flat.length; j += step) {
      if (!flat[j].hidden) return { target: flat[j].key }
    }
    return { boundary: true }
  }

  function writeOrder(next, groups) {
    next.order = {}
    groups.forEach(function (g) {
      next.order[g.id] = g.bots.map(function (b) { return b.key })
    })
  }

  // Moves a bot into group `toGroup` before bot `beforeKey` (null = end of group).
  function moveBot(cfg, entries, key, toGroup, beforeKey) {
    var next = clone(cfg)
    if (beforeKey === key && groupOf(cfg, key) === toGroup) return next
    var groups = layout(next, entries, true)
    if (toGroup !== UNGROUPED && !next.groups.some(function (g) { return g.id === toGroup })) return next
    if (!groups.some(function (g) { return g.id === toGroup })) {
      groups.push({ id: toGroup, bots: [] })
    }
    var moving = null
    groups.forEach(function (g) {
      g.bots = g.bots.filter(function (b) {
        if (b.key === key) moving = b
        return b.key !== key
      })
    })
    if (!moving) return next
    groups.forEach(function (g) {
      if (g.id !== toGroup) return
      var at = beforeKey ? g.bots.map(function (b) { return b.key }).indexOf(beforeKey) : -1
      if (at === -1) g.bots.push(moving)
      else g.bots.splice(at, 0, moving)
    })
    if (toGroup === UNGROUPED) delete next.assign[key]
    else next.assign[key] = toGroup
    writeOrder(next, groups)
    return next
  }

  function newId() {
    return 'g-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  }

  function addGroup(cfg, name, id, color) {
    var next = clone(cfg)
    var clean = String(name || '').trim().slice(0, 40)
    if (!clean) return next
    next.groups.push({ id: id || newId(), name: clean, color: colorFor(color,next.groups.length) })
    return next
  }

  function renameGroup(cfg, id, name) {
    var next = clone(cfg)
    var clean = String(name || '').trim().slice(0, 40)
    if (!clean) return next
    next.groups.forEach(function (g) { if (g.id === id) g.name = clean })
    return next
  }

  // Deleting a group sends its bots to 未分组; the bots themselves are untouched.
  function deleteGroup(cfg, id) {
    var next = clone(cfg)
    next.groups = next.groups.filter(function (g) { return g.id !== id })
    Object.keys(next.assign).forEach(function (k) { if (next.assign[k] === id) delete next.assign[k] })
    var moved = next.order[id] || []
    delete next.order[id]
    delete next.collapsed[id]
    next.order[UNGROUPED] = (next.order[UNGROUPED] || []).concat(moved)
    return next
  }

  function moveGroup(cfg, id, delta) {
    var next = clone(cfg)
    var i = next.groups.map(function (g) { return g.id }).indexOf(id)
    var j = i + delta
    if (i === -1 || j < 0 || j >= next.groups.length) return next
    var g = next.groups.splice(i, 1)[0]
    next.groups.splice(j, 0, g)
    return next
  }

  function setColor(cfg, id, color) {
    var next = clone(cfg)
    var g = next.groups.find(group => group.id === id)
    if (g && typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)) g.color = color
    return next
  }

  function setHidden(cfg, key, hidden) {
    var next = clone(cfg)
    if (hidden) next.hidden[key] = true
    else delete next.hidden[key]
    return next
  }

  function setCollapsed(cfg, id, collapsed) {
    var next = clone(cfg)
    if (collapsed) next.collapsed[id] = true
    else delete next.collapsed[id]
    return next
  }

  return {
    UNGROUPED: UNGROUPED,
    PINNED: PINNED,
    sidebarLayout: sidebarLayout,
    setPinned: setPinned,
    emptyConfig: emptyConfig,
    normalizeConfig: normalizeConfig,
    PALETTE: PALETTE,
    setColor: setColor,
    includeOffline: includeOffline,
    groupOf: groupOf,
    layout: layout,
    deviceLayout: deviceLayout,
    managerOrder: managerOrder,
    displayOrder: displayOrder,
    neighbour: neighbour,
    moveBot: moveBot,
    addGroup: addGroup,
    renameGroup: renameGroup,
    deleteGroup: deleteGroup,
    moveGroup: moveGroup,
    setCollapsed: setCollapsed,
    setHidden: setHidden
  }
})()

if (typeof module !== 'undefined' && module.exports) module.exports = OBG_MODEL
