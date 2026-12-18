"""Observe installed SDK debug hooks locally without any Castle evaluation.

CSP denies every SDK connection. A dummy publishable key is used. The server
has no API forwarding code or credentials; tokens are discarded, lengths only.
This observes one instrumented/debug run, not the proprietary risk model.
"""
import http.server
import json
import os
import sys
import tempfile
import threading
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'fingerprint'))
from probe_daily_defaults import launch

ROOT = Path(__file__).resolve().parent
PAGE = '''<!doctype html><title>Local offline SDK audit</title><button>Local input</button>
<script>window.sdkAudit={debug:[],errors:[],ready:false};
function record(value){try{return JSON.parse(JSON.stringify(value,(k,v)=>typeof v==='bigint'?String(v):v));}catch(e){return String(value);}}
</script><script src="/vendor/castle.browser.js"></script><script>
(async()=>{
try {
const instance=Castle.configure({pk:'pk_00000000000000000000000000000000',apiUrl:'/blocked-monitor',
 wUrl:'/vendor/cw.js',swUrl:'/vendor/csw.js',dwUrl:'/vendor/dw.js',
 dbg:d=>sdkAudit.debug.push(record(d)),eFn:e=>sdkAudit.errors.push(record(e))});
await new Promise(r=>setTimeout(r,1500));
const token=await instance.createRequestToken();
sdkAudit.tokenLength=String(token).length;
} catch(e) {sdkAudit.error=String(e);}
finally {sdkAudit.ready=true;}
})();</script>'''


HOOKS = r"""<script>
// Observation only. Wrappers can change API-integrity checks; this is not a
// reproduction of the uninstrumented paid comparison or Castle's risk model.
window.sdkAudit.calls=Object.create(null);window.sdkAudit.arguments=Object.create(null);
const audit=window.sdkAudit, describe=Object.getOwnPropertyDescriptor, define=Object.defineProperty;
function recordCall(name,args){audit.calls[name]=(audit.calls[name]||0)+1;
 if((name.endsWith('getParameter')||name.endsWith('getExtension')||name.endsWith('measureText')||name.endsWith('getContext')||name.endsWith('addEventListener'))&&args.length){
  const tag=String(args[0]).slice(0,100);const bucket=audit.arguments[name]||(audit.arguments[name]=[]);if(!bucket.includes(tag))bucket.push(tag);}}
function method(proto,key,name){try{const d=describe(proto,key);if(!d||typeof d.value!=='function')return;
 const original=d.value;define(proto,key,{...d,value:function(...args){recordCall(name,args);return Reflect.apply(original,this,args)}});}catch(e){}}
function getter(proto,key,name){try{const d=describe(proto,key);if(!d?.get)return;
 const original=d.get;define(proto,key,{...d,get:function(){recordCall(name,[]);return Reflect.apply(original,this,[])}});}catch(e){}}
for(const [ctor,methods] of [[HTMLCanvasElement,['getContext','toDataURL','toBlob']],
 [CanvasRenderingContext2D,['getImageData','measureText','fillText','strokeText','fillRect','strokeRect','arc','isPointInPath']],
 [window.OffscreenCanvas,['getContext','convertToBlob']],
 [window.WebGLRenderingContext,['getParameter','getExtension','getSupportedExtensions','readPixels','getShaderPrecisionFormat']],
 [window.WebGL2RenderingContext,['getParameter','getExtension','getSupportedExtensions','readPixels','getShaderPrecisionFormat']],
 [Storage,['getItem','setItem']], [window.AudioBuffer,['getChannelData','copyFromChannel']],
 [Element,['getBoundingClientRect','getClientRects']], [Range,['getBoundingClientRect','getClientRects']],
 [Performance,['getEntriesByType','getEntries','now']],
 [EventTarget,['addEventListener']], [Date,['getTimezoneOffset']],
 [Intl.DateTimeFormat,['resolvedOptions']],
 [window.Worker,['postMessage']], [window.MessagePort,['postMessage']],
 [window.HTMLMediaElement,['canPlayType']]]) {
 if(ctor)for(const key of methods)method(ctor.prototype,key,ctor.name+'.'+key);
}
for(const key of ['userAgent','appVersion','platform','oscpu','hardwareConcurrency','deviceMemory','language','languages','webdriver','plugins','mimeTypes','userAgentData','maxTouchPoints','vendor'])getter(Navigator.prototype,key,'Navigator.'+key);
for(const key of ['width','height','availWidth','availHeight','colorDepth','pixelDepth'])getter(Screen.prototype,key,'Screen.'+key);
for(const key of ['getOwnPropertyDescriptor','getOwnPropertyNames','getPrototypeOf'])method(Object,key,'Object.'+key);
method(Function.prototype,'toString','Function.toString');
audit.calls=Object.create(null);audit.arguments=Object.create(null);
</script>"""
if os.environ.get('SDK_TRACE') == '1':
    PAGE = PAGE.replace('<script src="/vendor/castle.browser.js">', HOOKS+'<script src="/vendor/castle.browser.js">')

