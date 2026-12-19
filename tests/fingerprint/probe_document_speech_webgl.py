"""Check page-visible dates, native voice assignment and WebGL2 on loopback.

Run with CLOAKFOX_BIN, geckodriver and Selenium. Use a graphical session
with local en-US speech installed. Only a muted local utterance is played.
"""
import json
import os
import shutil
import tempfile
import threading
from datetime import datetime
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

DATES = {
    "/winter": "Mon, 05 Jan 2026 12:00:00 GMT",
    "/summer": "Sun, 05 Jul 2026 12:00:00 GMT",
}
PAGE = b"""<!doctype html><button>Test local voice</button>
<script>
const xml = new DOMParser(), transform = new XSLTProcessor();
transform.importStylesheet(xml.parseFromString(
  '<xsl:stylesheet xmlns:xsl="http://www.w3.org/1999/XSL/Transform" ' +
  'xmlns:date="http://exslt.org/dates-and-times" version="1.0">' +
  '<xsl:template match="/"><out><xsl:value-of select="date:date-time()"/>' +
  '</out></xsl:template></xsl:stylesheet>', 'application/xml'));
const result = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  stamp: document.lastModified,
  offset: -new Date().getTimezoneOffset(),
  xml: transform.transformToDocument(xml.parseFromString('<test/>','application/xml'))
                .documentElement.textContent.slice(-6),
  platform: navigator.platform,
  element: !!document.createElement('canvas').getContext('webgl2'),
  offscreen: !!new OffscreenCanvas(4,4).getContext('webgl2'),
};
function save() { document.body.dataset.summary = JSON.stringify(result); }
const worker = new Worker('/worker.js');
worker.onmessage = e => {result.worker = e.data; worker.terminate(); save();};
worker.onerror = () => {result.worker = 'error'; save();};
const synth = speechSynthesis;
function list() {
  const voices = synth.getVoices(), again = synth.getVoices();
  result.count = voices.length;
  result.defaults = voices.filter(v => v.default).length;
  result.locals = voices.filter(v => v.localService).length;
  result.accepted = voices.every((v,i) => {
    try {
      const u = new SpeechSynthesisUtterance();
      u.voice = v;
      return u.voice === v && again[i] === v && v instanceof SpeechSynthesisVoice;
    } catch { return false; }
  });
  result.labels = voices.every(v => v.lang.startsWith('en-') &&
    (result.platform === 'MacIntel' ? ['Samantha','Daniel','Alex'].includes(v.name)
      : result.platform === 'Win32' ? v.name.startsWith('Microsoft ')
      : v.name.startsWith('English (')));
  save();
}
synth.onvoiceschanged = list;
list();
setTimeout(() => {result.settled = true; list();}, 800);
document.querySelector('button').onclick = () => {
  const u = new SpeechSynthesisUtterance('Local test.');
  u.volume = 0;
  const voices = synth.getVoices();
  if (voices.length) {
    u.voice = voices.find(v => v.localService && v.lang.startsWith('en'));
    if (!u.voice) return;
  }
  u.onstart = () => {result.started = true; save();};
  u.onend = u.onerror = e => {result.finished = e.type; save();};
  synth.speak(u);
};
</script>"""


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        worker = self.path == "/worker.js"
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript" if worker else "text/html")
        if self.path in DATES:
            self.send_header("Last-Modified", DATES[self.path])
        self.end_headers()
        self.wfile.write(b"postMessage(!!new OffscreenCanvas(4,4).getContext('webgl2'))"
                         if worker else PAGE)

    def log_message(self, *_):
        pass


