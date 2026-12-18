"""Local synthetic audio only; no capture, playback, or external endpoints."""
import sys,os,json,tempfile,threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
sys.path.insert(0,str(Path(__file__).resolve().parent))
from probe_daily_defaults import launch
class H(BaseHTTPRequestHandler):
 def do_GET(self):
  b=b'<!doctype html><title>Local audio audit</title>';self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(b)
 def log_message(self,*a):pass
SCRIPT=r'''const done=arguments[arguments.length-1];(async()=>{
 const meta={};for(const name of ['getChannelData','copyFromChannel','copyToChannel']){
  const d=Object.getOwnPropertyDescriptor(AudioBuffer.prototype,name),fn=d.value;
  let illegal;try{Reflect.apply(fn,{},name==='getChannelData'?[0]:[new Float32Array(1),0])}catch(e){illegal={name:e.name,message:e.message}}
  meta[name]={name:fn.name,length:fn.length,source:Function.prototype.toString.call(fn),enumerable:d.enumerable,configurable:d.configurable,writable:d.writable,illegal};
 }
 const ctx=new OfflineAudioContext(1,1024,48000),osc=ctx.createOscillator();osc.connect(ctx.destination);osc.start();
 const b=await ctx.startRendering(),full=new Float32Array(b.length);b.copyFromChannel(full,0);
 const slices=[];for(const offset of [0,1,17,128,1000,1024,1025]){const dst=new Float32Array(64);dst.fill(.25);b.copyFromChannel(dst,0,offset);slices.push({offset,mismatches:dst.reduce((n,x,i)=>n+(x!==(i+offset<full.length?full[i+offset]:.25)),0)});}
 const twice=new Float32Array(b.length);b.copyFromChannel(twice,0);
 const channel=b.getChannelData(0),after=new Float32Array(64);b.copyFromChannel(after,0,17);
 const zero=new AudioBuffer({numberOfChannels:1,length:128,sampleRate:48000});
 let fingerprint=2166136261;for(const byte of new Uint8Array(full.buffer))fingerprint=Math.imul(fingerprint^byte,16777619)>>>0;
 const empty=new Float32Array(0);b.copyFromChannel(empty,0,17);
 let invalidChannel;try{b.copyFromChannel(new Float32Array(1),9,0)}catch(e){invalidChannel={name:e.name,message:e.message}}
 return {meta,slices,fingerprint,invalidChannel,repeatStable:full.every((x,i)=>x===twice[i]),wholeMatchesChannel:full.every((x,i)=>x===channel[i]),afterGetSliceMatches:after.every((x,i)=>x===channel[i+17]),sameArray:channel===b.getChannelData(0),silencePreserved:zero.getChannelData(0).every(x=>x===0)};
})().then(done,e=>done({error:String(e)}));'''
def main():
 s=ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=s.serve_forever,daemon=True).start();result={}
 try:
  with tempfile.TemporaryDirectory(prefix='cloakfox-audio-contract-') as t:
   p=Path(t);d=launch(p,p/'gecko.log')
   try:
    for enabled in [False,True]:
     d.set_context('chrome');d.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);Services.prefs.setBoolPref('dom.security.https_only_mode',false)",enabled)
     d.set_context('content');d.get(f'http://127.0.0.1:{s.server_port}/');d.set_script_timeout(30)
     result['protected'if enabled else'native']=d.execute_async_script(SCRIPT)
    result['methodMetadataMatchesNative']=result['native']['meta']==result['protected']['meta']
   finally:d.quit()
 finally:s.shutdown();s.server_close()
 out=Path(os.environ.get('REPORT_DIR','/tmp/cloakfox-audio-partial'));out.mkdir(parents=True,exist_ok=True)
 (out/'result.json').write_text(json.dumps(result,indent=2)+'\n')
 assert result['methodMetadataMatchesNative'], 'Native API metadata changed'
 assert result['native']['invalidChannel']==result['protected']['invalidChannel'], 'Range errors changed'
 assert result['native']['fingerprint']!=result['protected']['fingerprint'], 'Audio privacy transformation became inactive'
 for mode in ['native','protected']:
  r=result[mode];assert 'error' not in r,r
  assert all(v['mismatches']==0 for v in r['slices']), (mode,r['slices'])
  assert all(r[k] for k in ['repeatStable','wholeMatchesChannel','afterGetSliceMatches','sameArray','silencePreserved']),r
 print('PASS: native metadata, protected partial/full/repeated reads, live-array identity and silence')

if __name__=='__main__':main()