class Handler(http.server.BaseHTTPRequestHandler):
    seen=[]
    def do_GET(self):
        self.seen.append(self.path)
        if self.path.startswith('/vendor/'):
            name=self.path.rsplit('/',1)[1]
            if name not in ['castle.browser.js','cw.js','csw.js','dw.js','c.css']:
                self.send_error(404);return
            body=(ROOT/'node_modules/@castleio/castle-js/dist'/name).read_bytes()
            mime='text/css' if name.endswith('.css') else 'text/javascript'
        else:
            body=PAGE.encode();mime='text/html'
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Security-Policy',"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'")
        self.send_header('Content-Length',str(len(body)))
        self.end_headers();self.wfile.write(body)
    def do_POST(self):
        self.seen.append('BLOCKED POST '+self.path);self.send_error(405)
    def log_message(self,*_):pass

def main():
    from selenium.webdriver.support.ui import WebDriverWait
    server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-offline-sdk-') as temp:
            p=Path(temp);profile=p/'profile';profile.mkdir()
            prefs={'cloakfox.enabled':True,'dom.security.https_only_mode':False,
                   'network.proxy.type':1,'network.proxy.http':'127.0.0.1','network.proxy.http_port':9,
                   'network.proxy.ssl':'127.0.0.1','network.proxy.ssl_port':9,
                   'network.proxy.no_proxies_on':'127.0.0.1,localhost'}
            (profile/'user.js').write_text(''.join(f'user_pref({json.dumps(k)}, {json.dumps(v)});\n' for k,v in prefs.items()))
            try:
                driver=launch(profile,p/'gecko.log')
            except Exception:
                if os.environ.get('OFFLINE_SDK_REPORT') and (p/'gecko.log').exists():
                    Path(os.environ['OFFLINE_SDK_REPORT']).with_suffix('.startup.log').write_bytes((p/'gecko.log').read_bytes())
                raise
            try:
                driver.set_context('content');driver.get(f'http://127.0.0.1:{server.server_port}/')
                WebDriverWait(driver,30).until(lambda d:d.execute_script('return window.sdkAudit?.ready'))
                report=driver.execute_script('return sdkAudit;')
                report.update(sdkVersion='2.8.5',instrumented=os.environ.get('SDK_TRACE')=='1',network='CSP connect-src none; only local static server; no forwarding',paths=Handler.seen,paidEvaluations=0)
                destination=Path(os.environ.get('OFFLINE_SDK_REPORT',p/'result.json'))
                destination.write_text(json.dumps(report,indent=2)+'\n')
                print(json.dumps({'report':str(destination),'error':report.get('error'),'tokenLength':report.get('tokenLength'),'debugEvents':len(report['debug']),'errorEvents':len(report['errors']),'paidEvaluations':0},indent=2))
            finally:driver.quit()
    finally:server.shutdown();server.server_close()
if __name__=='__main__':main()
