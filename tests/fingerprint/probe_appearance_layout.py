"""Check that pending desktop-branding actions remain separately clickable."""
import json
import tempfile
from pathlib import Path

from selenium.webdriver.support.ui import WebDriverWait

from probe_daily_defaults import launch


def main():
    with tempfile.TemporaryDirectory(prefix="cloakfox-branding-layout-") as temp:
        profile = Path(temp) / "profile"
        profile.mkdir()
        driver = launch(profile, Path(temp) / "geckodriver.log", purge_caches=True)
        try:
            driver.set_context("content")
            driver.get("about:cloakfox#sec-appearance")
            WebDriverWait(driver, 15).until(lambda d: d.execute_script("""
              return document.getElementById('cfx-appearance-status')
                .textContent.startsWith('Active: Cloakfox');
            """))
            assert driver.execute_script("return document.getElementById('cfx-appearance-name-mode').value") == "profile"
            driver.execute_script("document.getElementById('cfx-firefox-appearance').click();")
            for width in (1200, 800, 600):
                driver.set_window_size(width, 1000)
                state = driver.execute_script("""
                  const ids = ['cfx-appearance-restart', 'cfx-appearance-reveal',
                               'cfx-appearance-screen-recording'];
                  return ids.map(id => {
                    const button = document.getElementById(id);
                    button.scrollIntoView({block: 'center'});
                    const rect = button.getBoundingClientRect();
                    const hit = document.elementFromPoint(
                      rect.x + rect.width / 2, rect.y + rect.height / 2);
                    return {id, hidden: button.hidden, width: rect.width,
                      height: rect.height, clickable: hit === button || button.contains(hit)};
                  });
                """)
                assert all(not item["hidden"] and item["width"] > 0 and
                           item["height"] > 0 and item["clickable"] for item in state), (width, state)
                print(json.dumps({"width": width, "actions": state}), flush=True)
            driver.execute_script("""
              const mode = document.getElementById('cfx-appearance-name-mode');
              mode.value = 'custom'; mode.dispatchEvent(new Event('change'));
              const custom = document.getElementById('cfx-appearance-custom-name');
              custom.value = 'Work & Research'; custom.dispatchEvent(new Event('input'));
            """)
            driver.refresh()
            WebDriverWait(driver, 15).until(lambda d: d.execute_script("""
              return document.getElementById('cfx-appearance-name-mode').value === 'custom' &&
                document.getElementById('cfx-appearance-custom-name').value === 'Work & Research' &&
                document.getElementById('cfx-appearance-name-preview').textContent.includes('Work & Research');
            """))
            driver.execute_script("""
              const custom = document.getElementById('cfx-appearance-custom-name');
              custom.value = '../Other'; custom.dispatchEvent(new Event('input'));
            """)
            assert driver.execute_script("""
              return !document.getElementById('cfx-appearance-custom-name').checkValidity() &&
                document.getElementById('cfx-appearance-restart').disabled;
            """), "An invalid desktop name must block Apply"
            driver.refresh()
            WebDriverWait(driver, 15).until(lambda d: d.execute_script("""
              return document.getElementById('cfx-appearance-custom-name').value === 'Work & Research';
            """))
            driver.execute_script("document.getElementById('cfx-firefox-appearance').click();")
            assert driver.execute_script("""
              return document.getElementById('cfx-appearance-restart').hidden &&
                !document.getElementById('cfx-appearance-reveal').hidden &&
                !document.getElementById('cfx-appearance-screen-recording').hidden;
            """), "Restart action should hide when the current branding is selected"
        finally:
            driver.quit()
    print("PASS: branding actions, saved desktop naming and invalid-name handling")


if __name__ == "__main__":
    main()
