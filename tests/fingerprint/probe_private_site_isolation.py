"""Local normal/private seed separation, real OA containers and PB lifetime.

Uses a disposable profile of CLOAKFOX_BIN; no Castle or other public endpoint.
Normal and private pages retain the configured persona and privacy policy.
"""
import http.server
import json
import os
import tempfile
import threading
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait
from probe_daily_defaults import launch
from probe_container_workflows import chrome, async_chrome, open_site, switch_content, content_handles, wait_new_site
from probe_site_isolation import Handler as SiteHandler, COLLECT

VECTORS = ('canvas', 'math', 'font', 'audio')

class Handler(SiteHandler):
    def do_GET(self):
        if self.path == '/nested.js':
            source = COLLECT + "collect().then(main=>{const w=new Worker('/worker.js');w.onmessage=e=>{postMessage({main,nested:e.data});w.terminate()};w.onerror=e=>postMessage({error:String(e.message)})});"
        elif self.path == '/shared.js':
            source = COLLECT + "onconnect=e=>{const p=e.ports[0];collect().then(value=>p.postMessage(value));};"
        else:
            return super().do_GET()
        body=source.encode();self.send_response(200);self.send_header('Content-Type','text/javascript')
        self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)



def run():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    records = {}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-private-sites-') as temp:
            root = Path(temp)
            profile = root / 'profile'
            profile.mkdir()
            prefs = {'cloakfox.enabled': True, 'privacy.userContext.enabled': True,
                     'network.dns.localDomains': 'one.test,two.test,tracker.test',
                     'dom.security.https_only_mode': False, 'dom.security.https_only_mode_pbm': False,
                     'network.trr.mode': 5}
            (profile / 'user.js').write_text(''.join(f'user_pref({json.dumps(k)}, {json.dumps(v)});\n' for k,v in prefs.items()))
            driver = launch(profile, root / 'gecko.log')
            driver.set_script_timeout(45)
            try:
                assert chrome(driver, 'return Services.prefs.getBoolPref("cloakfox.enabled");')
                runtime = chrome(driver, 'return {version:Services.appinfo.version,buildID:Services.appinfo.appBuildID};')
                ids = async_chrome(driver, """
const win=Services.wm.getMostRecentWindow('navigator:browser');
return [await api.createTemporaryContainer(win), await api.createTemporaryContainer(win)];
""")
                assert chrome(driver, 'return arguments[0].every(id=>api.getTemporaryContainers().includes(id));', ids)
                personas = chrome(driver, """
const {refreshContainerConfig}=ChromeUtils.importESModule('resource:///modules/CloakfoxSeedSync.sys.mjs');
const choices=[['windows','nvidia'],['macos','apple']];
return arguments[0].map((id,index)=>{
 const prefix='cloakfox.container.'+id+'.';
 Services.prefs.setStringPref(prefix+'persona_os',choices[index][0]);
 Services.prefs.setStringPref(prefix+'persona_hardware',choices[index][1]);
 refreshContainerConfig(id);
 const cfg=JSON.parse(Services.prefs.getStringPref('cloakfox.s.cloak_cfg_'+id));
 return {platform:cfg['navigator.platform'],ua:cfg['navigator.userAgent'],source:Services.prefs.getStringPref(prefix+'persona_source')};
});
""", ids)
                assert personas[0]['platform'] != personas[1]['platform'] and personas[0]['ua'] != personas[1]['ua'], personas
                assert chrome(driver, '''const cfg=arguments[0].map(id=>JSON.parse(Services.prefs.getStringPref('cloakfox.s.cloak_cfg_'+id)));
return cfg.every(c=>typeof c['fingerprint:secret']==='string') && cfg[0]['fingerprint:secret']!==cfg[1]['fingerprint:secret'];''', ids)
                normal = {}
                storage = {}
                def sample(label, container, private=False, host='one.test'):
                    url = f'http://{host}:{server.server_port}/?sample={label}'
                    if private:
                        before = content_handles(driver)
                        async_chrome(driver, '''
let win = [...Services.wm.getEnumerator('navigator:browser')].find(w => w.PrivateBrowsingUtils.isWindowPrivate(w));
if (!win) {
 const loaded = new Promise(resolve => Services.obs.addObserver(function obs(w) {
  Services.obs.removeObserver(obs, 'browser-delayed-startup-finished'); resolve(w);
 }, 'browser-delayed-startup-finished'));
 Services.wm.getMostRecentWindow('navigator:browser').OpenBrowserWindow({private:true});
 win = await loaded;
}
win.gBrowser.selectedTab = win.gBrowser.addTab(arguments[0], {userContextId:arguments[1], triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
return true;
''', url, container)
                        handle = wait_new_site(driver, url, before)[0]
                    else:
                        handle, actual = open_site(driver, url, container)
                        assert actual == container
                        normal[label] = handle
                    switch_content(driver, handle)
                    result = driver.execute_async_script('const done=arguments[arguments.length-1]; siteProbe.then(done,e=>done({error:String(e)}));')
                    assert 'error' not in result, result
                    storage[label] = driver.execute_script('''
const before={local:localStorage.getItem('privateProbe'),cookie:document.cookie};
if(!before.local)localStorage.setItem('privateProbe',arguments[0]);
if(!before.cookie)document.cookie='privateProbe='+arguments[0]+'; SameSite=Lax';
return before;''', label)
                    assert driver.execute_script('return typeof document.cookieJarSettings === "undefined";'), 'private root container exposed to web content'
                    scope = chrome(driver, '''for (const w of Services.wm.getEnumerator('navigator:browser')) for (const t of w.gBrowser.tabs) {
if (t.linkedBrowser.currentURI.spec === arguments[0]) return t.linkedBrowser.browsingContext.originAttributes;
} return null;''', url)
                    assert scope['userContextId'] == container and scope['privateBrowsingId'] == int(private), scope
                    switch_content(driver, handle)
                    records[label] = result
                    for key in ('canvas', 'math', 'font'):
                        assert result['main'][key] == result['worker'][key], f'{label}: window/worker {key}'
                    return result

                n0 = sample('normal-default', 0)
                n1 = sample('normal-a', ids[0])
                n2 = sample('normal-b', ids[1])
                p0 = sample('private-default', 0, True)
                p1 = sample('private-a', ids[0], True)
                p2 = sample('private-b', ids[1], True)
                # The complete worker tree and a tracker iframe must inherit
                # the publisher's private boundary, not a normal-container root.
                switch_content(driver, normal['normal-a'])
                def worker_tree():
                    return driver.execute_async_script('''const done=arguments[arguments.length-1];
const w=new Worker('/nested.js');w.onmessage=e=>{w.terminate();done(e.data)};w.onerror=e=>done({error:e.message});''')
                def shared_worker():
                    return driver.execute_async_script('''const done=arguments[arguments.length-1];
const w=new SharedWorker('/shared.js','private-scope-probe');w.port.onmessage=e=>{w.port.close();done(e.data)};w.onerror=e=>done({error:e.message});w.port.start();''')
                normal_shared=shared_worker()
                assert normal_shared==n1['worker'], normal_shared
                normal_tree=worker_tree()
                assert normal_tree['main']==n1['worker'] and normal_tree['nested']==n1['worker']
                # Sample returns to the selected PB document after its chrome check.
                sample('private-a-again', ids[0], True)
                private_shared=shared_worker()
                assert private_shared==p1['worker'], private_shared
                private_tree=worker_tree()
                assert private_tree['main']==p1['worker'] and private_tree['nested']==p1['worker']
                frame=driver.execute_async_script('''const done=arguments[arguments.length-1];
const f=document.createElement('iframe');const receive=e=>{if(e.source===f.contentWindow&&e.data.siteProbe){removeEventListener('message',receive);done(e.data.siteProbe)}};
addEventListener('message',receive);f.src=arguments[0];document.body.append(f);''',f'http://tracker.test:{server.server_port}/frame')
                assert frame==p1, 'private frame escaped publisher/container scope'
                pre = sample('private-default-reload', 0, True)
                driver.refresh()
                refreshed=driver.execute_async_script('siteProbe.then(arguments[arguments.length-1]);')
                assert refreshed==pre, 'private reload changed fingerprint'
                other = sample('private-other-site', 0, True, 'two.test')
                checks = {}
                for label, a, b in [('normal-containers',n1,n2), ('normal-private-default',n0,p0),
                                    ('normal-private-a',n1,p1), ('normal-private-b',n2,p2), ('private-containers',p1,p2),
                                    ('private-cross-site',p0,other)]:
                    checks[label] = {key:a['main'][key] != b['main'][key] for key in VECTORS}
                checks['private-stability'] = p0 == pre
                checks['private-reload'] = refreshed == pre
                checks['nested-workers'] = True
                checks['shared-workers'] = True
                checks['private-tracker-frame'] = True
                checks['first-visit-storage-isolated'] = all(storage[label]=={'local':None,'cookie':''} for label in ('normal-default','normal-a','normal-b','private-default','private-a','private-b'))
                checks['same-private-owner-storage-retained'] = storage['private-default-reload']['local']=='private-default'
                print(json.dumps({'phase':'before-private-exit','checks':checks}), flush=True)
                switch_content(driver, normal['normal-default'])
                # Close *all* disposable private windows and wait for Gecko's
                # actual lifetime notification before reopening the same owner.
                async_chrome(driver, '''
const exited = new Promise(resolve => Services.obs.addObserver(function obs() {
 Services.obs.removeObserver(obs, 'last-pb-context-exited'); resolve(true);
}, 'last-pb-context-exited'));
for (const w of [...Services.wm.getEnumerator('navigator:browser')]) if (w.PrivateBrowsingUtils.isWindowPrivate(w)) w.close();
return await exited;
''')
                pn = sample('private-new-session', 0, True)
                pn1 = sample('private-a-new-session', ids[0], True)
                pn2 = sample('private-b-new-session', ids[1], True)
                checks['temporary-a-private-session-rotation'] = {key:p1['main'][key] != pn1['main'][key] for key in VECTORS}
                checks['temporary-b-private-session-rotation'] = {key:p2['main'][key] != pn2['main'][key] for key in VECTORS}
                checks['private-session-rotation'] = {key:p0['main'][key] != pn['main'][key] for key in VECTORS}
                switch_content(driver, normal['normal-default'])
                driver.refresh()
                again = driver.execute_async_script('siteProbe.then(arguments[arguments.length-1]);')
                checks['normal-unchanged'] = n0 == again
                checks['private-storage-cleared'] = storage['private-new-session']=={'local':None,'cookie':''}
                assert driver.execute_script('return localStorage.getItem("privateProbe");') == 'normal-default'
                checks['normal-storage-preserved'] = True
                report = {'binary':os.environ['CLOAKFOX_BIN'], 'runtime':runtime, 'temporaryContainers':ids, 'personaPlatforms':[p['platform'] for p in personas], 'actualOriginAttributesVerified':True, 'privateContainersOpenedThroughPrivilegedTestAPI':True, 'checks':checks}
                target = os.environ.get('PRIVATE_REPORT')
                if target: Path(target).write_text(json.dumps(report, indent=2) + '\n')
                print(json.dumps(report, indent=2))
                for label, values in checks.items():
                    assert all(values.values()) if isinstance(values,dict) else values, f'{label}: {values}'
            finally:
                driver.quit()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == '__main__':
    run()
