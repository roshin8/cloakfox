"""Check profile-wide window sizing on a loopback site in a disposable profile."""
import os
import tempfile
import threading
from pathlib import Path

from selenium.webdriver.support.ui import Select, WebDriverWait

from probe_daily_defaults import launch
from probe_letterboxing import Page, READ, ThreadingHTTPServer


def exercise(profile, url):
    d = launch(profile, profile.parent / "modes.log", purge_caches=True)
    wait = WebDriverWait(d, 8, poll_frequency=0.1)
    try:
        def chrome(script, *args):
            d.set_context("chrome")
            try:
                return d.execute_script(script, *args)
            finally:
                d.set_context("content")

        def mode():
            return chrome("return ChromeUtils.importESModule('resource://gre/modules/RFPHelper.sys.mjs').getWindowMode()")

        def geometry():
            return chrome("""
                const b = gBrowser.selectedBrowser;
                const rect = el => {
                  const r = el.getBoundingClientRect();
                  return [r.left, r.top, r.width, r.height];
                };
                return {page:rect(b), stack:rect(b.parentElement), outer:[outerWidth,outerHeight],
                        normal:windowState === STATE_NORMAL, state:windowState};
            """)

        def settle():
            d.execute_async_script("const done=arguments[0]; setTimeout(done, 800)")

        def assert_layout(label, fitted, screen):
            settle()
            g = geometry()
            print(label, g, flush=True)
            data = d.execute_script(READ)
            assert data["screen"] == screen and data["deviceMedia"] and data["media"], data
            assert data["inner"] == data["client"] == data["visual"] == g["page"][2:], data
            assert (g["page"] == g["stack"]) == fitted, g
            return g

        def configure(owner, width, height):
            chrome("""
                const [owner,w,h]=arguments;
                const key="cloakfox.s.cloak_cfg_"+owner;
                const cfg=JSON.parse(Services.prefs.getStringPref(key,"{}"));
                Object.assign(cfg, {"screen.width":w,"screen.height":h,
                  "screen.availWidth":w,"screen.availHeight":h,
                  "window.outerWidth":w,"window.outerHeight":h,
                  "window.innerWidth":w,"window.innerHeight":h});
                Services.prefs.setStringPref(key,JSON.stringify(cfg));
            """, owner, width, height)

        def choose(value):
            previous = d.current_window_handle
            d.switch_to.new_window("tab")
            d.get("about:cloakfox#sec-display")
            control = wait.until(lambda driver: driver.find_element("id", "cfx-window-mode"))
            d.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", control)
            wait.until(lambda _: control.is_displayed() and control.is_enabled())
            assert control.get_property("value") == mode()
            assert d.find_element("css selector", "#sec-display .field-name code").text == "cloakfox.display.window_mode"
            Select(control).select_by_value(value)
            wait.until(lambda _: mode() == value)
            assert d.find_element("id", "cfx-window-mode-status").text
            if os.environ.get("CLOAKFOX_PROBE_SCREENSHOT") and value == "balanced":
                d.save_screenshot(os.environ["CLOAKFOX_PROBE_SCREENSHOT"])
            d.close()
            d.switch_to.window(previous)

        assert mode() == "balanced"
        for old, expected in [(True, "fill"), (False, "strict")]:
            chrome("Services.prefs.setBoolPref('cloakfox.display.fill_window',arguments[0])", old)
            assert mode() == expected
        chrome("Services.prefs.clearUserPref('cloakfox.display.fill_window')")
        assert mode() == "balanced"
        large, small = [2560, 1440], [1120, 675]
        configure(0, *large)
        configure(1, *small)
        d.set_window_size(1465, 982)
        original = d.current_window_handle
        d.get(url)
        balanced = assert_layout("Balanced", True, large)
        assert balanced["page"][2] == 1400 and balanced["page"][3] % 100 == 0
        chrome("""
          const tab = gBrowser.addTab(arguments[0], {
            userContextId:1, triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()
          });
          gBrowser.selectedTab = tab;
        """, url)
        other = wait.until(lambda driver: next((h for h in driver.window_handles if h != original), None))
        d.switch_to.window(other)
        wait.until(lambda driver: driver.current_url == url)
        assert assert_layout("Narrow tab", True, small)["page"][2:] == [1000, 600]
        d.switch_to.window(original)
        assert assert_layout("Original tab", True, large)["outer"] == balanced["outer"]
        choose("strict")
        d.set_window_size(1465, 982)
        strict = assert_layout("Strict", False, large)
        assert strict["outer"] == [1465, 982]
        assert strict["page"][2:] == balanced["page"][2:]
        choose("fill")
        assert assert_layout("Fill", True, large)["outer"] == strict["outer"]
        choose("balanced")
        assert assert_layout("Balanced again", True, large)["outer"] == balanced["outer"]
        d.maximize_window()
        maximized = geometry()
        settle()
        after = geometry()
        assert not after["normal"] and after["outer"] == maximized["outer"], after
        assert after["page"][2] % 200 == 0 and after["page"][3] % 100 == 0, after
        d.set_window_size(1283, 901)
        changed = assert_layout("Manual resize", True, large)
        assert changed["normal"] and changed["page"][2] == 1200
        d.set_window_size(1296, 940)
        assert assert_layout("Same size bucket", True, large)["outer"] == changed["outer"]
        choose("fill")
        chrome("Services.prefs.setBoolPref('cloakfox.display.fill_window',false)")
        assert mode() == "fill"
    finally:
        d.quit()
    d = launch(profile, profile.parent / "restart.log", purge_caches=True)
    try:
        assert mode() == "fill"
        d.get(url)
        assert_layout("Restored fill", True, large)
    finally:
        d.quit()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), Page) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with tempfile.TemporaryDirectory(prefix="cloakfox-modes-") as temp:
                profile = Path(temp) / "profile"
                profile.mkdir()
                exercise(profile, f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()
    print("PASS window modes, tab switches, maximize, compatibility and persistence")


if __name__ == "__main__":
    main()
