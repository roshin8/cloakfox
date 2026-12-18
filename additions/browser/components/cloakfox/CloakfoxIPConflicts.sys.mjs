/* MPL-2.0. Route-scoped, opt-in public-IP comparison. Local, bounded IP history; private windows excluded. */
const records = new Map(), pending = new Map();
const TTL = 5 * 60 * 1000;
const CHECK_ROUTE_PREF = 'cloakfox.ip_conflicts.check_route';
let routeGeneration = 0;
const activeProbes = new Set();
export function getIPCheckRoute() {
  return Services.prefs.getStringPref(CHECK_ROUTE_PREF, 'background') === 'tab' ? 'tab' : 'background';
}
export function setIPCheckRoute(mode) {
  if (!['tab', 'background'].includes(mode)) throw new Error('Invalid IP check route');
  if (mode === getIPCheckRoute()) return;
  Services.prefs.setStringPref(CHECK_ROUTE_PREF, mode);
  Services.prefs.savePrefFile(null);
  clearIPCheckCache();
}

export function clearIPCheckCache() {
  ++routeGeneration;
  records.clear();
  pending.clear();
  for (const context of warningContexts.values()) {
    context.needsRecheck = true;
    context.result = uncheckedWarningResult('Route changed. Recheck your public IP before continuing.');
  }
  for (const cancel of [...activeProbes]) cancel();
  Services.obs.notifyObservers(null, 'cloakfox-ip-conflicts-updated');
}
export function normalizeObservedIP(value) {
  if (typeof value !== 'string' || value.length > 64) throw new Error('Invalid IP response');
  const ip = value.trim();
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    if (ip.split('.').some(part => Number(part) > 255)) throw new Error('Invalid IPv4');
    return ip.split('.').map(Number).join('.');
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(':')) throw new Error('Invalid IP response');
  return new URL(`http://[${ip}]/`).hostname.slice(1,-1);
}
function observedAddresses(record) {
  const addresses = {ipv4:record?.ipv4 || null,ipv6:record?.ipv6 || null};
  // Old callers and cached records expose only the single-address alias.
  if (record?.ip && !('ipv4' in record) && !('ipv6' in record)) {
    addresses[record.ip.includes(':') ? 'ipv6' : 'ipv4'] = record.ip;
  }
  return addresses;
}
export function matchingIPRecords(current, others, now = Date.now()) {
  if (!current || current.expires <= now) return [];
  const addresses = Object.values(observedAddresses(current)).filter(Boolean);
  return others.filter(other => other.ucid !== current.ucid && other.expires > now &&
    Object.values(observedAddresses(other)).some(ip => ip && addresses.includes(ip)));
}
function validateId(id) {
  if (!Number.isInteger(id) || id < 0 || id > 0x7fffffff) throw new Error('Invalid container');
}
function routeKey(id) {
  const prefixes = [`cloakfox.container.${id}.`, 'network.proxy.'];
  const keys = prefixes.flatMap(prefix => Services.prefs.getChildList(prefix)).filter(key =>
    key.startsWith('network.proxy.') || /\.(network_mode|proxy_url|proxy_ref|proxy_revision|network_epoch)$/.test(key)).sort();
  return getIPCheckRoute() + JSON.stringify(keys.map(key => {
    const type = Services.prefs.getPrefType(key);
    return [key,type === 128 ? Services.prefs.getBoolPref(key) : type === 64 ? Services.prefs.getIntPref(key) : Services.prefs.getStringPref(key)];
  }));
}
export function ipConflictResults() {
  const now = Date.now();
  for (const [id,record] of records) if (record.expires <= now || record.route !== routeKey(id)) records.delete(id);
  const fresh = [...records.values()];
  return fresh.map(record => {
    const matches = Object.entries(observedAddresses(record)).flatMap(([family,ip]) => {
      const conflicts = ip ? fresh.filter(other => other.ucid !== record.ucid &&
        observedAddresses(other)[family] === ip).map(other=>other.ucid) : [];
      return conflicts.length ? [{ip,family,conflicts}] : [];
    });
    return {ucid:record.ucid,ip:record.ip,ipv4:record.ipv4,ipv6:record.ipv6,errors:record.errors,checkedAt:record.checkedAt,error:record.error,
      matches,conflicts:[...new Set(matches.flatMap(match=>match.conflicts))]};
  });
}
export function allowSharedIP(id, allowed) {
  validateId(id);
  if (typeof allowed !== 'boolean') throw new Error('Invalid exception');
  Services.prefs.setBoolPref(`cloakfox.container.${id}.allow_shared_ip`,allowed);
  Services.prefs.savePrefFile(null);
}
export async function checkContainerIP(id, {force=false,onUpdate} = {}) {
  validateId(id); ipConflictResults();
  if (pending.has(id)) {
    if (onUpdate) {
      pending.get(id).listeners.add(onUpdate);
      const current = records.get(id);
      if (current?.ip) {
        try {Promise.resolve(onUpdate(current)).catch(Cu.reportError);} catch(error) {Cu.reportError(error);}
      }
    }
    return pending.get(id).promise;
  }
  if (!force && records.has(id)) return records.get(id);
  const route = routeKey(id);
  const generation = routeGeneration;
  const mode = getIPCheckRoute();
  const listeners = new Set(onUpdate ? [onUpdate] : []);
  const record = {ucid:id,ip:null,ipv4:null,ipv6:null,errors:{ipv4:null,ipv6:null},
    pendingFamilies:['ipv4','ipv6'],lookupRoute:mode,route,generation,checkedAt:Date.now(),expires:Date.now()+TTL};
  const task = measure(id, mode, generation, (family,value) => {
    if (generation !== routeGeneration || route !== routeKey(id)) return;
    record[family] = value.ip;
    record.errors[family] = value.error;
    record.ip = record.ipv4 || record.ipv6;
    record.pendingFamilies = record.pendingFamilies.filter(item=>item!==family);
    records.set(id,record);
    // Notify navigation as soon as one family proves a collision. The other
    // family can still be waiting for its timeout or fallback endpoint.
    if (record.pendingFamilies.length) for (const listener of listeners) {
      try { Promise.resolve(listener(record)).catch(Cu.reportError); } catch(error) { Cu.reportError(error); }
    }
    Services.obs.notifyObservers(null,'cloakfox-ip-conflicts-updated');
  }).then(result => {
    Object.assign(record,result,{pendingFamilies:[],expires:Date.now()+(result.ip?TTL:30000)});
    if (generation !== routeGeneration || route !== routeKey(id)) {
      record.ip=record.ipv4=record.ipv6=null;
      record.error='Route changed during check. Check again.';
      record.errors={ipv4:record.error,ipv6:record.error};
      record.expires=Date.now()+30000;
    }
    if (generation !== routeGeneration) return record;
    records.set(id,record);
    Services.obs.notifyObservers(null,'cloakfox-ip-conflicts-updated');
    return record;
  }).finally(()=>{ if (pending.get(id)?.promise === task) pending.delete(id); });
  pending.set(id,{promise:task,listeners});return task;
}
async function measure(id, mode, generation, onFamily) {
  const family = async (name,endpoints) => {
    const value = await measureFamily(id,name,endpoints,mode,generation);
    onFamily(name,value);
    return value;
  };
  const families = await Promise.all([
    family('ipv4',['https://api.ipify.org?format=json','https://httpbin.org/ip']),
    family('ipv6',['https://api6.ipify.org?format=json','https://api64.ipify.org?format=json']),
  ]);
  const [v4,v6]=families;
  return {ip:v4.ip || v6.ip,ipv4:v4.ip,ipv6:v6.ip,errors:{ipv4:v4.error,ipv6:v6.error},
    ...(!v4.ip && !v6.ip ? {error:'IP check failed or route unavailable. Result unknown.'} : {})};
}
async function measureFamily(id,family,endpoints,mode,generation) {
  let detail = '';
  for (const endpoint of endpoints) {
    try {
      const ip = await measureEndpoint(id,endpoint,mode,generation);
      if ((ip.includes(':') ? 'ipv6' : 'ipv4') === family) return {ip,error:null};
    } catch(error) { detail = error.message; }
  }
  return {ip:null,error:`${family === 'ipv4' ? 'IPv4' : 'IPv6'} check failed or route unavailable. Result unknown.${detail ? ' ' + detail : ''}`};
}
async function measureEndpoint(id, endpoint, mode, generation) {
  if (generation !== routeGeneration) throw new Error('Route changed during check');
  const {getContainerNetwork} = ChromeUtils.importESModule('resource:///modules/CloakfoxNetworkPolicy.sys.mjs');
  if (getContainerNetwork(id).mode === 2) throw new Error('Blocked route');
  if (mode === 'tab') return measureTabEndpoint(id, endpoint);
  const {NetUtil} = ChromeUtils.importESModule('resource://gre/modules/NetUtil.sys.mjs');
  const {setTimeout,clearTimeout} = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
  const uri = Services.io.newURI(endpoint);
  // A content principal with origin attributes is essential: a system principal
  // bypasses container routing. Never replace this with background fetch.
  const principal = Services.scriptSecurityManager.createContentPrincipal(uri,{userContextId:id});
  const channel = NetUtil.newChannel({uri,loadingPrincipal:principal,
    securityFlags:Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,contentPolicyType:Ci.nsIContentPolicy.TYPE_OTHER});
  channel.loadFlags |= Ci.nsIRequest.LOAD_ANONYMOUS | Ci.nsIRequest.LOAD_BYPASS_CACHE | Ci.nsIRequest.INHIBIT_CACHING;
  channel.QueryInterface(Ci.nsIHttpChannel).redirectionLimit = 0;
  return new Promise((resolve,reject) => {
    let body='';
    const cancel=()=>channel.cancel(Cr.NS_ERROR_NET_TIMEOUT);
    activeProbes.add(cancel);
    const timer=setTimeout(cancel,10000);
    try { channel.asyncOpen({onStartRequest(){},onDataAvailable(_request,stream,_offset,count){
      if (body.length+count>4096) {channel.cancel(Cr.NS_ERROR_FILE_TOO_BIG);return;}
      body+=NetUtil.readInputStreamToString(stream,count);
    },onStopRequest(_request,status){
      clearTimeout(timer);
      activeProbes.delete(cancel);
      try {
        if (!Components.isSuccessCode(status) || channel.QueryInterface(Ci.nsIHttpChannel).responseStatus!==200) throw new Error('Lookup failed');
        resolve(normalizeObservedIP((JSON.parse(body).ip || JSON.parse(body).origin?.split(',')[0]?.trim())));
      } catch(error) {reject(error);}
    }}); } catch(error) {clearTimeout(timer);activeProbes.delete(cancel);reject(error);}
  });
}
let started=false;
export function initIPConflicts() {
  if (started) return;started=true;
  ipHistory();
  const attach = win => {
    if (!win.gBrowser || win.__cloakfoxIPMonitor) return;
    const navigations = new WeakMap();
    const listener={onLocationChange(browser,progress,_request,uri){
      if (browser.__cloakfoxIPProbe || !progress.isTopLevel) return;
      const navigation = {warned:false};
      navigations.set(browser,navigation);
      if (!/^https?:$/.test(uri?.scheme+':') ||
          !Services.prefs.getBoolPref('cloakfox.ip_conflicts.enabled',false)) return;
      const attrs=browser.contentPrincipal?.originAttributes;
      if (!attrs || attrs.privateBrowsingId) return;
      const id=attrs.userContextId||0;
      const url = uri.spec;
      const approved=browser.__cloakfoxIPPreflightApproved;
      if (approved?.id===id && approved.url===url && approved.route===routeKey(id)) return;
      if (!shouldCheckWebsite(id,url) || hasTemporaryIPAllowance(id)) return;
      const recorded = new Set();
      const recordVisit = result => {
        for (const ip of Object.values(observedAddresses(result)).filter(Boolean)) {
          if (!recorded.has(ip)) {recorded.add(ip);recordIPAccess(ip,id,url);}
        }
      };
      const respond = async result => {
        if (navigation.warned || navigations.get(browser) !== navigation || !browser.isConnected || !Services.prefs.getBoolPref('cloakfox.ip_conflicts.enabled',false) ||
            browser.contentPrincipal?.originAttributes.userContextId!==id) return;
        if (browser.currentURI.spec !== url || !shouldCheckWebsite(id,url) || hasTemporaryIPAllowance(id)) return;
        if (!result?.ip) return;
        const matches=warningMatches(id,result,url);
        if (!matches.length ||
            Services.prefs.getBoolPref(`cloakfox.container.${id}.allow_shared_ip`,false)) { recordVisit(result); return; }
        if (Services.prefs.getStringPref('cloakfox.ip_conflicts.response','warning') === 'warning') {
          navigation.warned = true;
          showIPWarning(browser,id,url,result); return;
        }
        const box=win.gBrowser.getNotificationBox(browser);
        if (box.getNotificationWithValue('cloakfox-ip-conflict')) return;
        await box.appendNotification('cloakfox-ip-conflict',{
          label:'Your public IP lookup matches a result recorded for another container visiting this hostname. This does not confirm the IP seen by this website; proxy rules and IPv4/IPv6 routing can differ.',
          priority:box.PRIORITY_WARNING_MEDIUM,
        },[{label:'Review IP conflicts',callback(){win.openTrustedLinkIn(`about:cloakfox?ucid=${id}#cfx-ip-conflict-panel`,'tab');}},
          {label:'Allow sharing for this container',callback(){allowSharedIP(id,true);}}]);
        recordVisit(result);
      };
      checkContainerIP(id,{onUpdate:respond}).then(respond).catch(Cu.reportError);
    }};
    win.__cloakfoxIPMonitor=listener;win.gBrowser.addTabsProgressListener(listener);
    win.addEventListener('unload',()=>win.gBrowser?.removeTabsProgressListener(listener),{once:true});
  };
  for (const win of Services.wm.getEnumerator('navigator:browser')) attach(win);
  Services.obs.addObserver({observe(win){attach(win);}},'browser-delayed-startup-finished');
  ChromeUtils.importESModule('resource:///modules/CloakfoxIPPreflight.sys.mjs').initIPPreflight({
    enabled:()=>Services.prefs.getBoolPref('cloakfox.ip_conflicts.enabled',false) &&
      Services.prefs.getStringPref('cloakfox.ip_conflicts.response','warning') === 'warning',
    shouldCheck:shouldCheckWebsite,
    bypass:id=>Services.prefs.getBoolPref(`cloakfox.container.${id}.allow_shared_ip`,false),
    route:id=>`${routeGeneration}:${routeKey(id)}`,
    check(id,options = {}) {
      const scoped=result=>({...result,route:`${result.generation}:${result.route}`});
      return checkContainerIP(id,{...options,onUpdate:options.onUpdate ? result=>options.onUpdate(scoped(result)) : undefined}).then(scoped);
    },
    invalidate:clearIPCheckCache,
    decision(id,url,result) {
      if (warningMatches(id,result,url).length) return 'conflict';
      if (result.pendingFamilies?.length) return 'checking';
      return result.ipv4 && result.ipv6 && !Object.values(result.errors || {}).some(Boolean) ? 'clear' : 'error';
    },
    admit(browser,id,url,result) {
      browser.__cloakfoxIPPreflightApproved={id,url,route:routeKey(id)};
      if (result) recordAddresses(result,id,url);
    },
    warn:showPreflightWarning,
    close(hold) {
      const context=warningContexts.get(hold.warningToken);
      warningContexts.delete(hold.warningToken);
      if (context?.warningWindow && !context.warningWindow.closed) context.warningWindow.close();
    },
  });
}

