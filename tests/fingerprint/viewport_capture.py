"""Capture the visible viewport with root scrollbars and fixed elements."""
import base64


def viewport_png(driver):
    # Firefox 162's default document screenshot can omit view-level paint.
    driver.set_context('chrome')
    try:
        encoded = driver.execute_async_script("""
        const done = arguments[arguments.length - 1];
        const { capture } = ChromeUtils.importESModule("chrome://remote/content/shared/Capture.sys.mjs");
        const win = Services.wm.getMostRecentWindow("navigator:browser");
        const browser = win.gBrowser.selectedBrowser;
        const { width, height } = browser.getBoundingClientRect();
        capture.canvas(win, browser.browsingContext, 0, 0, width, height, { drawView: true })
          .then(canvas => capture.toBase64(canvas, "image/png"))
          .then(done, error => done({error: String(error)}));
        """)
    finally:
        driver.set_context('content')
    if not isinstance(encoded, str):
        raise RuntimeError(f'Viewport capture failed: {encoded}')
    return base64.b64decode(encoded, validate=True)
