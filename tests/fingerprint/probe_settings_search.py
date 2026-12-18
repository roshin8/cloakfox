"""Search real settings, including collapsed overrides and inactive device tabs.

Uses a disposable profile; CLOAKFOX_BIN must point at a test app with current UI.
"""
import json
import os
import tempfile
from pathlib import Path

from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait

from probe_daily_defaults import launch


def main():
    with tempfile.TemporaryDirectory(prefix="cloakfox-search-profile-") as temp:
        profile = Path(temp) / "profile"
        profile.mkdir()
        driver = launch(profile, Path(temp) / "gecko.log", purge_caches=True)
        try:
            driver.set_context("content")
            driver.get("about:cloakfox")
            wait = WebDriverWait(driver, 15)
            wait.until(lambda d: d.find_elements("id", "cfx-settings-search"))
            wait.until(lambda d: d.find_elements("id", "cfx-device-panel-microphone"))
            search = driver.find_element("id", "cfx-settings-search")
            assert search.is_displayed(), "Settings search must be visible"
            assert driver.execute_script("return document.querySelector('label[for=cfx-settings-search]').textContent")

            def query(value):
                driver.execute_script("const s=document.getElementById('cfx-settings-search');s.value=arguments[0];s.dispatchEvent(new Event('input'));", value)

            def category(name):
                driver.execute_script("document.querySelector('.settings-sidebar nav a[data-category='+arguments[0]+']').click()", name)

            query("navigator.userAgent")
            assert driver.find_element("id", "cfx-category-title").is_displayed(), "Search heading remains visible from identity category"
            category("region")
            driver.execute_script("document.getElementById('cfx-region-locale').value='fr-CA'")
            original_hash = driver.execute_script("return location.hash")
            # Cross-category labels and descriptions both participate in search.
            query("saved proxies")
            assert driver.find_element("id", "cfx-proxy-manager").is_displayed()
            assert not driver.find_element("id", "sec-identity").is_displayed()
            assert "1 section" in driver.find_element("id", "cfx-settings-search-status").text
            query("Listing devices does not start capture")
            assert driver.find_element("id", "cfx-speaker-configuration").is_displayed()
            query("zzzz-no-setting")
            assert driver.find_element("css selector", ".settings-empty").is_displayed()
            assert "0 sections" in driver.find_element("id", "cfx-settings-search-status").text
            query('<img src=x onerror="window.searchInjected=true">')
            assert not driver.execute_script("return !!window.searchInjected || !!document.querySelector('.category-header img')")
            driver.find_element("id", "cfx-settings-search-clear").click()
            assert driver.find_element("id", "cfx-region-settings").is_displayed()
            assert driver.find_element("id", "cfx-region-locale").get_attribute("value") == "fr-CA"
            assert driver.execute_script("return location.hash") == original_hash

            category("media")
            driver.execute_script("document.querySelector('[data-panel=sec-media]').click(); document.querySelector('#grp-media .advanced-fields').open=false")
            query("Fallback microphone labels")
            assert driver.find_element("id", "cfx-microphone-website-label").is_displayed(), "Search must reveal matching inactive device panel and nested disclosure"
            assert not driver.find_element("css selector", ".media-device-tabs").is_displayed()
            search.send_keys(Keys.ESCAPE)
            assert driver.execute_script("return !document.querySelector('#grp-media .advanced-fields').open")
            assert driver.execute_script("return document.getElementById('grp-media').dataset.mediaDeviceTab") == "camera"
            assert driver.execute_script("return document.querySelector('[data-panel=sec-media]').getAttribute('aria-selected')") == "true"
            assert driver.execute_script("return document.getElementById('cfx-settings-search').value") == ""
            driver.execute_script("document.querySelector('#grp-navigator .advanced-fields').open=false")
            query("navigator.userAgent")
            assert driver.execute_script("return document.querySelector('#grp-navigator .advanced-fields').open")
            assert driver.find_element("css selector", '#grp-navigator .k[title="navigator.userAgent"]').is_displayed()
            query("Mask additional GPU image readbacks")
            assert driver.find_element("id", "sec-hardening").is_displayed()
            driver.find_element("id", "cfx-settings-search-clear").click()
            assert driver.find_element("id", "sec-media").is_displayed()
            assert driver.execute_script("return !document.querySelector('#grp-navigator .advanced-fields').open")
            query("saved proxies")
            driver.execute_script("location.hash='cfx-microphone-website-label'")
            wait.until(lambda d: d.find_element("id", "cfx-microphone-website-label").is_displayed())
            assert driver.execute_script("return document.getElementById('cfx-settings-search').value") == ""
            # All-controls mode also returns disclosures to their prior state.
            driver.execute_script("const s=document.getElementById('cfx-layout');s.value='grouped';s.dispatchEvent(new Event('change'));document.getElementById('cfx-proxy-manager').closest('.settings-group').open=false")
            query("saved proxies")
            assert driver.find_element("id", "cfx-proxy-manager").is_displayed()
            driver.find_element("id", "cfx-settings-search-clear").click()
            assert driver.execute_script("return !document.getElementById('cfx-proxy-manager').closest('.settings-group').open")
            driver.execute_script("document.body.tabIndex=-1;document.body.focus()")
            modifier = Keys.COMMAND if os.uname().sysname == "Darwin" else Keys.CONTROL
            driver.find_element("tag name", "body").send_keys(modifier, "k")
            wait.until(lambda d: d.execute_script("return document.activeElement.id") == "cfx-settings-search")
            for width in (1280, 848, 600):
                driver.set_window_size(width, 1000)
                assert search.is_displayed()
                assert driver.execute_script("return document.documentElement.scrollWidth <= innerWidth"), width
            report = Path(os.environ.get("REPORT_DIR", "/tmp/cloakfox-settings-search-check"))
            report.mkdir(parents=True, exist_ok=True)
            driver.set_window_size(1280, 1000)
            query("Fallback microphone labels")
            driver.save_screenshot(str(report / "search.png"))
            driver.refresh()
            wait.until(lambda d: d.find_elements("id", "cfx-settings-search-status"))
            assert driver.find_element("id", "cfx-settings-search").is_displayed()
            query("Fallback microphone labels")
            assert driver.find_element("id", "cfx-microphone-website-label").is_displayed()
            print(json.dumps({"ok": True, "visibleSearch": True, "crossCategory": True,
                              "deviceTabs": True, "disclosuresRestored": True, "draftRetained": True,
                              "clearEscape": True, "literalQuery": True, "responsiveWidths": [1280, 848, 600]}))
        finally:
            driver.quit()


if __name__ == "__main__":
    main()