def check(origin, zone, platform, webgl, blocked=False, hidden=False):
    protected = platform is not None
    options = Options()
    options.binary_location = os.environ["CLOAKFOX_BIN"]
    options.set_preference("cloakfox.enabled", protected)
    options.set_preference("cloakfox.container.0.timezone", zone)
    options.set_preference("webgl.enable-webgl2", webgl)
    if blocked:
        options.set_preference("cloakfox.container.0.override.voices:blockIfNotDefined", True)
    if hidden:
        options.set_preference("cloakfox.container.0.override.document:lastModified:hidden", True)
    with tempfile.TemporaryDirectory() as profile:
        for arg in ("-purgecaches", "-profile", profile):
            options.add_argument(arg)
        service = Service(executable_path=os.getenv("GECKODRIVER") or shutil.which("geckodriver"),
                          service_args=["--allow-system-access"])
        with webdriver.Firefox(options=options, service=service) as driver:
            if protected:
                driver.set_context("chrome")
                driver.execute_script("""
                    const k = 'cloakfox.s.cloak_cfg_0';
                    const cfg = JSON.parse(Services.prefs.getStringPref(k));
                    cfg['navigator.platform'] = arguments[0];
                    Services.prefs.setStringPref(k, JSON.stringify(cfg));
                """, platform)
                driver.set_context("content")
            wait = WebDriverWait(driver, 12)

            def read(field):
                def poll(d):
                    data = json.loads(d.execute_script("return document.body.dataset.summary") or "{}")
                    return data if field in data and "worker" in data else False
                return wait.until(poll)

            tz = ZoneInfo(zone) if protected else None
            for path in [*DATES, "/fallback"]:
                driver.get(origin + path)
                r = read("settled")
                if protected:
                    assert r["zone"] == zone and r["platform"] == platform, r
                now = datetime.now().astimezone(tz)
                assert r["offset"] == now.utcoffset().total_seconds() / 60, r
                assert r["xml"] == now.isoformat()[-6:], r
                fmt = "%m/%d/%Y %H:%M:%S"
                if path in DATES:
                    expected = parsedate_to_datetime(DATES[path]).astimezone(tz)
                    assert r["stamp"] == expected.strftime(fmt), r
                elif hidden:
                    assert r["stamp"] == "", r
                else:
                    stamp = datetime.strptime(r["stamp"], fmt)
                    assert abs((datetime.now(tz) - stamp.replace(tzinfo=tz)).total_seconds()) < 15, r
                assert r["element"] == r["offscreen"] == r["worker"] == webgl, r
                if blocked:
                    assert r["count"] == 0, r
                else:
                    assert r["locals"] and r["accepted"], r
                    if protected:
                        assert r["labels"] and r["defaults"] == 1 and r["locals"] == r["count"], r
            driver.find_element("tag name", "button").click()
            r = read("finished")
            if blocked:
                assert not r.get("started") and r["finished"] == "error", r
            else:
                assert r.get("started") and r["finished"] == "end", r
            if zone == "America/New_York":
                # Keep the original tab alive while a named container uses
                # another timezone and speech platform in the same browser.
                original = driver.current_window_handle
                before = set(driver.window_handles)
                driver.set_context("chrome")
                driver.execute_script("""
                  const {ContextualIdentityService} = ChromeUtils.importESModule(
                    'moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs');
                  const id = ContextualIdentityService.create('Dates', 'fingerprint', 'blue').userContextId;
                  Services.prefs.setStringPref('cloakfox.container.' + id + '.timezone', 'Asia/Tokyo');
                  const key = 'cloakfox.s.cloak_cfg_' + id;
                  const cfg = JSON.parse(Services.prefs.getStringPref(key, '{}'));
                  cfg.timezone = 'Asia/Tokyo';
                  cfg['navigator.platform'] = 'Win32';
                  Services.prefs.setStringPref(key, JSON.stringify(cfg));
                  const win = Services.wm.getMostRecentWindow('navigator:browser');
                  win.gBrowser.selectedTab = win.gBrowser.addTab('about:blank', {
                    userContextId: id, triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
                  });
                """)
                driver.set_context("content")
                driver.switch_to.window(wait.until(lambda d: set(d.window_handles) - before).pop())
                driver.get(origin + "/winter")
                named = read("settled")
                assert named["stamp"] == "01/05/2026 21:00:00" and named["xml"] == "+09:00", named
                assert named["platform"] == "Win32" and named["labels"] and named["locals"], named
                driver.switch_to.window(original)
                driver.get(origin + "/winter")
                again = read("settled")
                assert again["stamp"] == "01/05/2026 07:00:00" and again["xml"] == r["xml"], again
                assert again["platform"] == platform and again["labels"] and again["locals"], again
            print("PASS", zone, platform or "native", "voices", r["count"], "webgl2", webgl, flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            check(origin, "America/New_York", "MacIntel", True)
            check(origin, "Asia/Tokyo", "Win32", False)
            check(origin, "Asia/Kolkata", "Linux x86_64", True, hidden=True)
            check(origin, "UTC", "MacIntel", False, blocked=True)
            check(origin, "Asia/Tokyo", None, False)
        finally:
            server.shutdown()
