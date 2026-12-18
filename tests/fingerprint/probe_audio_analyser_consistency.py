"""Synthetic offline graphs: analyser read lengths and typed formats."""
import json
import os
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from probe_audio_buffer_lifecycle import Handler
from probe_daily_defaults import launch

SCRIPT = r'''
const done=arguments[arguments.length-1];
(async()=>{
 const cases=[];
 for(const kind of ['constant','triangle']){
  const c=new OfflineAudioContext(1,4096,48000),a=c.createAnalyser();
  a.fftSize=1024;a.smoothingTimeConstant=0;
  const s=kind==='constant'?c.createConstantSource():c.createOscillator();
  if(kind==='constant')s.offset.value=.37;else {s.type='triangle';s.frequency.value=7000;}
  s.connect(a);a.connect(c.destination);s.start();
  await c.startRendering();
  await new Promise(resolve=>setTimeout(resolve,0));
  const full=new Float32Array(a.fftSize),short=new Float32Array(64),repeat=new Float32Array(a.fftSize),bytes=new Uint8Array(a.fftSize);
  a.getFloatTimeDomainData(short);a.getFloatTimeDomainData(full);a.getFloatTimeDomainData(repeat);a.getByteTimeDomainData(bytes);
  const oversized=new Float32Array(a.fftSize+17);oversized.fill(.25);a.getFloatTimeDomainData(oversized);
  const freq=new Float32Array(a.frequencyBinCount),smallFreq=new Float32Array(32),byteFreq=new Uint8Array(a.frequencyBinCount);
  a.getFloatFrequencyData(smallFreq);a.getFloatFrequencyData(freq);a.getByteFrequencyData(byteFreq);
  const failures=[];
  if(!short.every((v,i)=>Object.is(v,full[i])))failures.push('short time read differs from full prefix');
  if(!repeat.every((v,i)=>Object.is(v,full[i])))failures.push('repeated time read differs');
  if(!oversized.subarray(full.length).every(v=>v===.25))failures.push('destination tail overwritten');
  if(!full.every((v,i)=>bytes[i]===Math.floor(Math.max(0,Math.min(255,Math.fround(128*Math.fround(v+1)))))))failures.push('byte time read disagrees with float conversion');
  if(!smallFreq.every((v,i)=>Object.is(v,freq[i])))failures.push('short frequency read differs from full prefix');
  if(!freq.every((v,i)=>Math.abs(byteFreq[i]-Math.floor(Math.max(0,Math.min(255,255*(v-a.minDecibels)/(a.maxDecibels-a.minDecibels)))))<=1))failures.push('byte frequency conversion inconsistent');
  a.getFloatTimeDomainData(new Float32Array(0));a.getByteTimeDomainData(new Uint8Array(0));
  a.getFloatFrequencyData(new Float32Array(0));a.getByteFrequencyData(new Uint8Array(0));
  cases.push({kind,failures,time:Array.from(full),frequency:Array.from(freq,v=>Number.isFinite(v)?v:String(v))});

 }
 const meta={};
 for(const name of ['getFloatTimeDomainData','getByteTimeDomainData','getFloatFrequencyData','getByteFrequencyData']){
  const d=Object.getOwnPropertyDescriptor(AnalyserNode.prototype,name),fn=d.value;
  let error;try{fn.call({},name.includes('Byte')?new Uint8Array(1):new Float32Array(1));}catch(e){error={name:e.name,message:e.message};}
  meta[name]={name:fn.name,length:fn.length,source:Function.prototype.toString.call(fn),configurable:d.configurable,enumerable:d.enumerable,writable:d.writable,error};
 }
 return {cases,meta};
})().then(done,e=>done({error:String(e),stack:e.stack}));
'''


def main():
    out = Path(os.environ.get('REPORT_DIR', '/tmp/cloakfox-analyser-consistency'))
    out.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    results = {}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-analyser-') as tmp:
            driver = launch(Path(tmp), out / 'gecko.log')
            try:
                for enabled in (False, True):
                    driver.set_context('chrome')
                    driver.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);Services.prefs.setBoolPref('dom.security.https_only_mode',false);", enabled)
                    driver.set_context('content')
                    driver.get(f'http://127.0.0.1:{server.server_port}/')
                    driver.set_script_timeout(45)
                    results['protected' if enabled else 'native'] = driver.execute_async_script(SCRIPT)
            finally:
                driver.quit()
    finally:
        server.shutdown()
        server.server_close()
    (out / 'result.json').write_text(json.dumps(results, indent=2) + '\n')
    for mode, record in results.items():
        assert isinstance(record, dict) and 'error' not in record, (mode, record)
        cases=record['cases']
        assert isinstance(cases, list), (mode, cases)
        assert len(cases) == 2
        for case in cases:
            assert not case['failures'], (mode, case['kind'], case['failures'])
    assert results['protected']['meta'] == results['native']['meta'], 'Native API integrity changed'
    assert results['protected']['cases'][0]['time'] != results['native']['cases'][0]['time'], 'Protection inactive'
    print('PASS: analyser complete/short/repeated/float/byte reads, empty arrays and destination tails')


if __name__ == '__main__':
    main()