const temporaryAllows = new Map();
const TEMPORARY_WEBSITES_PREF = 'cloakfox.ip_conflicts.temporary_websites';
const HISTORY_PREF = 'cloakfox.ip_conflicts.history';
function readJSON(key, fallback) {
  try { return JSON.parse(Services.prefs.getStringPref(key, JSON.stringify(fallback))); } catch { return fallback; }
}
function writeJSON(key, value) {
  Services.prefs.setStringPref(key, JSON.stringify(value));
  Services.prefs.savePrefFile(null);
  Services.obs.notifyObservers(null, 'cloakfox-ip-conflicts-updated');
}
export function normalizeDomain(value) {
  const text = String(value).trim().toLowerCase().replace(/\.$/, '');
  if (!text || /[\s/:?#@*]/.test(text)) throw new Error('Enter a hostname such as example.com, without a URL, path or wildcard.');
  const host = new URL('https://' + text).hostname;
  if (host.length > 253 || host.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part))) throw new Error('Invalid hostname');
  return host;
}
export function websiteMatches(url, domains) {
  try { const u = new URL(url), host=u.hostname.replace(/\.$/, ''); return /^https?:$/.test(u.protocol) && domains.some(d => host === d || host.endsWith('.' + d)); } catch { return false; }
}
export function getIPRules(id = null) {
  const fallback = {mode:'all',include:[],exclude:[]};
  const global = readJSON('cloakfox.ip_conflicts.rules', fallback);
  return id === null ? global : readJSON(`cloakfox.container.${id}.ip_rules`, global);
}
export function setIPRules(rules, id = null) {
  if (id !== null) validateId(id);
  if (!['all','selected'].includes(rules.mode)) throw new Error('Invalid website checking mode');
  const normalize = values => [...new Set(values.map(normalizeDomain))].slice(0,200);
  writeJSON(id === null ? 'cloakfox.ip_conflicts.rules' : `cloakfox.container.${id}.ip_rules`, {mode:rules.mode,include:normalize(rules.include),exclude:normalize(rules.exclude)});
}
export function resetIPRules(id) { validateId(id); Services.prefs.clearUserPref(`cloakfox.container.${id}.ip_rules`); Services.prefs.savePrefFile(null); }
export function shouldCheckWebsite(id, url, now = Date.now()) {
  const rules = getIPRules(id);
  return /^https?:\/\//i.test(url) && !hasTemporaryIPWebsiteAllowance(id,url,now) &&
    !websiteMatches(url,rules.exclude) && (rules.mode === 'all' || websiteMatches(url,rules.include));
}
export function allowIPOnce(id, now = Date.now()) { validateId(id); temporaryAllows.set(id, now + 30000); }
export function hasTemporaryIPAllowance(id, now = Date.now()) { return (temporaryAllows.get(id) || 0) > now; }
function temporaryIPWebsites(now) {
  const stored = readJSON(TEMPORARY_WEBSITES_PREF, []);
  const rows = (Array.isArray(stored) ? stored : []).filter(row => {
    try {
      validateId(row.ucid);
      return typeof row.hostname === 'string' && normalizeDomain(row.hostname) === row.hostname &&
        Number.isSafeInteger(row.expires) && row.expires > now;
    } catch { return false; }
  }).slice(0,200).map(({ucid,hostname,expires})=>({ucid,hostname,expires}));
  if (JSON.stringify(rows) !== JSON.stringify(stored)) writeJSON(TEMPORARY_WEBSITES_PREF,rows);
  return rows;
}
export function hasTemporaryIPWebsiteAllowance(id, url, now = Date.now()) {
  return temporaryIPWebsites(now).some(row => row.ucid === id && websiteMatches(url,[row.hostname]));
}
export function allowIPWebsiteForHours(id, url, hours, now = Date.now()) {
  validateId(id);
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < .25 ||
      hours > 168 || !Number.isInteger(hours * 4)) {
    throw new Error('Choose 0.25–168 hours in 15-minute increments.');
  }
  const uri = new URL(url);
  if (!/^https?:$/.test(uri.protocol)) throw new Error('Choose an HTTP or HTTPS website.');
  const hostname = normalizeDomain(uri.hostname);
  const row = {ucid:id,hostname,expires:now + hours * 3600000};
  const rows = temporaryIPWebsites(now).filter(item=>item.ucid !== id || item.hostname !== hostname);
  if (rows.length >= 200) throw new Error('Temporary website allowance limit reached. Wait for an allowance to expire.');
  writeJSON(TEMPORARY_WEBSITES_PREF,[...rows,row]);
  return row;
}
export function ipExceptions() { return readJSON('cloakfox.ip_conflicts.exceptions', []); }
export function setIPException(ip, allowed) {
  ip = normalizeObservedIP(ip);
  writeJSON('cloakfox.ip_conflicts.exceptions', allowed ? [...new Set([...ipExceptions(),ip])] : ipExceptions().filter(value => value !== ip));
}
export function ipHistory() {
  const cutoff = Date.now() - 30 * 86400000;
  const stored = readJSON(HISTORY_PREF, []);
  const rows = stored.filter(row => row.lastAccessed > cutoff).slice(0,500);
  if (rows.length !== stored.length) { Services.prefs.setStringPref(HISTORY_PREF,JSON.stringify(rows)); Services.prefs.savePrefFile(null); }
  return rows;
}
function visitedHostname(url) {
  try {
    const uri = new URL(url);
    return /^https?:$/.test(uri.protocol) ? uri.hostname.toLowerCase().replace(/\.$/, '') : '';
  } catch { return ''; }
}
export function recordIPAccess(ip, id, url = '') {
  ip = normalizeObservedIP(ip); validateId(id);
  const hostname = visitedHostname(url);
  if (!hostname) return;
  const rows = ipHistory();
  const lookupRoute = getIPCheckRoute();
  const matches = row => row.ip === ip && row.ucid === id && row.hostname === hostname &&
    (row.lookupRoute || 'background') === lookupRoute;
  const old = rows.find(matches);
  let safeURL = '';
  try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) { u.username='';u.password='';u.search='';u.hash='';safeURL=u.href.slice(0,2048); } } catch {}
  const now = Date.now();
  const row = {ip,ucid:id,hostname,lookupRoute,firstAccessed:old?.firstAccessed || now,lastAccessed:now,accessCount:(old?.accessCount || 0)+1,
    urls:[...(safeURL ? [safeURL] : []),...(old?.urls || [])].slice(0,10)};
  writeJSON(HISTORY_PREF, [row,...rows.filter(value => !matches(value))].slice(0,500));
}
export function clearIPHistory(ip = null, id = null, hostname = null) {
  writeJSON(HISTORY_PREF, ip === null ? [] : ipHistory().filter(row => row.ip !== normalizeObservedIP(ip) ||
    (id !== null && row.ucid !== id) || (hostname !== null && (row.hostname ?? '') !== hostname)));
  for (const [id,row] of records) if (ip === null || Object.values(observedAddresses(row)).includes(normalizeObservedIP(ip))) records.delete(id);
  Services.obs.notifyObservers(null,'cloakfox-ip-conflicts-updated');
}
export function reassignIP(ip,id,fromId = null,hostname = null) {
  validateId(id);ip=normalizeObservedIP(ip);
  writeJSON(HISTORY_PREF,ipHistory().map(row => row.ip === ip &&
    (fromId === null || row.ucid === fromId) && (hostname === null || (row.hostname ?? '') === hostname) ? {...row,ucid:id} : row));
}
export function conflictForIP(id, ip, url = '') {
  const hostname = visitedHostname(url);
  if (!ip || !hostname) return [];
  return [...new Set(ipHistory().filter(row => row.ucid !== id && row.ip === ip &&
    row.hostname === hostname && (row.lookupRoute || 'background') === getIPCheckRoute()).map(row => row.ucid))];
}
function recordAddresses(result,id,url) {
  for (const ip of Object.values(observedAddresses(result)).filter(Boolean)) recordIPAccess(ip,id,url);
}
function warningMatches(id,result,url) {
  const exceptions = ipExceptions();
  return Object.entries(observedAddresses(result)).flatMap(([family,ip]) => {
    const conflicts = ip && !exceptions.includes(ip) ? conflictForIP(id,ip,url) : [];
    return conflicts.length ? [{ip,family,conflicts}] : [];
  });
}
const warningContexts = new Map();
const WARNING_URL = 'chrome://browser/content/cloakfox/ip-warning.html?token=';
const WARNING_TAB_KEY = 'cloakfox-ip-warning';
function uncheckedWarningResult(reason) {
  return {ip:null,ipv4:null,ipv6:null,errors:{ipv4:reason,ipv6:reason},pendingFamilies:[]};
}
function warningTab(browser) {
  const win = browser?.documentGlobal || browser?.ownerGlobal;
  return win?.gBrowser?.getTabForBrowser(browser);
}
function warningSessionStore() {
  return ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs').SessionStore;
}
function saveWarningDestination(token, context) {
  if (context.preflight) return;
  const tab = warningTab(context.browser);
  if (!tab) return;
  // Persist only the tab's navigation target and required address families,
  // never a public-IP result that could be stale after a browser restart.
  warningSessionStore().setCustomTabValue(tab,WARNING_TAB_KEY,JSON.stringify({
    token,id:context.id,url:context.url,requiredFamilies:[...context.requiredFamilies],
  }));
}
function recoverWarningDestination(token, browser) {
  if (!browser?.isConnected || browser.currentURI.spec !== WARNING_URL+token) return null;
  const tab = warningTab(browser);
  if (!tab) return null;
  const win = browser.documentGlobal || browser.ownerGlobal;
  const {PrivateBrowsingUtils} = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');
  if (PrivateBrowsingUtils.isWindowPrivate(win)) return null;
  const id = Number(browser.getAttribute('usercontextid') || 0);
  let saved;
  try { saved = JSON.parse(warningSessionStore().getCustomTabValue(tab,WARNING_TAB_KEY)); } catch {}
  if (saved?.token !== token || saved.id !== id || !visitedHostname(saved.url)) {
    // Older warnings predate the tab value. Recover only an immediately
    // preceding HTTP(S) entry in this same tab's native session history.
    let state;
    try {state=JSON.parse(warningSessionStore().getTabState(tab));} catch {return null;}
    const index = state.index-1;
    if (state.entries?.[index]?.url !== WARNING_URL+token || !visitedHostname(state.entries[index-1]?.url)) return null;
    saved = {id,url:state.entries[index-1].url,requiredFamilies:['ipv4','ipv6']};
  }
  const requiredFamilies = new Set((saved.requiredFamilies || ['ipv4','ipv6']).filter(family=>['ipv4','ipv6'].includes(family)));
  const context = {browser,id,url:saved.url,requiredFamilies,created:Date.now(),needsRecheck:true,
    result:uncheckedWarningResult('A fresh IP check is required after restoring this warning.')};
  warningContexts.set(token,context);
  saveWarningDestination(token,context);
  return context;
}
export function getIPWarning(token, browser = null) {
  let context = warningContexts.get(token);
  if (context?.preflight) {
    if (!context.preflight.isCurrent()) return null;
    browser=null;
  }
  if (context?.browser.isConnected && browser && context.browser !== browser) return null;
  if (!context || !context.browser.isConnected || (!context.preflight && Date.now() - context.created > 3600000)) {
    context = recoverWarningDestination(token,browser || context?.browser);
  }
  if (!context) return null;
  const matches = warningMatches(context.id,context.result,context.url);
  for (const match of matches) if (!context.requiredFamilies.has(match.family)) {
    context.requiredFamilies.add(match.family);saveWarningDestination(token,context);
  }
  return {id:context.id,url:context.url,ip:context.result.ip,...observedAddresses(context.result),
    errors:context.result.errors,pendingFamilies:context.result.pendingFamilies || [],needsRecheck:!!context.needsRecheck,preflight:!!context.preflight,
    matches,conflicts:[...new Set(matches.flatMap(match=>match.conflicts))]};
}
export async function resolveIPWarning(token, action, options = {}) {
  if (!getIPWarning(token)) throw new Error('This warning has expired. Return to the website to check again.');
  const context = warningContexts.get(token);
  if (context.preflight) {
    const hold=context.preflight;
    if (action === 'stop') {
      hold.cancel();
      return {cancelled:true};
    }
    if (action === 'recheck') return hold.recheck();
    if (action === 'temporary') allowIPWebsiteForHours(context.id,context.url,options.hours);
    else if (action === 'container') allowSharedIP(context.id,true);
    else if (action === 'website') {
      const rules=getIPRules(context.id), hostname=normalizeDomain(new URL(context.url).hostname);
      if (!websiteMatches(context.url,rules.exclude)) {
        if (rules.exclude.length >= 200) throw new Error('Website exclusion limit reached. Remove an exclusion first.');
        setIPRules({...rules,exclude:[...rules.exclude,hostname]},context.id);
      }
    } else if (action === 'ip') {
      const matches=warningMatches(context.id,context.result,context.url);
      if (!matches.length) throw new Error('No matching IP addresses are known. Recheck or choose Continue once.');
      for (const match of matches) setIPException(match.ip,true);
    } else if (action !== 'once') throw new Error('Unknown warning action');
    hold.resume(context.result);
    return {continued:true};
  }
  if (context.browser.currentURI.spec !== WARNING_URL+token) throw new Error('This warning has expired. Return to the website to check again.');
  if (action === 'stop') {
    // In-tab warnings replaced a site that may have already connected.
    // Leave locally, without going back to the site or granting an exception.
    warningContexts.delete(token);
    const tab = warningTab(context.browser);
    if (tab) warningSessionStore().deleteCustomTabValue(tab,WARNING_TAB_KEY);
    context.browser.loadURI(Services.io.newURI('about:blank'), {
      triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
      loadFlags:Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY,
    });
    return {cancelled:true};
  }
  if (action === 'recheck') {
    const result = await checkContainerIP(context.id,{force:true});
    // Stop may have invalidated this warning before the local navigation commits.
    if (warningContexts.get(token) !== context) return {cancelled:true};
    if (context.browser.currentURI.spec !== 'chrome://browser/content/cloakfox/ip-warning.html?token='+token) throw new Error('The tab has navigated away.');
    context.result = result;
    context.needsRecheck = false;
    context.created = Date.now();
    const warning = getIPWarning(token);
    for (const match of warning.matches) context.requiredFamilies.add(match.family);
    // A successful other-family lookup cannot establish that the original conflict disappeared.
    if (!result.ip || [...context.requiredFamilies].some(family=>!result[family])) {
      return {...warning,error:result.error || 'A previously conflicting IP family could not be checked. Result unknown.'};
    }
    if (warning.matches.length) return {...warning,conflict:true};
  } else if (action === 'temporary') allowIPWebsiteForHours(context.id,context.url,options.hours);
  else if (action === 'once') allowIPOnce(context.id);
  else if (action === 'container') allowSharedIP(context.id,true);
  else if (action === 'website') {
    const rules = getIPRules(context.id);
    if (!websiteMatches(context.url,rules.exclude)) {
      if (rules.exclude.length >= 200) throw new Error('Website exclusion limit reached. Manage IP rules to remove an exclusion first.');
      const hostname = normalizeDomain(new URL(context.url).hostname);
      setIPRules({...rules,exclude:[...rules.exclude,hostname]},context.id);
    }
  }
  else if (action === 'ip') {
    const matches = getIPWarning(token).matches;
    if (!matches.length) throw new Error('No currently matching IP addresses are known. Recheck or choose Continue once.');
    for (const match of matches) setIPException(match.ip,true);
  } else throw new Error('Unknown warning action');
  recordAddresses(context.result,context.id,context.url);
  const uri = Services.io.newURI(context.url);
  warningContexts.delete(token);
  const tab = warningTab(context.browser);
  if (tab) warningSessionStore().deleteCustomTabValue(tab,WARNING_TAB_KEY);
  context.browser.loadURI(uri,{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
  return {continued:true};
}
function showIPWarning(browser,id,url,result) {
  for (const [token,c] of warningContexts) if (!c.browser.isConnected || c.browser === browser || Date.now()-c.created>3600000) warningContexts.delete(token);
  const token=Services.uuid.generateUUID().toString().replace(/[{}]/g,'');
  warningContexts.set(token,{browser,id,url,result,requiredFamilies:new Set(warningMatches(id,result,url).map(match=>match.family)),created:Date.now()});
  saveWarningDestination(token,warningContexts.get(token));
  browser.loadURI(Services.io.newURI('chrome://browser/content/cloakfox/ip-warning.html?token='+token),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
}

function showPreflightWarning(hold,result,state) {
  let context=warningContexts.get(hold.warningToken);
  if (context) {
    context.result=result;context.needsRecheck=false;
    Services.obs.notifyObservers(null,'cloakfox-ip-conflicts-updated');
    return;
  }
  const token=Services.uuid.generateUUID().toString().replace(/[{}]/g,'');
  hold.warningToken=token;
  context={browser:hold.browser,id:hold.id,url:hold.url,result,preflight:hold,
    requiredFamilies:new Set(warningMatches(hold.id,result,hold.url).map(match=>match.family)),created:Date.now()};
  warningContexts.set(token,context);
  try {
    context.warningWindow=hold.browser.documentGlobal.openDialog(WARNING_URL+token,'',
      'chrome,dialog=no,resizable,centerscreen,width=820,height=850');
    const dialog=context.warningWindow;
    const closed=subject=>{
      if (subject !== dialog) return;
      Services.obs.removeObserver(closed,'domwindowclosed');
      if (!hold.settled) hold.cancel();
    };
    Services.obs.addObserver(closed,'domwindowclosed');
  } catch(error) {Cu.reportError(error);hold.cancel();throw error;}
}

let ipProbeActorRegistered = false;
function measureTabEndpoint(id, endpoint) {
  endpoint = new URL(endpoint).href;
  const {PrivateBrowsingUtils} = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');
  const win = [...Services.wm.getEnumerator('navigator:browser')].find(w =>
    w.gBrowser && !w.closed && !PrivateBrowsingUtils.isWindowPrivate(w));
  if (!win) throw new Error('No regular browser window available for a tab-route check');
  if (!ipProbeActorRegistered) {
    ChromeUtils.registerWindowActor('CloakfoxIPProbe', {
      safeForUntrustedWebProcess:true,
      child: {esModuleURI:'resource:///actors/CloakfoxIPProbeChild.sys.mjs'},
      matches:['https://api.ipify.org/*','https://api6.ipify.org/*',
        'https://api64.ipify.org/*','https://httpbin.org/ip'],
      allFrames:false,
    });
    ipProbeActorRegistered = true;
  }
  const {setTimeout,clearTimeout} = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
  const tab = win.gBrowser.addTab('about:blank', {
    userContextId:id, triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
    skipAnimation:true, skipBackgroundNotify:true,
  });
  const browser = tab.linkedBrowser;
  // Prevent recursive checks, visit history and warnings on diagnostic tabs.
  browser.__cloakfoxIPProbe = true;
  return new Promise((resolve,reject) => {
    let settled = false, reading = false, timer;
    const finish = (error, ip) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeProbes.delete(cancel);
      try { browser.removeProgressListener(listener); } catch {}
      win.removeEventListener?.('TabClose', onClose, true);
      if (!tab.closing) win.gBrowser.removeTab(tab, {animate:false,skipPermitUnload:true});
      error ? reject(error) : resolve(ip);
    };
    const cancel = () => finish(new Error('Route changed during check'));
    const onClose = event => { if (event.target === tab) finish(new Error('IP check tab closed')); };
    const listener = {
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
      onStateChange(progress, _request, flags, status) {
      if (!progress.isTopLevel || !(flags & Ci.nsIWebProgressListener.STATE_STOP) ||
          !(flags & Ci.nsIWebProgressListener.STATE_IS_WINDOW) || reading || settled ||
          browser.currentURI.spec === 'about:blank') return;
      let requestURL;
      try { requestURL = _request?.QueryInterface(Ci.nsIChannel).URI.spec; } catch {}
      if (requestURL && requestURL !== endpoint) return;
      reading = true;
      if (!Components.isSuccessCode(status) || browser.currentURI.spec !== endpoint) {
        finish(new Error(`Tab lookup failed or redirected (${status}; ${browser.currentURI.spec}). Result unknown.`));
        return;
      }
      try {
        browser.browsingContext.currentWindowGlobal.getActor('CloakfoxIPProbe')
          .sendQuery('ReadIPResponse').then(response => {
            if (response.url !== endpoint) throw new Error('IP check navigated away');
            const parsed = JSON.parse(response.body);
            finish(null, normalizeObservedIP(parsed.ip || parsed.origin?.split(',')[0]?.trim()));
          }).catch(error => finish(error));
      } catch(error) { finish(error); }
    }};
    activeProbes.add(cancel);
    win.addEventListener('TabClose', onClose, true);
    timer = setTimeout(() => finish(new Error('Tab IP lookup timed out')), 10000);
    try {
      win.gBrowser.hideTab(tab);
      if (!tab.hidden) throw new Error('Could not hide IP check tab');
      browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
      browser.loadURI(Services.io.newURI(endpoint), {
      triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
      loadFlags:Ci.nsIWebNavigation.LOAD_FLAGS_BYPASS_CACHE,
    }); } catch(error) { finish(error); }
  });
}
