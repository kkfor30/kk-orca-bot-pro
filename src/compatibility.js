// This function also runs by itself in the workbench before the UI bundle.
// Only the state string crosses the pipe. No names, keys or layout are sent.
function inspectSidebar(doc, owned) {
  if (!doc.body || !doc.head || !doc.documentElement) return {state:'waiting'}
  if (!doc.documentElement.classList.contains('native-shell')) return {state:'missing'}
  if (doc.querySelector('[data-bot-sidebar-folder]')) return {state:'native'}
  if (owned === undefined && doc.querySelector('[data-obg-c],style[data-obg-style],[data-obg-header]')) return {state:'occupied'}
  const search = doc.querySelector('[data-bot-sidebar-search] input[type="search"]')
  if (search?.value.trim()) return {state:'searching'}
  const lists = Array.from(doc.querySelectorAll('[data-bot-sidebar-list]')).filter(list =>
    !list.hasAttribute('data-bot-window-chat-list') || list.getAttribute('data-bot-window-chat-list') === 'false')
  // The pane can be folded, have no bots yet, or be between two React mounts.
  if (!lists.length) return {state:'waiting'}
  if (lists.length !== 1 || !lists[0].closest('[data-bot-sidebar-list-slot]')) return {state:'incompatible'}
  // Bot share requests can sit above the rows. With no bots yet, a "new bot" button or a
  // welcome card takes their place.
  const list = lists[0], body = Array.from(list.children).find(node => node === owned ||
    Array.from(node.children).some(row => row.hasAttribute('data-index')))
  if (!body) return {state:list.querySelectorAll('[data-bot-sidebar-entry]').length ? 'incompatible' : 'waiting'}
  if (body !== owned && body.hasAttribute('data-obg-c')) return {state:'occupied'}
  if (doc.defaultView?.CSS && !doc.defaultView.CSS.supports('selector(:has(> div))')) return {state:'incompatible'}
  const keys = new Set(), indices = new Set()
  for (const row of body.children) {
    if (!row.hasAttribute('data-index')) {
      if (body === owned && (row.hasAttribute('data-obg-header') || row.classList.contains('obg-tools'))) continue
      if (row.getAttribute('aria-hidden') === 'true' && !row.querySelector('[data-bot-sidebar-entry]')) continue
      return {state:'incompatible'}
    }
    const index = row.getAttribute('data-index')
    const entries = row.querySelectorAll(':scope > [data-bot-sidebar-entry]')
    const key = entries[0]?.getAttribute('data-bot-sidebar-entry')
    if (!/^(0|[1-9]\d*)$/.test(index) || indices.has(index) || entries.length !== 1 ||
        !key?.trim() || /[\u0000-\u001f]/.test(key) || Object.hasOwn(Object.prototype,key) ||
        keys.has(key) || !entries[0].querySelector('[data-worktree-card-surface]')) return {state:'incompatible'}
    indices.add(index)
    keys.add(key)
  }
  if (!keys.size) return {state:'waiting'}
  // Refuse a partially understood tree, including a second list of native rows.
  if (list.querySelectorAll('[data-bot-sidebar-entry]').length !== keys.size) return {state:'incompatible'}
  return {state:'ready',body}
}

// A successful DOM match alone does not prove that the host applied the CSS.
// Check the visible toolbar, category count and a native row's actual CSS order.
function checkSidebarLayout(body, groups, style) {
  const bars = body.querySelectorAll(':scope > .obg-tools')
  const headings = body.querySelectorAll(':scope > [data-obg-header]')
  if (bars.length !== 1 || headings.length !== groups.length ||
      style(bars[0]).display !== 'flex' || style(body).display !== 'flex' || style(body).flexDirection !== 'column') return false
  for (let i=0; i<groups.length; i++) {
    const bots = groups[i].bots
    const j = bots.findIndex(b=>b.wrapper && b.wrapper.isConnected!==false)
    if (j !== -1) return style(bots[j].wrapper).order === String((i+1)*1000 + j+1)
  }
  return true // A user may have hidden every entry.
}
function readStoredLayout(value, model) {
  const raw=JSON.parse(value)
  if (!Array.isArray(raw?.groups) || (raw.version != null && raw.version !== 1)) throw Error('未知的分类数据')
  // Older layouts may omit optional maps. Reject lossy normalization instead
  // of silently dropping user categories or offline entries after an update.
  const cfg=model.normalizeConfig(raw)
  if (raw.groups.length!==cfg.groups.length) throw Error('分类标识无法识别')
    if ('pinned' in raw && JSON.stringify(raw.pinned)!==JSON.stringify(cfg.pinned)) throw Error('置顶顺序无法完整还原')
  for(const field of ['assign','order','collapsed','hidden']){
    if(!(field in raw))continue
    const table=raw[field]
    if(!table || typeof table!=='object' || Array.isArray(table))throw Error('分类字段不可读')
    for (const [key,item] of Object.entries(table)) {
      if((field==='collapsed' || field==='hidden') && item===false)continue
      if(!Object.hasOwn(cfg[field],key) || JSON.stringify(item)!==JSON.stringify(cfg[field][key]))throw Error('分类数据无法完整还原')
    }
  }
  return cfg
}
if (typeof module !== 'undefined' && module.exports) module.exports = {inspectSidebar, checkSidebarLayout, readStoredLayout}
