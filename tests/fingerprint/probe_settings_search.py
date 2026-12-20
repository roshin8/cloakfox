"""Search real settings, including collapsed overrides and inactive device tabs.

Uses a disposable profile; CLOAKFOX_BIN must point at a test app with current UI.
"""
import json
import os
import tempfile
from pathlib import Path

from selenium.webdriver.common.action_chains import ActionChains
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
            query("document:lastModified:hidden")
            picker = driver.find_element("css selector", '#grp-hidden [data-key="document:lastModified:hidden"]')
            assert picker.is_displayed() and picker.get_property("value") == "auto"
            assert driver.execute_script("return arguments[0].selectedOptions[0].text", picker) == "Default (Off)"
            assert driver.execute_script("""
              const rows = [...document.querySelectorAll(".field-row")];
              return rows.length === 55 && rows.every(row => {
                const label = row.querySelector(".k");
                const info = label.querySelector(".field-info");
                const tip = document.getElementById(info.getAttribute("aria-describedby"));
                return label.querySelector(".field-caption + code").textContent === label.title &&
                  tip.matches('[role=tooltip]') && !tip.querySelector("button");
              }) && arguments[0].previousElementSibling.matches(".k") &&
                !document.querySelector(".field-columns");
            """, picker)
            assert driver.execute_script("""
              const defaults = [...document.querySelectorAll(".field-row select[data-key], .preset-select")]
                .map(menu => menu.querySelector('option[value="auto"]').text);
              return defaults.includes("Default (On)") && defaults.includes("Default (Off)") &&
                defaults.every(text => text.startsWith("Default ("));
            """)
            label = driver.find_element("css selector", '#grp-hidden .k[title="document:lastModified:hidden"]')
            info = label.find_element("class name", "field-info")
            driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", info)
            assert driver.execute_script("""
              const key = arguments[0].querySelector("code");
              return key.getBoundingClientRect().top >= key.previousElementSibling.getBoundingClientRect().bottom &&
                getComputedStyle(key).fontFamily.includes("monospace");
            """, label)
            tip = label.find_element("css selector", "[role=tooltip]")
            ActionChains(driver).move_to_element(info).perform()
            wait.until(lambda _: tip.is_displayed())
            assert "empty string" in tip.text and "Current value Off" in tip.text
            assert driver.switch_to.active_element != info
            ActionChains(driver).move_to_element(tip).perform()
            assert tip.is_displayed()
            ActionChains(driver).move_to_element(search).perform()
            wait.until(lambda _: not tip.is_displayed())
            driver.execute_script("arguments[0].focus()", info)
            wait.until(lambda _: tip.is_displayed())
            info.send_keys(Keys.ESCAPE)
            wait.until(lambda _: not tip.is_displayed())
            assert driver.switch_to.active_element == info
            query("Mask additional GPU image readbacks")
            assert driver.find_element("id", "sec-graphics").is_displayed()
            assert driver.execute_script("""
              const rows = [...document.querySelectorAll("label.flag-row")].filter(row =>
                row.querySelector("input:is([data-pref], [data-container-rendering], [id])"));
              return document.querySelectorAll("#sec-graphics .flag-help").length === 9 &&
                rows.every(label => {
                  const checkbox = label.querySelector("input");
                  const info = label.parentElement.querySelector(".field-info");
                  const key = label.querySelector("strong + code");
                  const expected = checkbox.dataset.pref || checkbox.dataset.containerRendering || {
                    "cfx-ip-lookup": "cloakfox.webrtc.ip_lookup.enabled",
                    "cfx-network-follow-identity": "network_follow_identity",
                  }[checkbox.id];
                  return key?.textContent === expected && info && !label.contains(info) &&
                    document.getElementById(info.getAttribute("aria-describedby")).matches("[role=tooltip]");
                });
            """)
            query("cloakfox.opt.webgl_image_readback_mask")
            toggle = driver.find_element("css selector", '[data-pref="cloakfox.opt.webgl_image_readback_mask"]')
            icon = driver.find_element("css selector", '.flag-help:has([data-pref="cloakfox.opt.webgl_image_readback_mask"]) .field-info')
            tip = driver.find_element("id", icon.get_attribute("aria-describedby"))
            driver.execute_script("arguments[0].scrollIntoView({block:'center',behavior:'instant'})", icon)
            ActionChains(driver).move_to_element(icon).perform()
            wait.until(lambda _: tip.is_displayed())
            assert "packed-color" in tip.text and "Current value Off" in tip.text
            icon.click()
            assert not toggle.is_selected()
            icon.send_keys(Keys.ESCAPE)
            wait.until(lambda _: not tip.is_displayed())
            toggle.click()
            driver.execute_script("arguments[0].focus()", icon)
            wait.until(lambda _: tip.is_displayed())
            assert "Current value On" in tip.text
            icon.send_keys(Keys.ESCAPE)
            toggle.click()
            query("rendering:gpu_reference")
            locked = driver.find_element("css selector", '[data-container-rendering="rendering:gpu_reference"]')
            assert not locked.is_enabled()
            icon = driver.find_element("css selector", '.flag-help:has([data-container-rendering="rendering:gpu_reference"]) .field-info')
            # Scroll and pointerleave dismiss help. Finish repositioning before
            # exercising keyboard focus on the locked control's help button.
            ActionChains(driver).move_to_element(search).perform()
            driver.execute_async_script("""
              const [button, done] = arguments;
              button.scrollIntoView({block: "center", behavior: "instant"});
              requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
            """, icon)
            driver.execute_script("arguments[0].focus({preventScroll:true})", icon)
            assert driver.switch_to.active_element == icon
            tip = driver.find_element("id", icon.get_attribute("aria-describedby"))
            wait.until(lambda _: tip.is_displayed())
            assert "Requires container GPU" in tip.text and "(locked)" in tip.text
            driver.execute_script("arguments[0].blur()", icon)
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
