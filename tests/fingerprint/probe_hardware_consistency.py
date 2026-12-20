"""Compare fixed canvas and audio fixtures across CPU architectures.

With CLOAKFOX_BIN and geckodriver set, run on each machine from this directory:
    python probe_hardware_consistency.py --record /tmp/arm.json
    python probe_hardware_consistency.py --compare /tmp/arm.json /tmp/x86.json

Only aggregate measurements leave the disposable browser. Equality is a
regression check at the reported precision, not proof of identical rendering.
Exit 1 for drift, 2 for an incomplete or incompatible comparison.
"""
import argparse
import base64
import json
import math
import os
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# One raw 20 ms mono 500 Hz sine packet generated locally with libopus
# at 48 kHz / 24 kbps. WebCodecs decodes 960 samples without Ogg pre-skip.
OPUS = (
    "eIK1t2yemawAAARf9kGTp3qRplmpg82af1usxfKDLLzdJa7tF18EA7yHIb0A5nWE"
    "Zn+msxy6B3xzrJxvMr+hykKhFxDdVOlXAM/u8A6cEg/nkSkBgFMV5w=="
)
LENGTHS = {"canvas": 64 * 48 * 4, "oscillator": 4096, "opus": 960}
SCRIPT = r"""
let step = 'canvas', decoder;
const timer = setTimeout(() => {
  window.measurement = {error: step + ' timed out, decoder=' + decoder?.state +
    ', queued=' + decoder?.decodeQueueSize};
}, 90000);
(async () => {
  function measure(data) {
    let sum = 0, energy = 0, variation = 0;
    for (let i = 0; i < data.length; i++) {
      sum += data[i];
      energy += data[i] * data[i];
      if (i) variation += Math.abs(data[i] - data[i-1]);
    }
    const mean = total => Number((total / data.length).toFixed(8));
    return [data.length, mean(sum), mean(energy), mean(variation)];
  }

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#294663';
  ctx.fillRect(0, 0, 64, 48);
  ctx.fillStyle = 'rgba(237,115,46,0.75)';
  ctx.beginPath();
  ctx.ellipse(31.7, 22.5, 23.2, 13.9, .48, 0, 2 * Math.PI);
  ctx.fill();
  const pixels = ctx.getImageData(0, 0, 64, 48).data;

  const audio = new OfflineAudioContext(1, 4096, 48000);
  step = 'Opus decoding';
  const packet = Uint8Array.from(atob(opus), ch => ch.charCodeAt(0));
  const output = Promise.withResolvers();
  decoder = new AudioDecoder({
    error: output.reject,
    output(frame) {
      try {
        const pcm = new Float32Array(frame.numberOfFrames);
        frame.copyTo(pcm, {planeIndex: 0, format: 'f32-planar'});
        output.resolve(pcm);
      } catch (err) { output.reject(err); }
      finally { frame.close(); }
    }
  });
  // OpusHead v1, mono, zero pre-skip, 48 kHz, no gain or channel mapping.
  const description = new Uint8Array([...new TextEncoder().encode('OpusHead'),
    1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]);
  decoder.configure({codec: 'opus', numberOfChannels: 1, sampleRate: 48000, description});
  decoder.decode(new EncodedAudioChunk({
    type: 'key', timestamp: 0, duration: 20000, data: packet
  }));
  const [decoded] = await Promise.all([output.promise, decoder.flush().then(() => {
    step = 'Opus output after flush';
  })]);
  decoder.close();
  step = 'oscillator rendering';
  const osc = audio.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = 997;
  osc.connect(audio.createDynamicsCompressor()).connect(audio.destination);
  osc.start();
  const tone = await audio.startRendering();
  step = 'readback';
  return {canvas: measure(pixels), oscillator: measure(tone.getChannelData(0)),
          opus: measure(decoded)};
})().catch(e => ({error: step + ': ' + String(e)})).then(result => {
  clearTimeout(timer);
  window.measurement ??= result;
});
"""


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        # Run WebCodecs callbacks in the page realm for their entire lifetime.
        html = ("<!doctype html><title>Local render test</title><script>const opus = "
                + json.dumps(OPUS) + ";" + SCRIPT + "</script>")
        self.wfile.write(html.encode())

    def log_message(self, *_):
        pass


