"""Local synthetic AudioBuffer write/acquire/reuse and API-integrity audit.

No microphone, playback, Castle, or external endpoint. Uses disposable profiles
and compares protected behavior with native controls on the same installed app.
"""
import json
import os
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from probe_daily_defaults import launch


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = b'<!doctype html><title>Local audio lifecycle audit</title>'
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


SCRIPT = r'''
const done=arguments[arguments.length-1];
(async()=>{
 const checks={}, details={};
 const same=(a,b)=>a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
 const read=(b,c)=>{const a=new Float32Array(b.length);b.copyFromChannel(a,c);return a};
 const hash=a=>{let h=2166136261;for(const x of new Uint8Array(a.buffer,a.byteOffset,a.byteLength))h=Math.imul(h^x,16777619)>>>0;return h};
 const ctx=new OfflineAudioContext(2,2048,48000),osc=ctx.createOscillator();
 osc.connect(ctx.destination);osc.start();const b=await ctx.startRendering();
 const before=[read(b,0),read(b,1)];details.initialHash=before.map(hash);
 const channels=[b.getChannelData(0),b.getChannelData(1)];
 checks.multichannelMaterialization=channels.every((a,i)=>same(a,before[i]));
 const changes=new Float32Array([.25,-.5,.75,0]);
 b.copyToChannel(changes,0,17);channels[1][31]=.125;
 checks.copyToChannelWrites=changes.every((x,i)=>channels[0][17+i]===x);
 checks.liveChannelWrites=read(b,1)[31]===.125;
 checks.overlappingCopyToChannel=(()=>{const expected=channels[0].slice();expected.copyWithin(1,0,64);b.copyToChannel(channels[0].subarray(0,64),0,1);return same(channels[0],expected)})();
 let previous=[read(b,0),read(b,1)];details.reuse=[];
 for(let cycle=0;cycle<3;cycle++){
  // start() acquires the AudioBuffer into immutable shared storage, detaching
  // live channel arrays. No rendering/playback is necessary for acquisition.
  const consumer=new OfflineAudioContext(2,2048,48000),source=consumer.createBufferSource();
  source.buffer=b;source.connect(consumer.destination);source.start();
  const copied=[read(b,0),read(b,1)];
  checks['acquireCopyStable'+cycle]=copied.every((a,i)=>same(a,previous[i]));
  const restored=[b.getChannelData(0),b.getChannelData(1)];
  checks['acquireRestoreStable'+cycle]=restored.every((a,i)=>same(a,previous[i]));
  checks['acquirePathsAgree'+cycle]=copied.every((a,i)=>same(a,restored[i]));
  details.reuse.push({cycle,before:previous.map(hash),copied:copied.map(hash),restored:restored.map(hash)});
  previous=restored.map(a=>a.slice());
 }
 // Same-origin cross-realm wrappers must retain WebIDL brands and values.
 const f=document.createElement('iframe');document.body.append(f);
 const foreign=f.contentWindow.AudioBuffer.prototype;
 const dst=new Float32Array(b.length);foreign.copyFromChannel.call(b,dst,1);
 checks.crossRealmCopy=same(dst,previous[1]);
 const signatures={};
 for(const [name,args]of [['getChannelData',[0]],['copyFromChannel',[new Float32Array(1),0]],['copyToChannel',[new Float32Array(1),0]]]){
  const d=Object.getOwnPropertyDescriptor(AudioBuffer.prototype,name),fn=d.value;
  const failures=[];for(const receiver of [{},null,Object.create(AudioBuffer.prototype)]){try{Reflect.apply(fn,receiver,args);failures.push('accepted')}catch(e){failures.push(e.name)}}
  signatures[name]={name:fn.name,length:fn.length,source:Function.prototype.toString.call(fn),configurable:d.configurable,enumerable:d.enumerable,writable:d.writable,failures};
  checks[name+'Brands']=failures.every(x=>x==='TypeError');
 }
 f.remove();
 return {checks,details,signatures};
})().then(done,e=>done({error:String(e),stack:e.stack}));
'''


