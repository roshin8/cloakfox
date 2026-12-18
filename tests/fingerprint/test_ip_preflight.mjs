import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createIPPreflightGate} from '../../additions/browser/components/cloakfox/CloakfoxIPPreflight.sys.mjs';

function fixture() {
 const requests=[],warnings=[],admitted=[],closed=[];
 let enabled=true,route='route-a',decision='clear';
 globalThis.Ci={nsIContentPolicy:{TYPE_DOCUMENT:6},nsIHttpChannel:{},nsIChannelEventSink:{REDIRECT_INTERNAL:1,REDIRECT_PERMANENT:2},nsIInterfaceRequestor:{}};
 globalThis.Cr={NS_BINDING_ABORTED:42,NS_NOINTERFACE:43};
 globalThis.Components={isSuccessCode:s=>s===0};
 globalThis.Cu={reportError:e=>{throw e;}};
 globalThis.ChromeUtils={generateQI:()=>()=>{}};
 const api={enabled:()=>enabled,shouldCheck:()=>true,bypass:()=>false,route:()=>route,
  check(id,options){return new Promise(resolve=>requests.push({id,options,resolve}));},
  decision:()=>decision,warn:(hold,result,state)=>warnings.push({hold,result,state}),
  admit:(...args)=>admitted.push(args),close:hold=>closed.push(hold)};
 const gate=createIPPreflightGate(api);
 const win={gBrowser:{},addEventListener(){},removeEventListener(){}};
 const browser={isConnected:true,documentGlobal:win};
 const makeChannel=(options={})=>({
  URI:{scheme:'https',spec:options.url||'https://example.com/path'},requestMethod:options.method||'GET',status:0,
  loadInfo:{externalContentPolicyType:6,originAttributes:{userContextId:2,privateBrowsingId:0},browsingContext:{parent:null,top:{embedderElement:browser}}},
  suspended:0,resumed:0,cancelled:0,QueryInterface(){return this;},
  suspend(){this.suspended++;},resume(){this.resumed++;},cancel(){this.cancelled++;this.status=42;},...options,
 });
 return {gate,api,requests,warnings,admitted,closed,browser,makeChannel,
  setDecision:v=>decision=v,setRoute:v=>route=v,disable:()=>enabled=false};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('a document channel stays suspended until a clear result, then resumes once',async()=>{
 const f=fixture(),c=f.makeChannel();f.gate.observe(c);
 assert.equal(c.suspended,1);assert.equal(c.resumed,0);assert.equal(f.requests.length,1);
 f.requests[0].resolve({ip:'192.0.2.1',route:'route-a'});await tick();
 assert.equal(c.resumed,1);assert.equal(c.cancelled,0);assert.equal(f.admitted.length,1);
});
test('a conflict cannot connect and explicit continuation releases only its original POST',async()=>{
 const f=fixture(),c=f.makeChannel({method:'POST',uploadStream:{body:'a=1&b=two'}});f.setDecision('conflict');f.gate.observe(c);
 f.requests[0].resolve({ip:'192.0.2.1',route:'route-a'});await tick();
 assert.equal(c.resumed,0);assert.equal(f.warnings.length,1);
 f.warnings[0].hold.resume({ip:'192.0.2.1',route:'route-a'});
 assert.equal(c.resumed,1);assert.equal(c.requestMethod,'POST');assert.equal(c.uploadStream.body,'a=1&b=two');
 f.gate.observe(c);assert.equal(c.suspended,1,'native auth retries of the same request retain approval');
 const other=f.makeChannel({url:'https://example.com/other'});f.gate.observe(other);
 assert.equal(other.resumed,0);assert.equal(other.suspended,1);
});
test('an incomplete lookup remains blocked instead of silently failing open',async()=>{
 const f=fixture(),c=f.makeChannel();f.setDecision('error');f.gate.observe(c);
 f.requests[0].resolve({ip:null,error:'Lookup timed out'});await tick();
 assert.equal(c.resumed,0);assert.equal(f.warnings[0].state,'error');
});
test('early family conflicts show a warning while the full lookup is pending',async()=>{
 const f=fixture(),c=f.makeChannel();f.gate.observe(c);f.setDecision('conflict');
 f.requests[0].options.onUpdate({ipv4:'192.0.2.1',pendingFamilies:['ipv6']});
 assert.equal(c.resumed,0);assert.equal(f.warnings[0].state,'conflict');
});
test('closing a warning cancels and balances the held channel instead of connecting',async()=>{
 const f=fixture(),c=f.makeChannel();f.setDecision('conflict');f.gate.observe(c);
 f.requests[0].resolve({ip:'192.0.2.1'});await tick();f.warnings[0].hold.cancel();
 assert.equal(c.cancelled,1);assert.equal(c.resumed,1);assert.equal(f.admitted.length,0);
});
test('probe tabs, private documents and non-document requests do not recurse',()=>{
 const f=fixture();f.browser.__cloakfoxIPProbe=true;let c=f.makeChannel();f.gate.observe(c);assert.equal(c.suspended,0);
 f.browser.__cloakfoxIPProbe=false;c=f.makeChannel();c.loadInfo.originAttributes.privateBrowsingId=1;f.gate.observe(c);assert.equal(c.suspended,0);
 c=f.makeChannel();c.loadInfo.externalContentPolicyType=11;f.gate.observe(c);assert.equal(c.suspended,0);assert.equal(f.requests.length,0);
});
test('a superseded or cancelled navigation cannot resume from a late lookup',async()=>{
 const f=fixture(),old=f.makeChannel();f.gate.observe(old);const next=f.makeChannel({url:'https://example.com/next'});f.gate.observe(next);
 assert.equal(old.cancelled,1);f.requests[0].resolve({ip:'192.0.2.1'});await tick();assert.equal(f.admitted.length,0);
 next.status=42;f.requests[1].resolve({ip:'192.0.2.1'});await tick();assert.equal(f.admitted.length,0);
});

test('speculation guard masks user overrides temporarily and restores preexisting locks',async()=>{
 const {createIPSpeculationGuard}=await import('../../additions/browser/components/cloakfox/CloakfoxIPPreflight.sys.mjs');
 const defaults=new Map([['network.http.speculative-parallel-limit',6],['network.prefetch-next',true]]);
 const user=new Map([['network.http.speculative-parallel-limit',20]]),locks=new Set(['network.prefetch-next']);
 const get=(map,key,fallback)=>map.has(key)?map.get(key):fallback;
 const branch={getIntPref:(k,d)=>get(defaults,k,d),getBoolPref:(k,d)=>get(defaults,k,d),setIntPref:(k,v)=>defaults.set(k,v),setBoolPref:(k,v)=>defaults.set(k,v)};
 const prefs={getDefaultBranch:()=>branch,prefIsLocked:k=>locks.has(k),lockPref:k=>locks.add(k),unlockPref:k=>locks.delete(k),
  getIntPref:(k,d)=>locks.has(k)?get(defaults,k,d):get(user,k,get(defaults,k,d)),getBoolPref:(k,d)=>locks.has(k)?get(defaults,k,d):get(user,k,get(defaults,k,d))};
 const guard=createIPSpeculationGuard(prefs);guard(true);
 assert.equal(prefs.getIntPref('network.http.speculative-parallel-limit'),0);
 assert.equal(prefs.getBoolPref('network.early-hints.preconnect.enabled'),false);
 assert.equal(user.get('network.http.speculative-parallel-limit'),20);
 guard(false);
 assert.equal(prefs.getIntPref('network.http.speculative-parallel-limit'),20);
 assert.equal(defaults.get('network.http.speculative-parallel-limit'),6);
 assert.equal(locks.has('network.prefetch-next'),true);
});

test('route rebinding approves only the exact native API replacement channel',async()=>{
 const f=fixture(),c=f.makeChannel({method:'POST',redirectTo(uri){this.redirectURI=uri;}});f.setDecision('conflict');f.gate.observe(c);
 f.requests[0].resolve({ip:'192.0.2.1',route:'route-a'});await tick();f.setRoute('route-b');
 f.warnings[0].hold.resume();assert.equal(c.redirectURI,c.URI);assert.equal(c.resumed,1);
 const replacement=f.makeChannel({method:'POST'});let verified;
 c.notificationCallbacks.asyncOnChannelRedirect(c,replacement,2,{onRedirectVerifyCallback:status=>verified=status});
 assert.equal(verified,0);f.gate.observe(replacement);assert.equal(replacement.suspended,0);
 const other=f.makeChannel();f.gate.observe(other);assert.equal(other.suspended,1);
});

test('route replacement preserves the load-group redirect verifier when channel callbacks return null',async()=>{
 const f=fixture();let delegated=false;
 const sink={asyncOnChannelRedirect(old,next,flags,callback){delegated=true;callback.onRedirectVerifyCallback(0);}};
 const c=f.makeChannel({notificationCallbacks:{getInterface:()=>null},loadGroup:{notificationCallbacks:{getInterface:()=>sink}},redirectTo(){}});
 f.setDecision('conflict');f.gate.observe(c);f.requests[0].resolve({ip:'192.0.2.1'});await tick();
 f.setRoute('route-b');f.warnings[0].hold.resume();
 c.notificationCallbacks.asyncOnChannelRedirect(c,f.makeChannel(),2,{onRedirectVerifyCallback(){}});
 assert.equal(delegated,true);
});

test('stopping a pending POST wins over a late clear recheck',async()=>{
 const f=fixture(),c=f.makeChannel({method:'POST'});
 f.setDecision('conflict');f.gate.observe(c);
 f.requests[0].resolve({ip:'192.0.2.1'});await tick();
 const hold=f.warnings[0].hold,check=hold.recheck();
 hold.cancel();f.setDecision('clear');
 f.requests[1].resolve({ip:'192.0.2.2'});
 assert.deepEqual(await check,{cancelled:true});
 assert.equal(c.cancelled,1);assert.equal(c.resumed,1);
 assert.equal(f.closed.length,1);assert.equal(f.admitted.length,0);
});
