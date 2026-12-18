"""Bulk-delete during multi-window restore, using only a disposable profile."""
import json
import tempfile
from pathlib import Path

from probe_daily_defaults import launch

IMPORTS = """
const {SessionStore}=ChromeUtils.importESModule('moz-src:///browser/components/sessionstore/SessionStore.sys.mjs');
const {ContextualIdentityService:cis}=ChromeUtils.importESModule('moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs');
"""


def main():
    with tempfile.TemporaryDirectory(prefix='cloakfox-forget-restore-') as temp:
        root = Path(temp)
        profile = root / 'profile'
        profile.mkdir()
        addon = root / 'addon'
        addon.mkdir()
        (addon / 'manifest.json').write_text(json.dumps({
            'manifest_version': 2, 'name': 'Container fixture', 'version': '1.0',
            'browser_specific_settings': {'gecko': {'id': '@testpilot-containers'}},
            'permissions': ['proxy', 'storage', 'contextualIdentities'],
            'background': {'scripts': ['background.js']},
        }))
        (addon / 'background.js').write_text('')
        driver = launch(profile, root / 'gecko.log', purge_caches=True)
        try:
            driver.install_addon(str(addon), temporary=True)
            driver.set_script_timeout(45)
            result = driver.execute_async_script(IMPORTS + """
              const done=arguments[arguments.length-1];
              const bulk=ChromeUtils.importESModule('resource:///modules/CloakfoxContainerBulk.sys.mjs');
              const [a,b,other]=['A','B','Control'].map(name=>cis.create(name,'circle','blue').userContextId);
              const tab=userContextId=>({userContextId,entries:[{url:'about:robots'}],index:1});
              const state={windows:[
                {tabs:[{entries:[{url:'about:cloakfox'}],index:1}],selected:1},
                {tabs:[tab(a),tab(other),tab(b)],selected:1},
                {tabs:[tab(b)],selected:1},
                {tabs:[tab(other)],selected:1}
              ],selectedWindow:1};
              Services.prefs.setIntPref('browser.startup.page',3);
              const restored=new Promise(resolve=>{
                const observer=()=>{Services.obs.removeObserver(observer,'sessionstore-browser-state-restored');resolve();};
                Services.obs.addObserver(observer,'sessionstore-browser-state-restored');
              });
              SessionStore.setBrowserState(JSON.stringify(state));
              const deletion=bulk.deleteBulkContainers(bulk.prepareBulkDelete([a,b]));
              let busy=false;
              try{SessionStore.assertContainerForgetReady()}catch(error){busy=error.message.includes('session restore')}
              const queued=JSON.parse(SessionStore.getBrowserState()).windows.flatMap(win=>win.tabs.map(t=>t.userContextId));
              Promise.all([deletion,restored]).then(([result])=>{
                const tabs=[...Services.wm.getEnumerator('navigator:browser')].flatMap(win=>Array.from(win.gBrowser.tabs));
                done({busy,queued,a,b,other,result,live:tabs.map(t=>Number(t.getAttribute('usercontextid')||0))});
              }).catch(error=>done({error:String(error)}));
            """)
            print(result)
            assert result['busy'] and len(result['result']['deleted']) == 2, result
            for key in ['queued', 'live']:
                assert not {result['a'], result['b']}.intersection(result[key]), result
                assert result[key].count(result['other']) == 2, result
        finally:
            driver.quit()
        driver = launch(profile, root / 'restart.log', purge_caches=True)
        try:
            driver.execute_script(IMPORTS + """
              if (SessionStore.canRestoreLastSession) SessionStore.restoreLastSession();
            """)
            from selenium.webdriver.support.ui import WebDriverWait
            WebDriverWait(driver, 10).until(lambda _: driver.execute_script(IMPORTS + """
              return JSON.parse(SessionStore.getBrowserState()).windows.flatMap(w=>w.tabs)
                .filter(t=>t.userContextId===arguments[0]).length >= 2;
            """, result['other']))
            check = driver.execute_script(IMPORTS + """
              const state=JSON.parse(SessionStore.getBrowserState());
              return {ids:cis.getPublicIdentities().map(i=>i.userContextId),
                      tabs:state.windows.flatMap(w=>w.tabs.map(t=>t.userContextId))};
            """)
            print(check)
            assert not {result['a'], result['b']}.intersection(check['ids'] + check['tabs'])
            assert result['other'] in check['ids'] and check['tabs'].count(result['other']) == 2
        finally:
            driver.quit()
        print('PASS: selected containers excluded immediately and after restart')


if __name__ == '__main__':
    main()
