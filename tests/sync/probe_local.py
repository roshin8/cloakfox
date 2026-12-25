"""Run against a loopback pilot and a development build, using disposable profiles."""
from pathlib import Path
import base64
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fingerprint"))
from probe_daily_defaults import launch


def call(browser, action, **args):
    browser.set_context("chrome")
    result = browser.execute_async_script("""
      const [action, args, done] = arguments;
      ChromeUtils.importESModule("resource:///modules/CloakfoxSync.sys.mjs")
        .run(action, args).then(done, e=>done({error:e.message}));
    """, action, args)
    if "error" in result:
        raise RuntimeError(result["error"])
    return result


def screen(browser):
    browser.set_context("content")
    browser.get("about:cloakfox")
    for _ in range(40):
        if browser.execute_script("return !!document.querySelector('#cfx-sync-body button')"):
            return
        time.sleep(.1)
    raise AssertionError("Missing Sync screen")


def probe(root):
    first, second = root / "a", root / "b"
    first.mkdir()
    second.mkdir()
    with launch(first, root/"a.log", purge_caches=True) as a:
        screen(a)
        a.execute_script("""
          const panel=document.getElementById('cfx-sync-body');
          panel.querySelector("input[type=text]").value="Owner";
          panel.querySelector("input[type=checkbox]").click();
          panel.querySelector("button").click();
        """)
        time.sleep(.6)
        owner = call(a, "sync")
        assert len(owner["linked"]) == 1
        link = owner["linked"][0]
        a.set_context("content")
        a.execute_script("""
          [...document.querySelectorAll("#cfx-sync-body button")].find(b=>b.textContent==="Add device").click()
        """)
        time.sleep(.6)
        assert a.execute_script("return document.querySelector('#cfx-sync-body img')?.naturalWidth>0")
        image = root / "invite.gif"
        image.write_bytes(base64.b64decode(a.execute_script(
            "return document.querySelector('#cfx-sync-body img').src.split(',')[1]")))
        with launch(second, root/"b.log", purge_caches=True) as b:
            screen(b)
            b.find_element("css selector", "#cfx-sync-body input[type=file]").send_keys(str(image))
            for _ in range(40):
                if b.execute_script("return !!document.querySelector('#cfx-sync-body textarea').value"):
                    break
                time.sleep(.1)
            b.execute_script("""
              const panel=document.getElementById('cfx-sync-body');
              panel.querySelector("input[type=text]").value="Second";
              [...panel.querySelectorAll("button")].find(b=>b.textContent==="Join group").click();
            """)
            time.sleep(.4)
            join=call(b,"status")
            assert join.get("waiting"), "QR pairing did not complete"
            pending = call(a, "sync")["pending"]
            assert join["waiting"] == pending["words"]
            call(a, "sync", approve=pending["id"])
            state = call(b, "sync")
            assert state["review"][0]["key"] == link["key"]
            state = call(b, "sync", key=link["key"], revision=state["revision"], link="new")
            assert state["linked"][0]["id"] != link["id"]
            a.execute_script("""
              const {ContextualIdentityService:cis}=ChromeUtils.importESModule(
                "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");
              cis.update(arguments[0],"Pilot rename","briefcase","navy");
            """, link["id"])
            for _ in range(70):
                if call(a,"status")["revision"] > state["revision"]:
                    break
                time.sleep(.1)
            assert call(a,"status")["revision"] > state["revision"], "automatic upload did not run"
            assert call(b, "sync")["linked"][0]["name"] == "Pilot rename"
        assert b"Pilot rename" not in (second/"cloakfox-sync.sqlite").read_bytes()
        with launch(second, root/"reopened.log", purge_caches=True) as b:
            state = call(b, "sync")
            assert len(state["linked"]) == 1
            assert state["linked"][0]["name"] == "Pilot rename"
            call(a, "sync", remove=state["me"])
            try:
                call(b, "sync")
            except RuntimeError as error:
                assert "membership" in str(error)
            else:
                raise AssertionError("Revoked profile could read the group")
            call(b, "forget")
        call(a, "delete")
        print("PASS: UI, pairing, approval, preview, edit, restart, revocation and deletion")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        probe(Path(folder))
