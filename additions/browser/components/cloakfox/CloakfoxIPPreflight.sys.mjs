/* MPL-2.0. Hold top-level HTTP requests before OnBeforeConnect, preserving uploads. */
export function createIPPreflightGate(api) {
  const active = new Set(), byBrowser = new WeakMap(), approved = new WeakMap();
  function observe(subject) {
    if (!api.enabled()) return;
    const channel = subject.QueryInterface(Ci.nsIHttpChannel);
    const info = channel.loadInfo;
    if (info.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT ||
        info.originAttributes.privateBrowsingId || !/^https?$/.test(channel.URI.scheme)) return;
    const bc = info.browsingContext;
    if (bc?.parent) return;
    const browser = bc?.top?.embedderElement;
    const id = info.originAttributes.userContextId || 0, url = channel.URI.spec;
    if (browser?.__cloakfoxIPProbe || !api.shouldCheck(id,url) || api.bypass(id,url)) return;
    const route = api.route(id);
    if (approved.get(channel) === route) return;
    if (!browser?.isConnected || !browser.documentGlobal?.gBrowser) {
      channel.cancel(Cr.NS_BINDING_ABORTED);
      return;
    }
    const previous = byBrowser.get(browser);
    if (previous?.channel === channel) return;
    previous?.cancel();
    channel.suspend();
    const win = browser.documentGlobal;
    let settled = false, result = null;
    const cleanup = () => {
      active.delete(hold);
      if (byBrowser.get(browser) === hold) byBrowser.delete(browser);
      win.removeEventListener('TabClose',onClose,true);
      win.removeEventListener('unload',onUnload);
      api.close(hold);
    };
    const onClose = event => {if (event.target.linkedBrowser === browser) hold.cancel();};
    const onUnload = () => hold.cancel();
    const hold = {
      channel,browser,id,url,route,method:channel.requestMethod,
      get settled() {return settled;},
      isCurrent() {return !settled && browser.isConnected && Components.isSuccessCode(channel.status);},
      cancel() {
        if (settled) return;
        settled = true;
        try {channel.cancel(Cr.NS_BINDING_ABORTED);} finally {
          try {channel.resume();} finally {cleanup();}
        }
      },
      resume(value = result) {
        if (!hold.isCurrent()) {hold.cancel();throw new Error('The original navigation was cancelled. Reopen the website.');}
        const currentRoute = api.route(id);
        if (route !== currentRoute) {
          // Rebind the original native request, including its upload stream, to
          // the newly chosen route. Approve only this exact API replacement.
          const callbacks = channel.notificationCallbacks;
          const groupCallbacks = channel.loadGroup?.notificationCallbacks;
          const delegate = iid => {
            try {const value=callbacks?.getInterface(iid);if(value)return value;} catch {}
            if (groupCallbacks) return groupCallbacks.getInterface(iid);
            throw Components.Exception('No such interface',Cr.NS_NOINTERFACE);
          };
          channel.notificationCallbacks = {
            QueryInterface:ChromeUtils.generateQI(['nsIInterfaceRequestor','nsIChannelEventSink']),
            getInterface(iid) {return iid.equals(Ci.nsIChannelEventSink) ? this : delegate(iid);},
            asyncOnChannelRedirect(oldChannel,newChannel,flags,callback) {
              if (oldChannel === channel && newChannel.URI.spec === url &&
                  newChannel.QueryInterface(Ci.nsIHttpChannel).requestMethod === hold.method &&
                  (flags & Ci.nsIChannelEventSink.REDIRECT_PERMANENT) && api.route(id) === currentRoute) {
                approved.set(newChannel,currentRoute);
              }
              let sink;
              try {sink=delegate(Ci.nsIChannelEventSink);} catch {}
              if (sink) sink.asyncOnChannelRedirect(oldChannel,newChannel,flags,callback);
              else callback.onRedirectVerifyCallback(0);
            },
          };
          try {channel.redirectTo(channel.URI);} catch(error) {
            channel.notificationCallbacks=callbacks;
            throw new Error('Could not move the pending request to the new route. Close this warning and submit the navigation again.');
          }
        }
        api.admit(browser,id,url,value?.route === currentRoute ? value : null);
        approved.set(channel,currentRoute);
        settled = true;
        try {cleanup();} finally {channel.resume();}
      },
      async recheck() {
        if (!hold.isCurrent()) throw new Error('The original navigation was cancelled. Reopen the website.');
        const value = await api.check(id,{force:true});
        return evaluate(value,true);
      },
    };
    const evaluate = (value,complete) => {
      if (!hold.isCurrent()) {hold.cancel();return {cancelled:true};}
      result=value;
      const state=api.decision(id,url,value);
      if (state === 'conflict') {api.warn(hold,value,state);return {conflict:true};}
      if (!complete) return {checking:true};
      if (state === 'clear') {hold.resume(value);return {continued:true};}
      api.warn(hold,value,'error');
      return {error:value.error || 'An IP address family could not be checked. The website is still paused.'};
    };
    active.add(hold);byBrowser.set(browser,hold);
    win.addEventListener('TabClose',onClose,true);
    win.addEventListener('unload',onUnload,{once:true});
    api.check(id,{onUpdate:value=>evaluate(value,false)})
      .then(value=>evaluate(value,true)).catch(error=>{
        if (!hold.isCurrent()) {hold.cancel();return;}
        api.warn(hold,{ip:null,ipv4:null,ipv6:null,errors:{ipv4:error.message,ipv6:error.message}},'error');
      });
  }
  return {observe,cancelAll(){for(const hold of [...active])hold.cancel();}};
}

