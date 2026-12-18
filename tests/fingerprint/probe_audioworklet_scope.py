"""Actual temporary-container/private-session worklet keys, local synthetic audio."""
import hashlib
import json
import os
import struct
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from selenium.webdriver.support.ui import WebDriverWait

from probe_audioworklet_calibration import Handler, SCRIPT
from probe_container_workflows import chrome, async_chrome, open_site, switch_content, content_handles, wait_new_site
from probe_daily_defaults import launch


def main():
    out=Path(os.environ.get('REPORT_DIR','/tmp/cloakfox-worklet-scope'))
    out.mkdir(parents=True,exist_ok=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    records={}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-worklet-scope-') as tmp:
            d=launch(Path(tmp),out/'gecko.log')
            d.set_script_timeout(30)
            try:
                chrome(d,"Services.prefs.setBoolPref('cloakfox.enabled',true);Services.prefs.setBoolPref('privacy.userContext.enabled',true);Services.prefs.setBoolPref('dom.security.https_only_mode',false);Services.prefs.setBoolPref('dom.security.https_only_mode_pbm',false);")
                ids=async_chrome(d,"const w=Services.wm.getMostRecentWindow('navigator:browser');return [await api.createTemporaryContainer(w),await api.createTemporaryContainer(w)];")
                personas=chrome(d,"""
const {refreshContainerConfig}=ChromeUtils.importESModule('resource:///modules/CloakfoxSeedSync.sys.mjs');
return arguments[0].map((id,i)=>{
 const prefix='cloakfox.container.'+id+'.';
 Services.prefs.setStringPref(prefix+'persona_os',i?'macos':'windows');
 Services.prefs.setStringPref(prefix+'persona_hardware',i?'apple':'nvidia');refreshContainerConfig(id);
 const cfg=JSON.parse(Services.prefs.getStringPref('cloakfox.s.cloak_cfg_'+id));
 return [cfg['navigator.platform'],cfg['navigator.userAgent']];
});""",ids)
                assert personas[0]!=personas[1]
                normal_handles={}
                def sample(label,owner,private=False,host='127.0.0.1'):
                    url=f'http://{host}:{server.server_port}/?label={label}'
                    if private:
                        before=content_handles(d)
                        async_chrome(d,"""
let w=[...Services.wm.getEnumerator('navigator:browser')].find(w=>w.PrivateBrowsingUtils.isWindowPrivate(w));
if(!w){const loaded=new Promise(resolve=>Services.obs.addObserver(function obs(w){Services.obs.removeObserver(obs,'browser-delayed-startup-finished');resolve(w)},'browser-delayed-startup-finished'));Services.wm.getMostRecentWindow('navigator:browser').OpenBrowserWindow({private:true});w=await loaded;}
w.gBrowser.selectedTab=w.gBrowser.addTab(arguments[0],{userContextId:arguments[1],triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});return true;
""",url,owner)
                        handle=wait_new_site(d,url,before)[0]
                    else:
                        before=content_handles(d)
                        chrome(d,"""const w=[...Services.wm.getEnumerator('navigator:browser')].find(w=>!w.PrivateBrowsingUtils.isWindowPrivate(w));
w.gBrowser.selectedTab=w.gBrowser.addTab(arguments[0],{userContextId:arguments[1],triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});""",url,owner)
                        handle=wait_new_site(d,url,before)[0]
                        normal_handles[label]=handle
                    switch_content(d,handle)
                    value=d.execute_async_script(SCRIPT)
                    assert 'error' not in value,value
                    assert value['signal']==value['repeat']
                    digest=hashlib.sha256(struct.pack('<'+str(len(value['signal']))+'f',*value['signal'])).hexdigest()
                    scope=chrome(d,"""for(const w of Services.wm.getEnumerator('navigator:browser'))for(const t of w.gBrowser.tabs)if(t.linkedBrowser.currentURI.spec===arguments[0])return t.linkedBrowser.browsingContext.originAttributes;return null;""",url)
                    assert scope['userContextId']==owner and scope['privateBrowsingId']==int(private),scope
                    records[label]={'hash':digest,'owner':owner,'private':private}
                    return digest
                a=sample('normal-a',ids[0]);b=sample('normal-b',ids[1]);assert a!=b
                assert sample('normal-other-site',ids[0],host='localhost')!=a
                pa=sample('private-a',ids[0],True);pb=sample('private-b',ids[1],True)
                assert pa!=a and pb!=b and pa!=pb
                assert sample('private-a-repeat',ids[0],True)==pa
                switch_content(d,normal_handles['normal-a'])
                async_chrome(d,"""
const exited=new Promise(resolve=>Services.obs.addObserver(function obs(){Services.obs.removeObserver(obs,'last-pb-context-exited');resolve(true)},'last-pb-context-exited'));
for(const w of [...Services.wm.getEnumerator('navigator:browser')])if(w.PrivateBrowsingUtils.isWindowPrivate(w))w.close();
return await exited;""")
                assert sample('private-a-new-session',ids[0],True)!=pa
                assert sample('normal-a-after-private',ids[0])==a
                report={'runtime':chrome(d,'return {version:Services.appinfo.version,buildID:Services.appinfo.appBuildID};'),'temporaryContainers':ids,'differentPersonas':True,'actualOriginAttributesVerified':True,'allChecksPassed':True,'records':records}
                (out/'result.json').write_text(json.dumps(report,indent=2)+'\n')
            finally:
                d.quit()
    finally:
        server.shutdown();server.server_close()
    print('PASS: real worklet container/site/private separation, stable repeats and private-session rotation')


if __name__=='__main__':main()
