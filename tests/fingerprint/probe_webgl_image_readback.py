"""Exercise masked PBO image transfers and strict compute reads on local pages."""
import http.server
import json
import tempfile
import threading
from pathlib import Path

from probe_daily_defaults import launch


PROBE = r"""
const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 12;
const x = arguments[0] || 0, y = arguments[1] || 0;
const gl = canvas.getContext('webgl2', {preserveDrawingBuffer:true, antialias:false});
if (!gl) return {error:'WebGL2 unavailable'};
gl.clearColor(.2,.4,.6,arguments[2] ?? 1); gl.clear(gl.COLOR_BUFFER_BIT);
gl.pixelStorei(gl.PACK_ALIGNMENT,8);
gl.pixelStorei(gl.PACK_ROW_LENGTH,20);
gl.pixelStorei(gl.PACK_SKIP_PIXELS,1);
gl.pixelStorei(gl.PACK_SKIP_ROWS,1);
const direct = new Uint8Array(1200).fill(165);
gl.readPixels(x,y,16,12,gl.RGBA,gl.UNSIGNED_BYTE,direct);
const directError = gl.getError();
const buffer = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer);
gl.bufferData(gl.PIXEL_PACK_BUFFER,new Uint8Array(1216).fill(165),gl.STREAM_READ);
gl.readPixels(x,y,16,12,gl.RGBA,gl.UNSIGNED_BYTE,8);
const pboError = gl.getError();
const output = new Uint8Array(1216);
gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,output);
const transferError = gl.getError();
const bound = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) === buffer;
// Copies must contain the already-masked data, without relying on a later
// getBufferSubData interception to protect it.
const copied = gl.createBuffer(); gl.bindBuffer(gl.COPY_WRITE_BUFFER,copied);
gl.bufferData(gl.COPY_WRITE_BUFFER,1216,gl.STREAM_COPY);
gl.copyBufferSubData(gl.PIXEL_PACK_BUFFER,gl.COPY_WRITE_BUFFER,0,0,1216);
const throughCopy = new Uint8Array(1216);
gl.getBufferSubData(gl.COPY_WRITE_BUFFER,0,throughCopy);
const copiedEqual = throughCopy.every((value,i)=>value===output[i]);
// A failed call must not partially modify the destination buffer.
gl.readPixels(0,0,16,12,gl.RGBA,gl.UNSIGNED_BYTE,1000);
const shortError = gl.getError();
const afterFailure = new Uint8Array(1216);
gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,afterFailure);
const failurePreserved = afterFailure.every((value,i)=>value===output[i]);
gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
gl.pixelStorei(gl.PACK_ROW_LENGTH,0); gl.pixelStorei(gl.PACK_SKIP_ROWS,0);
gl.pixelStorei(gl.PACK_SKIP_PIXELS,0); gl.pixelStorei(gl.PACK_ALIGNMENT,1);
const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,texture);
gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8UI,2,2);
gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
gl.clearBufferuiv(gl.COLOR,0,new Uint32Array([23,45,67,255]));
const integers = new Uint8Array(16).fill(165);
gl.readPixels(0,0,2,2,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,integers);
const integerError = gl.getError();
let floatError = null;
if (gl.getExtension('EXT_color_buffer_float')) {
  const floats = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,floats);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,2,2);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,floats,0);
  const values = new Float32Array(16).fill(123);
  gl.readPixels(0,0,2,2,gl.RGBA,gl.FLOAT,values); floatError = gl.getError();
}
return {directError,pboError,transferError,bound,direct:Array.from(direct),
  output:Array.from(output),copiedEqual,shortError,failurePreserved,
  integerError,integerPreserved:integers.every(value=>value===165),floatError};
"""


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = b'<!doctype html><title>Local GPU readback fixture</title>'
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Page)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix='cloakfox-image-readback-') as temp:
            profile = Path(temp) / 'profile'
            profile.mkdir()
            driver = launch(profile, Path(temp) / 'gecko.log', purge_caches=True, graphics=True)
            try:
                driver.execute_script("""
                  Services.prefs.setBoolPref('dom.security.https_only_mode',false);
                  Services.prefs.setBoolPref('cloakfox.opt.webgl_image_readback_mask',false);
                  Services.prefs.setBoolPref('cloakfox.opt.webgl_typed_readback_disabled',true);
                """)
                driver.set_context('content')
                driver.get(f'http://127.0.0.1:{server.server_port}/')
                blocked = driver.execute_script(PROBE)
                original_alpha = driver.execute_script(PROBE, 0, 0, .5)
                assert blocked['pboError'] == 1282 and all(value == 165 for value in blocked['output']), 'Default policy changed'
                driver.set_context('chrome')
                driver.execute_script("Services.prefs.setBoolPref('cloakfox.opt.webgl_image_readback_mask',true);")
                driver.set_context('content')
                driver.refresh()
                first = driver.execute_script(PROBE)
                masked_alpha = driver.execute_script(PROBE, 0, 0, .5)
                assert masked_alpha['direct'] == original_alpha['direct'], 'Opt-in changed existing RGBA image masking'
                for index, value in enumerate(masked_alpha['output']):
                    expected = masked_alpha['direct'][index-8] if 8 <= index < 1208 else 165
                    assert value == expected, ('alpha',index,value,expected)
                assert 'error' not in first, first
                assert first['directError'] == first['pboError'] == first['transferError'] == 0, {
                    k:v for k,v in first.items() if not isinstance(v,list)}
                assert first['bound'] and first['copiedEqual'], first
                assert first['shortError'] == 1282 and first['failurePreserved'], first
                assert first['integerError'] == 1282 and first['integerPreserved'], first
                assert first['floatError'] in (None,1282), first
                for index, value in enumerate(first['output']):
                    expected = first['direct'][index-8] if 8 <= index < 1208 else 165
                    assert value == expected, (index,value,expected)
                again = driver.execute_script(PROBE)
                assert again['output'] == first['output'], 'Repeated masked readback changed'
                clipped = driver.execute_script(PROBE, -2, -1)
                assert clipped['directError'] == clipped['pboError'] == 0, clipped
                for index, value in enumerate(clipped['output']):
                    expected = clipped['direct'][index-8] if 8 <= index < 1208 else 165
                    assert value == expected, ('clipped',index,value,expected)
                driver.get(f'http://localhost:{server.server_port}/')
                other = driver.execute_script(PROBE)
                assert other['output'] != first['output'], 'Different sites shared one image mask'
                worker = driver.execute_async_script("""
                  const done = arguments[arguments.length-1];
                  const code = arguments[0].replace("document.createElement('canvas')", 'new OffscreenCanvas(16,12)');
                  const source = 'self.onmessage=()=>{try{self.postMessage((function(){'+code+'})())}catch(e){self.postMessage({error:String(e)})}}';
                  const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
                  const worker = new Worker(url);
                  const timer = setTimeout(()=>{worker.terminate();URL.revokeObjectURL(url);done({error:'Worker timeout'})},15000);
                  worker.onmessage = event => {clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);done(event.data)};
                  worker.onerror = event => {clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);done({error:event.message})};
                  worker.postMessage(null);
                """, PROBE)
                assert 'error' not in worker and worker['pboError'] == 0, worker
                assert worker['output'] == other['output'], 'Worker and document image masks disagree'
                driver.set_context('chrome')
                driver.execute_script("Services.prefs.setBoolPref('cloakfox.experimental.canvas_pipeline',true);")
                driver.set_context('content')
                driver.refresh()
                canonical = driver.execute_script(PROBE)
                assert canonical['directError'] == canonical['pboError'] == canonical['transferError'] == 0, canonical
                assert canonical['integerError'] == 1282 and canonical['floatError'] in (None,1282), canonical
                assert canonical['copiedEqual'] and canonical['failurePreserved'], canonical
                for index, value in enumerate(canonical['output']):
                    expected = canonical['direct'][index-8] if 8 <= index < 1208 else 165
                    assert value == expected, ('canonical',index,value,expected)
                print('PASS: masked PBO pixels match direct readback, packing and buffer copies; failed and compute reads remain restricted')
                print('PASS: dedicated worker consistency and canonical software-rendering compatibility')
                print(json.dumps({k:v for k,v in first.items() if not isinstance(v,list)}))
            finally:
                driver.quit()
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