const SPECULATION_PREFS = {
  'network.http.speculative-parallel-limit':0,
  'network.early-hints.enabled':false,
  'network.early-hints.preconnect.enabled':false,
  'network.prefetch-next':false,
  'network.predictor.enabled':false,
  'network.dns.disablePrefetch':true,
};
// Defaults and locks are process-local. Existing user values are left intact and
// become effective again when strict warning mode is disabled (or on restart).
export function createIPSpeculationGuard(prefs) {
  const saved = new Map(), defaults = prefs.getDefaultBranch('');
  return enabled => {
    if (enabled && !saved.size) {
      for (const [key,value] of Object.entries(SPECULATION_PREFS)) {
        const integer=typeof value==='number';
        const previous={locked:prefs.prefIsLocked(key),integer,value:integer
          ? defaults.getIntPref(key,prefs.getIntPref(key,value))
          : defaults.getBoolPref(key,prefs.getBoolPref(key,value))};
        saved.set(key,previous);
        if (previous.locked) prefs.unlockPref(key);
        if (integer) defaults.setIntPref(key,value);else defaults.setBoolPref(key,value);
        prefs.lockPref(key);
      }
    } else if (!enabled && saved.size) {
      for (const [key,old] of saved) {
        prefs.unlockPref(key);
        if (old.integer) defaults.setIntPref(key,old.value);else defaults.setBoolPref(key,old.value);
        if (old.locked) prefs.lockPref(key);
      }
      saved.clear();
    }
  };
}
let registered=false;
export function initIPPreflight(api) {
  if (registered) return;
  const gate=createIPPreflightGate(api), guard=createIPSpeculationGuard(Services.prefs);
  const configure=()=>{guard(api.enabled());if(!api.enabled())gate.cancelAll();};
  configure();
  Services.prefs.addObserver('cloakfox.ip_conflicts.enabled',configure);
  Services.prefs.addObserver('cloakfox.ip_conflicts.response',configure);
  Services.obs.addObserver({observe(subject){try {gate.observe(subject);} catch(error) {
    // Failure to hold/check a protected document must never let it connect.
    try {subject.cancel(Cr.NS_BINDING_ABORTED);} catch {}
    Cu.reportError(error);
  }}},'http-on-modify-request');
  const invalidate=()=>api.invalidate();
  Services.obs.addObserver(invalidate,'network:link-status-changed');
  Services.obs.addObserver(invalidate,'network:offline-status-changed');
  registered=true;
}
