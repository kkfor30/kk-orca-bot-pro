// Pure grouping logic shared by the injected renderer runtime and the Node tests.
// No DOM, no Orca APIs: everything here takes plain data and returns plain data.
/* eslint-disable no-var */
var OBG_MODEL = (function () {
  'use strict'

  var UNGROUPED = '__ungrouped'
  var PINNED = '__pinned'
  var LOOSE = '不在文件夹'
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
        var name = typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 40) : '未命名文件夹'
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
    var groups = cfg.groups.concat([{ id: UNGROUPED, name: LOOSE }])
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
          bots: bots
        }
      })
      .filter(function (g) {
        // 「不在文件夹」只在有 Bot 时出现；自建文件夹即使为空也显示，方便移入。
        return !g.builtin || g.bots.length > 0 || !cfg.groups.length
      })
  }

  function setPinned(cfg, key, enabled) {
    const next = clone(cfg)
    next.pinned = next.pinned.filter(k => k !== key)
    if (enabled) next.pinned.unshift(key)
    if (enabled || !next.pinned.length) delete next.collapsed[PINNED]
    return next
  }

  // Only rearrange the manager's view. Stable ties keep the user's layout order.
  function managerOrder(members, mode) {
    const { compare } = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'accent' })
    if (mode === 'name') return members.slice().sort((a, b) => compare(a.displayName, b.displayName))
    if (mode === 'device') return members.slice().sort((a, b) => Number(!a.host) - Number(!b.host) || compare(a.host || '', b.host || ''))
    return members.slice()
  }

  function writeOrder(next, groups) {
    next.order = {}
    groups.forEach(function (g) {
      next.order[g.id] = g.bots.map(function (b) { return b.key })
    })
  }

  // Moves a bot to the end of group `toGroup`.
  function moveBot(cfg, entries, key, toGroup) {
    var next = clone(cfg)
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
      if (g.id === toGroup) g.bots.push(moving)
    })
    if (toGroup === UNGROUPED) delete next.assign[key]
    else next.assign[key] = toGroup
    writeOrder(next, groups)
    return next
  }

  function newId() {
    return 'g-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  }

  function addGroup(cfg, name, id) {
    var next = clone(cfg)
    var clean = String(name || '').trim().slice(0, 40)
    if (!clean) return next
    next.groups.push({ id: id || newId(), name: clean, color: colorFor(null,next.groups.length) })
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
    LOOSE: LOOSE,
    setPinned: setPinned,
    emptyConfig: emptyConfig,
    normalizeConfig: normalizeConfig,
    includeOffline: includeOffline,
    groupOf: groupOf,
    layout: layout,
    managerOrder: managerOrder,
    moveBot: moveBot,
    addGroup: addGroup,
    setCollapsed: setCollapsed,
    setHidden: setHidden
  }
})()

if (typeof module !== 'undefined' && module.exports) module.exports = OBG_MODEL