def main():
    report = Path(os.environ.get('REPORT_DIR', '/tmp/cloakfox-audio-lifecycle'))
    report.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    results = {}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-audio-lifecycle-') as tmp:
            profile = Path(tmp)
            driver = launch(profile, report / 'gecko.log')
            try:
                for enabled in (False, True):
                    driver.set_context('chrome')
                    driver.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);Services.prefs.setBoolPref('dom.security.https_only_mode',false);", enabled)
                    driver.set_context('content')
                    driver.get(f'http://127.0.0.1:{server.server_port}/')
                    driver.set_script_timeout(30)
                    results['protected' if enabled else 'native'] = driver.execute_async_script(SCRIPT)
                privileged = {}
                for enabled in (False, True):
                    driver.set_context('chrome')
                    driver.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);", enabled)
                    privileged[str(enabled)] = driver.execute_async_script(r'''
const done=arguments[arguments.length-1];(async()=>{
 const w=Services.wm.getMostRecentWindow('navigator:browser');
 const c=new w.OfflineAudioContext(1,128,48000),s=c.createConstantSource();
 s.offset.value=.5;s.connect(c.destination);s.start();
 const buffer=await c.startRendering();return Array.from(buffer.getChannelData(0));
})().then(done,e=>done({error:String(e)}));''')
                assert privileged['False'] == privileged['True'], 'Privileged browser audio changed'
                assert privileged['True'] == [.5] * 128, privileged
                results['privilegedNativePreserved'] = True
                failures = {}
                for mode in ('protected', 'off', 'exception'):
                    driver.set_context('chrome')
                    driver.execute_script(r"""
Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]!=='off');
const key='cloakfox.s.cloak_cfg_0',cfg=JSON.parse(Services.prefs.getStringPref(key));
cfg['audio:seed']=1983;cfg['fingerprint:secret']='invalid';
cfg['privacy:policy']={version:1,preset:'standard',exceptions:arguments[0]==='exception'?
 [{site:'http://127.0.0.1',expiresAt:Date.now()+60000,vectors:['audio']}]:[]};
Services.prefs.setStringPref(key,JSON.stringify(cfg));
""", mode)
                    driver.set_context('content')
                    driver.get(f'http://127.0.0.1:{server.server_port}/?failure={mode}')
                    failures[mode] = driver.execute_async_script(r"""
const done=arguments[arguments.length-1];(async()=>{
 const c=new OfflineAudioContext(1,128,48000),s=c.createConstantSource();
 s.offset.value=.5;s.connect(c.destination);s.start();const b=await c.startRendering();
 const copied=new Float32Array(128);copied.fill(.25);b.copyFromChannel(copied,0);
 const materialized=Array.from(b.getChannelData(0));
 const a=c.createAnalyser(),time=new Float32Array(17),frequency=new Float32Array(17);
 time.fill(.25);frequency.fill(.25);a.getFloatTimeDomainData(time);a.getFloatFrequencyData(frequency);
 return {copied:Array.from(copied),materialized,time:Array.from(time),frequency:Array.from(frequency)};
})().then(done,e=>done({error:String(e)}));""")
                results['failurePolicy'] = failures
            finally:
                driver.quit()
    finally:
        server.shutdown()
        server.server_close()
    (report / 'result.json').write_text(json.dumps(results, indent=2) + '\n')
    failure = results['failurePolicy']
    assert all('error' not in value for value in failure.values()), failure
    assert failure['protected']['copied'] == [0] * 128, 'Invalid identity exposed raw shared samples'
    assert failure['protected']['materialized'] == [0] * 128, 'Invalid identity exposed raw channel samples'
    assert failure['protected']['time'] == [.25] * 17, 'Invalid identity exposed raw analyser time data'
    assert failure['protected']['frequency'] == [.25] * 17, 'Invalid identity exposed raw analyser frequency data'
    for mode in ('off', 'exception'):
        assert failure[mode]['copied'] == [.5] * 128 and failure[mode]['materialized'] == [.5] * 128, (mode, failure[mode])
    for mode in ('native', 'protected'):
        record=results[mode]
        assert 'error' not in record, (mode, record)
        failed = [k for k, v in record['checks'].items() if not v]
        assert not failed, (mode, failed, record['details']['reuse'])
    assert results['native']['signatures'] == results['protected']['signatures']
    assert results['native']['details']['initialHash'] != results['protected']['details']['initialHash'], 'Protection inactive'
    print('PASS: protected AudioBuffer writes, acquisition, repeated reuse, realms and native API integrity')


if __name__ == '__main__':
    main()