def validate(report):
    if (not isinstance(report, dict) or report.get("fixture") != 1
            or not isinstance(report.get("version"), str) or not report["version"]
            or not isinstance(report.get("arch"), str) or not report["arch"]
            or not isinstance(report.get("metrics"), dict)):
        raise ValueError("Missing build metadata or unknown fixture")
    for name, size in LENGTHS.items():
        row = report.get("metrics", {}).get(name)
        if (not isinstance(row, list) or len(row) != 4 or row[0] != size or
                not all(type(v) in (int, float) and math.isfinite(v) for v in row)
                or row[2] <= 0 or row[3] <= 0):
            raise ValueError(f"Incomplete or silent {name} fixture")


def compare(first, second):
    for report in (first, second):
        validate(report)
    if first["version"] != second["version"]:
        raise ValueError("Use matching browser versions")
    if first["arch"] == second["arch"]:
        raise ValueError("Same architecture. Cross-architecture comparison pending")
    return [key for key in LENGTHS if first["metrics"][key] != second["metrics"][key]]


def record():
    from selenium.webdriver.support.ui import WebDriverWait
    from probe_daily_defaults import launch

    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        profile = Path(tmp, "profile")
        profile.mkdir()
        # Public test seed. No personal profile or persisted identity is used.
        seed = base64.b64encode(bytes(range(1, 33))).decode()
        (profile / "user.js").write_text(
            f'user_pref("cloakfox.container.0.math_seed", "{seed}");\n'
            'user_pref("cloakfox.enabled", true);\n')
        if os.environ.get("GITHUB_ACTIONS") == "true":
            os.environ.setdefault("MOZ_LOG", "timestamp,WebCodecs:5,PlatformDecoderModule:4,utilityproc:5,RemoteDecode:5")
        # Use the hosted Mac desktop for media processes, matching the other
        # graphics fixtures. Allow cold sandboxed decoder startup on the first visit.
        log = Path(os.environ.get("REPORT_DIR", tmp), "gecko.log")
        driver = launch(profile, log, purge_caches=True, headless=os.getenv("CLOAKFOX_HEADFUL") != "1")
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            build = driver.execute_script("""
              const config = JSON.parse(Services.prefs.getStringPref("cloakfox.s.cloak_cfg_0"));
              if (!Services.prefs.getBoolPref("cloakfox.enabled") ||
                  config["fingerprint:secret"] !== arguments[0] ||
                  !config["audio:seed"] || !config["canvas:seed"]) return null;
              return [Services.appinfo.version, Services.appinfo.XPCOMABI.split('-')[0]];
            """, seed)
            if not build:
                raise ValueError("Protected test seed unavailable")
            driver.set_context("content")
            samples = []
            for visit in range(2):
                driver.get(f"http://127.0.0.1:{server.server_port}/?visit={visit}")
                sample = WebDriverWait(driver, 105).until(
                    lambda d: d.execute_script("return window.measurement || null"))
                if "error" in sample:
                    raise ValueError(sample["error"])
                samples.append(sample)
            if samples[0] != samples[1]:
                raise ValueError("Repeated local measurements disagree")
            version, cpu = build
            cpu = cpu.lower()
            arch = {"aarch64": "arm64", "amd64": "x86_64"}.get(cpu, cpu)
            report = dict(fixture=1, version=version, arch=arch, metrics=samples[0])
            validate(report)
            return report
        finally:
            server.shutdown()
            driver.quit()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--record", type=Path)
    mode.add_argument("--compare", nargs=2, type=Path)
    args = parser.parse_args()
    try:
        if args.record:
            args.record.write_text(json.dumps(record(), indent=2) + "\n")
            print("Local repeat passed. Saved", args.record)
        else:
            changed = compare(*(json.loads(p.read_text()) for p in args.compare))
            if changed:
                print("Aggregate differences in", ", ".join(changed))
                raise SystemExit(1)
            print("Cross-architecture aggregates match")
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
