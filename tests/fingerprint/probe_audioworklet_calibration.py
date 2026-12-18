"""Synthetic worklet calibration regression; no playback/capture/external APIs."""
import json
import os
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from probe_daily_defaults import launch

PROCESSOR = r'''
class Capture extends AudioWorkletProcessor {
 constructor(){super();this.samples=[];}
 process(inputs,outputs){
  const data=inputs[0]?.[0];if(!data)return true;
  this.samples.push(...data);outputs[0][0].set(data);
  if(this.samples.length>=4096){this.port.postMessage(this.samples);return false;}
  return true;
 }
}
registerProcessor('capture',Capture);
'''
SCRIPT = r'''
const done=arguments[arguments.length-1];(async()=>{
 async function capture(kind){
  const c=new OfflineAudioContext(1,4096,48000);await c.audioWorklet.addModule('/processor.js');
  const w=new AudioWorkletNode(c,'capture');
  const data=new Promise((resolve,reject)=>{w.port.onmessage=e=>resolve(e.data);w.onprocessorerror=()=>reject(Error('processor error'));});
  const s=kind==='constant'?c.createConstantSource():c.createOscillator();
  if(kind==='constant')s.offset.value=1;else {s.type='triangle';s.frequency.value=10000;}
  s.connect(w);w.connect(c.destination);s.start();await c.startRendering();return await data;
 }
 return {constant:await capture('constant'),signal:await capture('signal'),repeat:await capture('signal')};
})().then(done,e=>done({error:String(e)}));
'''


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        script=self.path=='/processor.js'
        body=PROCESSOR.encode() if script else b'<!doctype html><title>Local worklet calibration</title>'
        self.send_response(200)
        self.send_header('Content-Type','text/javascript' if script else 'text/html')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self,*_):
        pass


def main():
    out=Path(os.environ.get('REPORT_DIR','/tmp/cloakfox-worklet-calibration'))
    out.mkdir(parents=True,exist_ok=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    records={}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-worklet-calibration-') as tmp:
            d=launch(Path(tmp),out/'gecko.log')
            try:
                for enabled in (False,True):
                    d.set_context('chrome')
                    d.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);Services.prefs.setBoolPref('dom.security.https_only_mode',false);",enabled)
                    d.set_context('content')
                    d.get(f'http://127.0.0.1:{server.server_port}/')
                    d.set_script_timeout(30)
                    records['protected' if enabled else 'native']=d.execute_async_script(SCRIPT)
            finally:
                d.quit()
    finally:
        server.shutdown();server.server_close()
    for mode,record in records.items():
        assert 'error' not in record,(mode,record)
        assert len(record['signal'])==4096
        assert record['signal']==record['repeat'],(mode,'graph repeat changed')
    raw=records['native']['signal'];masked=records['protected']['signal']
    control=records['protected']['constant']
    assert all(x==1 for x in records['native']['constant'])
    error=max(abs(x-y) for x,y in zip(raw,masked))
    calibrated=max(abs(x-y/m) for x,y,m in zip(raw,masked,control))
    # Diagnostic only: quantization may erase small changes. It is not a
    # measured identity leak or an acceptance claim for coarse statistics.
    round16=lambda a:[round(x*32768) for x in a]
    report={'maskedMaxError':error,'calibratedMaxError':calibrated,
            'calibrationErrorRatio':calibrated/error if error else 0,
            'coarse16bitNativeEqual':round16(raw)==round16(masked),
            'fidelityBoundPreserved':all(abs(y-x)<=abs(x)*1.1e-6 for x,y in zip(raw,masked)),
            'sameGraphStable':True}
    (out/'result.json').write_text(json.dumps({'summary':report,'samples':records},indent=2)+'\n')
    print(json.dumps(report,indent=2))
    assert error>1e-8,'Worklet protection inactive'
    assert report['fidelityBoundPreserved'],'Current audio fidelity envelope exceeded'
    assert report['calibrationErrorRatio']>.3,'Known constant removes most worklet masking'
    print('PASS: content-bound worklet masking resists demonstrated calibration within existing fidelity bound')


if __name__=='__main__':
    main()
