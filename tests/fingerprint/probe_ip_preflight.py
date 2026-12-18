"""Count actual destination sockets before IP approval, using only local fixtures.

Exercises HTTP/TLS, redirects, native POST uploads, route rebinding, unknown
checks, hidden-tab measurements and automatic clear-result continuation.
"""
import http.server,ssl,subprocess,tempfile,threading,json
from pathlib import Path
from probe_daily_defaults import launch
from probe_ip_conflicts import Proxy as BaseProxy
from selenium.webdriver.support.ui import WebDriverWait

class Proxy(BaseProxy):
 def do_CONNECT(self):
  if self.path not in ['api.ipify.org:443','api6.ipify.org:443','api64.ipify.org:443','httpbin.org:443']:
   self.send_error(502);return
  super().do_CONNECT()
class Destination(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path=='/redirect':
   self.server.requests.append(('GET',self.path,''));self.send_response(302);self.send_header('Location',self.server.redirect_url);self.send_header('Content-Length','0');self.end_headers();return
  self.server.requests.append(('GET',self.path,''));body=b'<!doctype html><title>Destination</title>Destination'
  self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def do_POST(self):
  body=self.rfile.read(int(self.headers.get('Content-Length','0'))).decode();self.server.requests.append(('POST',self.path,body));self.send_response(200);self.end_headers();self.wfile.write(b'POST received')
 def log_message(self,*a):pass
class CountingServer(http.server.ThreadingHTTPServer):
 def get_request(self):
  result=super().get_request();self.connections+=1
  return (self.tls_context.wrap_socket(result[0],server_side=True),result[1]) if getattr(self,'tls_context',None) else result
def main():
 with tempfile.TemporaryDirectory(prefix='cloakfox-preconnect-') as tmp:
  root=Path(tmp);profile=root/'profile';profile.mkdir()
  subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',str(root/'key'),'-out',str(root/'cert'),'-days','1','-subj','/CN=api.ipify.org'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(root/'cert',root/'key')
  proxy=http.server.ThreadingHTTPServer(('127.0.0.1',0),Proxy);proxy.tls=tls;proxy.ip='192.0.2.11';proxy.ipv6='2001:db8::11';proxy.hits=0
  target=CountingServer(('127.0.0.1',0),Destination);target.connections=0;target.requests=[]
  for s in [proxy,target]:threading.Thread(target=s.serve_forever,daemon=True).start()
  d=launch(profile,root/'gecko.log',purge_caches=True)
  try:
   d.set_script_timeout(35)
   d.execute_script("""Services.prefs.setBoolPref('browser.chrome.site_icons',false);Services.prefs.setBoolPref('browser.chrome.favicons',false);Services.prefs.setBoolPref('dom.security.https_only_mode',false);Services.prefs.setBoolPref('dom.security.https_first',false);Services.prefs.setIntPref('network.proxy.type',1);Services.prefs.setStringPref('network.proxy.ssl','127.0.0.1');Services.prefs.setIntPref('network.proxy.ssl_port',arguments[0]);Services.prefs.setStringPref('network.proxy.no_proxies_on','127.0.0.1,localhost');Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true);window.__m=ChromeUtils.importESModule('resource:///modules/CloakfoxIPConflicts.sys.mjs');const s=ChromeUtils.importESModule('moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs').ContextualIdentityService;window.__preflightId=s.create('Preflight test','circle','blue').userContextId;window.__m.recordIPAccess('192.0.2.11',99,'http://127.0.0.1/');Services.prefs.setBoolPref('cloakfox.ip_conflicts.enabled',true);Services.prefs.setStringPref('cloakfox.ip_conflicts.response','warning');gBrowser.selectedTab=gBrowser.addTrustedTab('http://127.0.0.1:'+arguments[1]+'/protected',{userContextId:window.__preflightId});""",proxy.server_port,target.server_port)
   WebDriverWait(d,12).until(lambda _:d.execute_script("return gBrowser.selectedBrowser.currentURI.spec.includes('ip-warning.html') || [...Services.wm.getEnumerator(null)].some(w=>w.document.documentURI.includes('ip-warning.html'));"))
   print(json.dumps({'connections_before_warning':target.connections,'requests_before_warning':target.requests}),flush=True)
   assert target.connections==0 and not target.requests,'Destination connected before IP decision'
   def warning_token():
    return d.execute_script("const w=[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html'));return w?new URL(w.document.documentURI).searchParams.get('token'):null;")
   def resolve(action):
    return d.execute_async_script("const done=arguments[arguments.length-1];window.__m.resolveIPWarning(arguments[0],arguments[1]).then(done,e=>done({error:String(e)}));",warning_token(),action)
   def stop_warning(during_recheck=False):
    token=warning_token()
    WebDriverWait(d,10).until(lambda _:d.execute_script("""
     const w=[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html'));
     return w?.document.getElementById('connection-notice')?.textContent.includes('paused before connecting');
    """))
    assert d.execute_script("""
     const w=[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html'));
     const stop=w.document.getElementById('stop');
     if (!stop?.getClientRects().length || stop.closest('details')) return false;
     if (arguments[0]) w.document.getElementById('recheck').click();
     if (stop.disabled) return false;
     stop.click();
     return true;
    """,during_recheck)
    WebDriverWait(d,10).until(lambda _:not warning_token() and d.execute_script("""
     return !window.__m.getIPWarning(arguments[0]) && !gBrowser.selectedBrowser.webProgress.isLoadingDocument;
    """,token))
   stop_warning(during_recheck=True)
   assert target.connections==0 and not target.requests,'Stop released the pending request'
   d.execute_script("""
    gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]),
      {triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
   """,f'http://127.0.0.1:{target.server_port}/protected')
   WebDriverWait(d,10).until(lambda _:warning_token())
   assert target.connections==0 and not target.requests,'Stop allowed a later visit'
   print('Stop during recheck: zero TCP accepts and the next visit still prompts',flush=True)
   assert resolve('once').get('continued')
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/protected' for r in target.requests))
   assert len([r for r in target.requests if r[1]=='/protected'])==1,target.requests
   d.switch_to.window(d.window_handles[-1]);d.set_context('content')
   WebDriverWait(d,10).until(lambda _:d.execute_script("return document.title==='Destination';"))
   d.execute_script("""
    const f=document.createElement('form');f.method='POST';f.action=arguments[0];
    document.body.append(f);f.submit();
   """,f'http://127.0.0.1:{target.server_port}/stopped-post')
   d.set_context('chrome');WebDriverWait(d,10).until(lambda _:warning_token())
   stop_warning()
   d.set_context('content')
   assert d.execute_script("return document.title==='Destination'"),'Stop replaced the current page'
   assert not any(r[1]=='/stopped-post' for r in target.requests),target.requests
   print('Stop cancelled the form submission and kept the original page',flush=True)
   d.execute_script("const f=document.createElement('form');f.method='POST';f.action=arguments[0];const i=document.createElement('input');i.name='payload';i.value='preserve = & + special';f.append(i);document.body.append(f);f.submit();",f'http://127.0.0.1:{target.server_port}/post')
   d.set_context('chrome');WebDriverWait(d,10).until(lambda _:warning_token())
   assert not any(r[1]=='/post' for r in target.requests),target.requests
   assert resolve('once').get('continued')
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/post' for r in target.requests))
   assert [r for r in target.requests if r[1]=='/post']==[('POST','/post','payload=preserve+%3D+%26+%2B+special')],target.requests
   assert not any(r[1]=='/stopped-post' for r in target.requests),target.requests
   print('GET and POST resume once with the original body',flush=True)
   # A changed route must recreate the native request without converting POST to GET.
   d.set_context('content')
   WebDriverWait(d,10).until(lambda _:d.execute_script("return document.body?.textContent.includes('POST received');"))
   d.execute_script("const f=document.createElement('form');f.method='POST';f.action=arguments[0];const i=document.createElement('input');i.name='payload';i.value='new-route';f.append(i);document.body.append(f);f.submit();",f'http://127.0.0.1:{target.server_port}/route-post')
   d.set_context('chrome');WebDriverWait(d,10).until(lambda _:warning_token())
   d.execute_script("Services.prefs.setStringPref('network.proxy.no_proxies_on','127.0.0.1,localhost,changed.test');")
   assert resolve('once').get('continued')
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/route-post' for r in target.requests))
   assert [r for r in target.requests if r[1]=='/route-post']==[('POST','/route-post','payload=new-route')],target.requests
   print('Changed-route native POST redirect preserved',flush=True)
   # Choosing hours releases the original POST and permits only the scoped site.
   d.set_context('content')
   WebDriverWait(d,10).until(lambda _:d.execute_script("return document.body?.textContent.includes('POST received');"))
   d.execute_script("const f=document.createElement('form');f.method='POST';f.action=arguments[0];const i=document.createElement('input');i.name='payload';i.value='timed-original';f.append(i);document.body.append(f);f.submit();",f'http://127.0.0.1:{target.server_port}/timed-post')
   d.set_context('chrome');WebDriverWait(d,10).until(lambda _:warning_token())
   assert not any(r[1]=='/timed-post' for r in target.requests)
   d.execute_script("const w=[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html'));w.document.querySelector('details').open=true;w.document.getElementById('allow-hours').value='0';w.document.getElementById('temporary').click();")
   assert warning_token() and not any(r[1]=='/timed-post' for r in target.requests),'Invalid duration released a request'
   d.execute_script("const w=[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html'));w.document.getElementById('allow-hours').value='2.5';w.document.getElementById('temporary').click();")
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/timed-post' for r in target.requests))
   assert [r for r in target.requests if r[1]=='/timed-post']==[('POST','/timed-post','payload=timed-original')]
   saved=d.execute_script("const rows=JSON.parse(Services.prefs.getStringPref('cloakfox.ip_conflicts.temporary_websites'));return {rows,remaining:rows[0].expires-Date.now(),id:window.__preflightId};")
   assert saved['rows'][0]['ucid']==saved['id'] and saved['rows'][0]['hostname']=='127.0.0.1' and 8990000<saved['remaining']<=9000000,saved
   d.execute_script("gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/timed-next')
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/timed-next' for r in target.requests))
   assert not warning_token()
   d.execute_script("const rows=JSON.parse(Services.prefs.getStringPref('cloakfox.ip_conflicts.temporary_websites'));rows[0].expires=Date.now()-1;Services.prefs.setStringPref('cloakfox.ip_conflicts.temporary_websites',JSON.stringify(rows));gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/timed-expired')
   WebDriverWait(d,10).until(lambda _:warning_token())
   assert not any(r[1]=='/timed-expired' for r in target.requests),'Expired allowance admitted a request'
   d.execute_script("[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html')).close();")
   print('Timed allowance: validated hours, original POST, scoped follow-up and expiry blocking',flush=True)
   # A failed lookup must not open a destination socket.
   before_unknown=target.connections
   proxy.fail_v4=True;proxy.fail_v6=True
   d.execute_script("window.__m.clearIPCheckCache();gBrowser.selectedTab.linkedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/unknown')
   WebDriverWait(d,12).until(lambda _:warning_token())
   assert not any(r[1]=='/unknown' for r in target.requests) and target.connections==before_unknown,target.requests
   warning=d.execute_script("return window.__m.getIPWarning(arguments[0]);",warning_token())
   assert not warning['ip'],warning
   d.execute_script("[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html')).close();")
   assert not any(r[1]=='/unknown' for r in target.requests)
   print('Failed lookup remains blocked and close cancels',flush=True)
   # Real tab lookup channels are excluded from the gate without exempting websites.
   proxy.fail_v4=False;proxy.fail_v6=False
   d.execute_script("window.__m.setIPCheckRoute('tab');window.__m.recordIPAccess('192.0.2.11',99,'http://127.0.0.1/');gBrowser.selectedTab.linkedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/tab-route')
   WebDriverWait(d,20).until(lambda _:warning_token())
   assert not any(r[1]=='/tab-route' for r in target.requests)
   assert resolve('once').get('continued')
   WebDriverWait(d,12).until(lambda _:any(r[1]=='/tab-route' for r in target.requests))
   print('Tab-route check has no recursive gate; target waits for approval',flush=True)
   # Clear results allow normal navigation with no warning.
   d.execute_script("window.__m.setIPCheckRoute('background');window.__m.clearIPHistory();window.__m.clearIPCheckCache();gBrowser.selectedTab.linkedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/clear')
   WebDriverWait(d,20).until(lambda _:any(r[1]=='/clear' for r in target.requests))
   assert not warning_token()
   print('Clear dual-family result resumes automatically',flush=True)
   # HTTPS destination: count raw TCP accepts before the TLS handshake as well.
   secure=CountingServer(('127.0.0.1',0),Destination);secure.connections=0;secure.requests=[];secure.tls_context=tls
   threading.Thread(target=secure.serve_forever,daemon=True).start()
   try:
    d.execute_script("window.__m.recordIPAccess('192.0.2.11',99,'http://127.0.0.1/');gBrowser.selectedTab.linkedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'https://127.0.0.1:{secure.server_port}/secure')
    WebDriverWait(d,20).until(lambda _:warning_token())
    assert secure.connections==0 and not secure.requests,'TLS destination connected before warning'
    assert resolve('once').get('continued')
    WebDriverWait(d,12).until(lambda _:any(r[1]=='/secure' for r in secure.requests))
    print('HTTPS: zero TCP accepts before approval',flush=True)
   finally:secure.shutdown()
   # A redirect to a protected different hostname is independently gated.
   redirected=CountingServer(('127.0.0.1',0),Destination);redirected.connections=0;redirected.requests=[]
   threading.Thread(target=redirected.serve_forever,daemon=True).start()
   try:
    target.redirect_url=f'http://localhost:{redirected.server_port}/redirect-target'
    d.execute_script("window.__m.setIPRules({mode:'selected',include:['localhost'],exclude:[]});window.__m.recordIPAccess('192.0.2.11',99,'http://localhost/');gBrowser.selectedTab.linkedBrowser.loadURI(Services.io.newURI(arguments[0]),{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});",f'http://127.0.0.1:{target.server_port}/redirect')
    WebDriverWait(d,20).until(lambda _:warning_token())
    assert redirected.connections==0 and not redirected.requests,'Redirect target contacted before approval'
    assert resolve('once').get('continued')
    WebDriverWait(d,12).until(lambda _:any(r[1]=='/redirect-target' for r in redirected.requests))
    print('Redirect target: zero TCP accepts before approval',flush=True)
   finally:redirected.shutdown()
   # Reuse the profile with checking already enabled at process startup.
   d.execute_script("window.__m.setIPRules({mode:'all',include:[],exclude:[]});window.__m.recordIPAccess('192.0.2.11',99,'http://127.0.0.1/');")
   d.quit();d=launch(profile,root/'restart.log',purge_caches=True);d.set_script_timeout(35)
   assert d.execute_script("return Services.prefs.getBoolPref('cloakfox.ip_conflicts.enabled');")
   d.execute_script("Cc['@mozilla.org/security/certoverride;1'].getService(Ci.nsICertOverrideService).setDisableAllSecurityChecksAndLetAttackersInterceptMyData(true);window.__m=ChromeUtils.importESModule('resource:///modules/CloakfoxIPConflicts.sys.mjs');")
   before_restart=target.connections
   d.execute_script("gBrowser.selectedTab=gBrowser.addTrustedTab(arguments[0],{userContextId:arguments[1]});",f'http://127.0.0.1:{target.server_port}/restart',warning['id'])
   WebDriverWait(d,15).until(lambda _:warning_token())
   assert target.connections==before_restart and not any(r[1]=='/restart' for r in target.requests)
   d.execute_script("[...Services.wm.getEnumerator(null)].find(w=>w.document.documentURI.includes('ip-warning.html')).close();")
   print('Reused profile: checking already enabled holds the first navigation after restart',flush=True)
   d.execute_script("window.__m.allowIPWebsiteForHours(arguments[0],arguments[1],1);",warning['id'],f'http://127.0.0.1:{target.server_port}/timed-restart')
   d.quit();d=launch(profile,root/'timed-restart.log',purge_caches=True)
   d.execute_script("window.__m=ChromeUtils.importESModule('resource:///modules/CloakfoxIPConflicts.sys.mjs');gBrowser.selectedTab=gBrowser.addTrustedTab(arguments[0],{userContextId:arguments[1]});",f'http://127.0.0.1:{target.server_port}/timed-restart',warning['id'])
   WebDriverWait(d,10).until(lambda _:any(r[1]=='/timed-restart' for r in target.requests))
   assert not warning_token()
   print('Timed allowance persists across a real browser restart',flush=True)

  except Exception:
   d.set_context('chrome')
   print({'target_connections':target.connections,'requests':target.requests,'proxy_hits':proxy.hits,'state':d.execute_script("return {uri:gBrowser.currentURI.spec,windows:[...Services.wm.getEnumerator(null)].map(w=>w.document.documentURI),results:window.__m.ipConflictResults(),errors:Services.console.getMessageArray().map(m=>m.message).filter(m=>/IPGATE|IPPreflight|IPConflicts|defaultBranch|suspend|openDialog/.test(m)).slice(-15)};")},flush=True);raise
  finally:d.quit();proxy.shutdown();target.shutdown()

if __name__=='__main__':main()
