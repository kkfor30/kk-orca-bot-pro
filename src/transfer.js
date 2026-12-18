// Local layout backups. No Bot labels, avatars, messages, CLI output or host names.
var OBG_TRANSFER = (function(){
  const record=x=>x!==null && typeof x==='object' && !Array.isArray(x)
  function pack(config){
    return JSON.stringify({format:'sidebar-groups',schema:1,config},null,2)
  }
  function unpack(text,model,entries){
    const fail=()=>{throw new Error('文件格式不正确或版本不受支持。当前分类未改动。')}
    const data=JSON.parse(text.replace(/^\uFEFF/,''))
    if(data?.format!=='sidebar-groups'||data.schema!==1)fail()
    const c=data.config
    if(!record(c)||c.version!==1||!Array.isArray(c.groups)||!['assign','order','hidden','collapsed'].every(k=>record(c[k])))fail()
    const validId=k=>typeof k==='string' && k.length>0 && k.length<=512 && !Object.hasOwn(Object.prototype,k) && !/[\x00-\x1f]/.test(k)
    const gids=new Set([model.UNGROUPED])
    for(const g of c.groups){
      if(!record(g)||!validId(g.id)||!/^[a-zA-Z0-9_-]+$/.test(g.id)||gids.has(g.id)||typeof g.name!=='string'||!g.name.trim()||g.name.length>40||
         (g.color!=null&&!/^#[a-f0-9]{6}$/i.test(g.color)))fail()
      if(g.id===model.PINNED)fail()
      gids.add(g.id)
    }
    const keys=new Set()
    function note(key){ if(!validId(key))fail();keys.add(key) }
    for(const [key,gid] of Object.entries(c.assign)){
      if(!gids.has(gid)||gid===model.UNGROUPED)fail()
      note(key)
    }
    for(const [key,v] of Object.entries(c.hidden)){if(v!==true)fail();note(key)}
    if('pinned' in c){
      if(!Array.isArray(c.pinned)||new Set(c.pinned).size!==c.pinned.length)fail()
      c.pinned.forEach(note)
    }
    for(const [gid,v] of Object.entries(c.collapsed)){if(v!==true||(!gids.has(gid)&&gid!==model.PINNED))fail()}
    for(const [gid,ids] of Object.entries(c.order)){
      if(!gids.has(gid)||!Array.isArray(ids)||new Set(ids).size!==ids.length)fail()
      ids.forEach(note)
    }
    // A host can have a different pairing id on another computer. Match the full id first.
    // Only convert a remaining UUID when there is exactly one candidate on each side.
    function unique(items){
      const map=new Map()
      for(const k of items){
        const id=k.split('/').at(-1)
        if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))map.set(id,map.has(id)?null:k)
      }
      return map
    }
    const current=new Set(entries.map(e=>e.key))
    const here=unique(current), there=unique(keys)
    let matched=0
    const mapped=new Map()
    for(const key of keys){
      const id=key.split('/').at(-1)
      const target=current.has(key)?key:(there.get(id)===key && here.get(id))
      if(target)matched++
      mapped.set(key,target||key)
    }
    const rename=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[mapped.get(k),v]))
    c.assign=rename(c.assign)
    c.hidden=rename(c.hidden)
    if(c.pinned)c.pinned=c.pinned.map(k=>mapped.get(k))
    for(const ids of Object.values(c.order))for(let i=0;i<ids.length;i++)ids[i]=mapped.get(ids[i])
    // First-generation local presets predate the public g- identifier scheme.
    // Translate group ids and their references together, never by display name.
    if(c.seeded===true && !('seeded' in model.emptyConfig())){
      const remap=new Map()
      for(const [index,g] of c.groups.entries()){
        if(/^g-[A-Za-z0-9-]{1,80}$/.test(g.id))continue
        let next='g-preset-'+index
        while(gids.has(next))next+='x'
        remap.set(g.id,next)
        gids.add(next)
        g.id=next
      }
      const groupKey=k=>remap.get(k)||k
      for(const key of Object.keys(c.assign)) c.assign[key]=groupKey(c.assign[key])
      for(const prop of ['order','collapsed'])c[prop]=Object.fromEntries(Object.entries(c[prop]).map(([k,v])=>[groupKey(k),v]))
    }
    const normalized=model.normalizeConfig(c)
    if(normalized.groups.length!==c.groups.length)fail()
    if('seeded' in normalized) normalized.seeded=true
    return {config:normalized,matched,missing:keys.size-matched}
  }
  return {pack,unpack}
})()
if(typeof module!=='undefined' && module.exports)module.exports=OBG_TRANSFER
