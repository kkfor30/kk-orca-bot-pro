// This function also runs by itself in the workbench before the UI bundle.
// Only the state string crosses the pipe. No names, keys or layout are sent.
function inspectSidebar(doc, owned) {
  if (!doc.body || !doc.head || !doc.documentElement) return {state:'waiting'}
  if (!doc.documentElement.classList.contains('native-shell')) return {state:'missing'}
  if (!owned && doc.querySelector('style[data-obg-style]')) return {state:'occupied'}
  if (doc.querySelector('[data-bot-sidebar-search] input[type="search"]')?.value.trim()) return {state:'searching'}
  const lists = Array.from(doc.querySelectorAll('[data-bot-sidebar-list]')).filter(list =>
    !list.hasAttribute('data-bot-window-chat-list') || list.getAttribute('data-bot-window-chat-list') === 'false')
  // The section can be folded, have no bots yet, or be between two React mounts.
  if (!lists.length) return {state:'waiting'}
  if (lists.length !== 1 || !lists[0].parentElement?.hasAttribute('data-bot-sidebar-list-slot')) return {state:'incompatible'}
  if (!lists[0].querySelector('[data-index] [data-bot-sidebar-entry],[data-index] [data-bot-folder]')) return {state:'waiting'}
  return {state:'ready', list:lists[0]}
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
if (typeof module !== 'undefined' && module.exports) module.exports = {inspectSidebar, readStoredLayout}
