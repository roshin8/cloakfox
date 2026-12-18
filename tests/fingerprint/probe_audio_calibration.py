"""Local known-input audio calibration audit; disposable headless profile only.

Run with MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 MOZ_HEADLESS=1 CLOAKFOX_BIN set,
using firefox-src/.tools159/runtime-venv/bin/python. No microphone or playback.
"""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from probe_daily_defaults import launch

SCRIPT = r'''const done=arguments[arguments.length-1];(async()=>{
 async function render(kind){
  const c=new OfflineAudioContext(1,4096,48000);let n;
  if(kind==='constant'){n=c.createConstantSource();n.offset.value=1}
  else {n=c.createOscillator();n.type='triangle';n.frequency.value=10000}
  n.connect(c.destination);n.start();const b=await c.startRendering();
  const a=new Float32Array(b.length);b.copyFromChannel(a,0);return Array.from(a);
 }
 return {constant:await render('constant'),signal:await render('signal'),constantRepeat:await render('constant'),signalRepeat:await render('signal')};
})().then(done,e=>done({error:String(e)}));'''


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(b'<!doctype html><title>Local synthetic calibration audit</title>')

    def log_message(self, *args):
        pass


def main():
    out = Path(os.environ.get('REPORT_DIR', '/tmp/cloakfox-audio-calibration'))
    out.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    result = {}
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-local-calibration-') as temp:
            driver = launch(Path(temp), out / 'gecko.log')
            try:
                for enabled in (False, True):
                    driver.set_context('chrome')
                    driver.execute_script("Services.prefs.setBoolPref('cloakfox.enabled',arguments[0]);Services.prefs.setBoolPref('dom.security.https_only_mode',false);", enabled)
                    driver.set_context('content')
                    driver.get(f'http://127.0.0.1:{server.server_port}/')
                    driver.set_script_timeout(30)
                    result['protected' if enabled else 'native'] = driver.execute_async_script(SCRIPT)
            finally:
                driver.quit()
    finally:
        server.shutdown()
        server.server_close()
    native, protected = result['native'], result['protected']
    assert 'error' not in native and 'error' not in protected, result
    for record in (native, protected):
        assert record['constant'] == record['constantRepeat'], 'Identical constant graphs became unstable'
        assert record['signal'] == record['signalRepeat'], 'Identical signal graphs became unstable'
    raw, masked = native['signal'], protected['signal']
    recovered = [x / m for x, m in zip(masked, protected['constant'])]
    summary = {
        'samples': len(raw),
        'nativeConstantUnique': sorted(set(native['constant'])),
        'maskMin': min(protected['constant']),
        'maskMax': max(protected['constant']),
        'maskedMaxAbsError': max(abs(x-y) for x,y in zip(raw,masked)),
        'recoveredMaxAbsError': max(abs(x-y) for x,y in zip(raw,recovered)),
        'nativeAbsSum': sum(map(abs,raw)),
        'maskedAbsSum': sum(map(abs,masked)),
        'recoveredAbsSum': sum(map(abs,recovered)),
        'exactRecoveredSamples': sum(x==y for x,y in zip(raw,recovered)),
    }
    (out / 'result.json').write_text(json.dumps({'summary': summary, 'data': result}, indent=2)+'\n')
    print(json.dumps(summary, indent=2))
    assert summary['nativeConstantUnique'] == [1], 'Invalid native calibration control'
    assert summary['maskedMaxAbsError'] > 1e-4, 'Audio protection inactive'
    assert summary['recoveredMaxAbsError'] > 1e-4, 'Known-input calibration removed protection'
    print('PASS: a known signal cannot calibrate away another buffer’s extraction noise')


if __name__ == '__main__':
    main()
