import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../../additions/browser/components/cloakfox/', import.meta.url);
const seed = Buffer.alloc(32, 19).toString('base64');
const ua = version => `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${version}) Gecko/20100101 Firefox/${version}`;
function harness(version = '155.0.1', hostOS = 'WINNT', sampler = () => ({ userAgent: ua('146.0'), screen: {} })) {
  const prefs = new Map();
  const filters = [];
  const fpgenFilters = [];
  const get = (key, fallback) => prefs.has(key) ? prefs.get(key) : fallback;
  const context = vm.createContext({
    AppConstants: { MOZ_APP_VERSION: version }, atob, btoa, console,
    crypto: { getRandomValues: bytes => bytes.fill(19) },
    sampleFingerprint: sampler,
    sampleFPGenFingerprint: (prng, constraints) => { fpgenFilters.push({...constraints}); if (constraints.hardware === "impossible") throw Error("Unsupported fpgen filters"); return {...sampler(prng), hardwareConcurrency: 24}; },
    samplePersonaFingerprint: (prng, constraints) => { filters.push({...constraints}); return sampler(prng); },
    ContextualIdentityService: { getPublicIdentities: () => [{ userContextId: 7 }] },
    // Settings sync runs in a separate idle task after persona startup.
    ChromeUtils: { idleDispatch() {} },
    Services: { appinfo: {OS: hostOS},
      prefs: { getStringPref: get, getIntPref: get, getBoolPref: get,
        getChildList: prefix => [...prefs.keys()].filter(k => k.startsWith(prefix)),
        setStringPref: (k,v) => prefs.set(k,v), setIntPref: (k,v) => prefs.set(k,v),
        setCharPref: (k,v) => prefs.set(k,v), setBoolPref: (k,v) => prefs.set(k,v),
        getBranch: prefix => ({ getChildList: () => [...prefs.keys()].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)) }),
        getPrefType: () => 32, PREF_STRING: 32, addObserver() {}, clearUserPref: key => prefs.delete(key),
      }, obs: { addObserver() {} }, ppmm: { sharedData: { set() {}, flush() {} } },
    },
  });
  // Evaluate full production modules; replace only Gecko imports/ESM exports.
  for (const name of ['CloakfoxRegions', 'CloakfoxPrivacyPolicy', 'CloakfoxHostPersona', 'CloakfoxNetworkProfiles', 'CloakfoxPersonas', 'CloakfoxOverrides', 'CloakfoxSeedSync']) {
    const source = readFileSync(new URL(`${name}.sys.mjs`, dir), 'utf8')
      .replace(/^import\s+[\s\S]*?\s+from\s+"[^"]+";\n/gm, '')
      .replace(/^export /gm, '');
    vm.runInContext(source, context, { filename: name });
  }
  return { prefs, context, filters, fpgenFilters, start: () => context.initCloakfoxSeedSync(), cfg: () => JSON.parse(prefs.get('cloakfox.s.cloak_cfg_7')) };
}
// New region/policy metadata is validated by its own suite; this regression
// verifies every pre-existing config field remains byte-for-byte intact.
function legacyProjection(cfg) {
  assert.equal(cfg['document:lastModified:hidden'], false);
  delete cfg['document:lastModified:hidden'];
  for (const key of ['canvas:canonical_gpu','canvas:canonical_2d','canvas:render_privacy','webGl:backend_profile','timing:session_key_hi','timing:session_key_lo','mediaDevices:enabled','timezone','privacy:policy','locale:default','locale:all','navigator.languages','navigator.language']) delete cfg[key];
  return cfg;
}
function setExisting(h, cfg) {
  for (const name of ['math_seed','keyboard_seed','timing_seed']) h.prefs.set(`cloakfox.container.7.${name}`, seed);
  h.prefs.set('cloakfox.s.cloak_cfg_7', JSON.stringify(cfg));
}
const legacy = () => ({ 'navigator.userAgent': ua('146.0'), 'headers.User-Agent': ua('146.0'),
  'navigator.appVersion': ua('146.0').slice(8), fonts: ['Arial'], 'fonts:spacing_seed': 42,
  'canvas:seed': 123, 'screen.width': 1440, custom: 'retain' });
for (const version of ['155.0.1', '156.0a1', '157.0b3', '155.2.0esr']) {
  test(`fresh cfg derives Firefox major from ${version}`, () => {
    const h = harness(version); h.start(); const cfg = h.cfg(); const expected = ua(`${parseInt(version)}.0`);
    assert.equal(cfg['navigator.userAgent'], expected);
    assert.equal(cfg['headers.User-Agent'], expected);
    assert.equal(cfg['navigator.appVersion'], expected.slice(8));
  });
}
test('startup migrates legacy identity only and keeps seeds and unrelated cfg', () => {
  const h = harness(); const before = legacy(); setExisting(h, before); h.start();
  assert.deepEqual(legacyProjection(h.cfg()), { ...before, fonts: ["Arial", "Noto Sans Math"], "fingerprint:secret": seed, 'navigator.userAgent': ua('155.0'), 'headers.User-Agent': ua('155.0'), 'navigator.appVersion': ua('155.0').slice(8) });
  for (const name of ['math_seed','keyboard_seed','timing_seed']) assert.equal(h.prefs.get(`cloakfox.container.7.${name}`), seed);
  const first = h.prefs.get('cloakfox.s.cloak_cfg_7'); h.start(); assert.equal(h.prefs.get('cloakfox.s.cloak_cfg_7'), first);
});
test('speech migration retains explicit choices and standalone blocks', () => {
  const key = 'voices:blockIfNotDefined';
  const old = { ...legacy(), [key]: true, 'voices:fakeCompletion': true,
    'voices:fakeCompletion:charsPerSecond': 12 };
  for (const choice of [undefined, true, false]) {
    const h = harness();
    setExisting(h, old);
    if (choice !== undefined) h.prefs.set('cloakfox.container.7.override.' + key, choice);
    for (let i = 0; i < 2; i++) {
      h.start();
      assert.equal(h.cfg()[key], choice ?? false);
      assert.equal(h.cfg()['canvas:seed'], 123);
    }
  }
  for (const cfg of [{ ...legacy(), [key]: true }, { ...old, voices: [] }]) {
    const h = harness();
    setExisting(h, cfg);
    h.start();
    assert.equal(h.cfg()[key], true);
  }
});
test('timestamp migration retains explicit choices across repeated startup', () => {
  const key = 'document:lastModified:hidden';
  for (const choice of [undefined, true, false]) {
    const h = harness();
    setExisting(h, { ...legacy(), [key]: true });
    const pref = 'cloakfox.container.7.override.' + key;
    if (choice !== undefined) h.prefs.set(pref, choice);
    for (let i = 0; i < 2; i++) {
      h.start();
      assert.equal(h.cfg()[key], choice ?? false);
      assert.equal(h.prefs.get(pref), choice);
      assert.equal(h.cfg()['canvas:seed'], 123);
      assert.equal(h.cfg()['fingerprint:secret'], seed);
    }
  }
});
test('explicit identity overrides remain pinned while other generated fields migrate', () => {
  const h = harness(); const before = legacy();
  before['navigator.userAgent'] = 'Pinned UA';
  setExisting(h, before);
  h.prefs.set('cloakfox.container.7.override.navigator.userAgent', 'Pinned UA');
  h.prefs.set('cloakfox.container.7.override.navigator.appVersion', 'Pinned app');
  h.start();
  assert.equal(h.cfg()['navigator.userAgent'], 'Pinned UA');
  assert.equal(h.cfg()['navigator.appVersion'], 'Pinned app');
  assert.equal(h.cfg()['headers.User-Agent'], ua('155.0'));
});
test('unrecognized direct cfg identity is preserved', () => {
  const h = harness(); const before = { ...legacy(), 'navigator.userAgent': 'Custom browser', 'headers.User-Agent': 'Custom HTTP', 'navigator.appVersion': 'Custom app' };
  setExisting(h, before); h.start(); assert.deepEqual(legacyProjection(h.cfg()), { ...before, "fingerprint:secret": seed });
});
test('explicit Firefox-shaped UA and header overrides remain on their chosen version', () => {
  const h = harness(); setExisting(h, legacy());
  for (const key of ['navigator.userAgent', 'headers.User-Agent', 'navigator.appVersion']) {
    h.prefs.set(`cloakfox.container.7.override.${key}`, legacy()[key]);
  }
  h.start(); assert.deepEqual(legacyProjection(h.cfg()), { ...legacy(), fonts: ["Arial", "Noto Sans Math"], "fingerprint:secret": seed });
});
test('font-key upgrade also migrates identity without losing existing values', () => {
  const h = harness(); const before = legacy(); delete before.fonts;
  setExisting(h, before); h.start();
  assert.ok(h.cfg().fonts.length > 0);
  assert.equal(h.cfg()['navigator.userAgent'], ua('155.0'));
  assert.equal(h.cfg()['canvas:seed'], 123);
  assert.equal(h.cfg().custom, 'retain');
});
test('startup repairs a saved macOS identity carrying Linux fonts', () => {
  const h = harness();
  const macUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0';
  const before = { ...legacy(),
    'navigator.userAgent': macUA,
    'headers.User-Agent': macUA,
    'navigator.appVersion': macUA.slice(8),
    'navigator.platform': 'MacIntel',
    fonts: ['DejaVu Sans', 'DejaVu Sans Mono', 'DejaVu Serif'],
    'font:generic:serif': 'DejaVu Serif',
    'font:generic:sans-serif': 'DejaVu Sans',
    'font:generic:monospace': 'DejaVu Sans Mono',
  };
  setExisting(h, before); h.start();
  assert.equal(h.cfg()['font:generic:serif'], 'Times');
  assert.equal(h.cfg()['font:generic:sans-serif'], 'Helvetica');
  assert.equal(h.cfg()['font:generic:monospace'], 'Menlo');
  assert.ok(h.cfg().fonts.includes('Menlo'));
  assert.ok(h.cfg().fonts.includes('Helvetica'));
  assert.ok(!h.cfg().fonts.includes('DejaVu Sans Mono'));
  assert.equal(h.cfg().custom, 'retain');
  const migrated = h.prefs.get('cloakfox.s.cloak_cfg_7');
  h.start();
  assert.equal(h.prefs.get('cloakfox.s.cloak_cfg_7'), migrated);
});
test('corrupt cfg rebuilds from persisted seeds with current identity', () => {
  const h = harness(); setExisting(h, legacy());
  h.prefs.set('cloakfox.s.cloak_cfg_7', '{bad json'); h.start();
  assert.equal(h.cfg()['navigator.userAgent'], ua('155.0'));
  assert.equal(h.prefs.get('cloakfox.container.7.math_seed'), seed);
});
test('divergent navigator and HTTP overrides each retain the explicit choice', () => {
  const h = harness(); setExisting(h, legacy());
  h.prefs.set('cloakfox.container.7.override.navigator.userAgent', ua('144.0'));
  h.prefs.set('cloakfox.container.7.override.headers.User-Agent', ua('145.0'));
  h.start();
  assert.equal(h.cfg()['navigator.userAgent'], ua('144.0'));
  assert.equal(h.cfg()['headers.User-Agent'], ua('145.0'));
  assert.equal(h.cfg()['navigator.appVersion'], ua('155.0').slice(8));
});

test('first master seed selects mixed OS mode; existing seeded identity remains legacy',()=>{
 const fresh=harness();fresh.start();assert.equal(fresh.prefs.get('cloakfox.container.7.persona_os_mode'),'legacy');
 const old=harness();setExisting(old,legacy());old.start();
 assert.equal(old.prefs.has('cloakfox.container.7.persona_os_mode'),false);
 assert.equal(old.context.personaOSMode(7),'legacy');
 old.context.refreshContainerConfig(7);
 assert.equal(old.prefs.get('cloakfox.container.7.math_seed'),seed);
 assert.equal(old.context.personaOSMode(7),'legacy');
});
test('host mode flows through generated keys, pinned keys, preview labels and summary',()=>{
 const sample=prng=>prng()<0.5?{userAgent:ua('146.0'),platform:'Win32',screen:{width:1920,height:1080},videoCard:{renderer:'Windows GPU'}}:
  {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0',platform:'MacIntel',screen:{width:1440,height:900},videoCard:{renderer:'Apple GPU'}};
 const h=harness('155.0.1','Darwin',sample);h.prefs.set('cloakfox.container.7.persona_source','browserforge');h.prefs.set('cloakfox.container.7.persona_os_mode','host');h.start();
 assert.match(h.cfg()['navigator.userAgent'],/Macintosh/);
 const previews=h.context.listPersonas('Darwin','host');
 for(let index=0;index<30;index++) {
  h.prefs.set('cloakfox.container.7.persona_index',index);
  const cfg=h.context.fillPersonaKeys(seed,7),summary=h.context.pickPersona(seed,'Darwin',7);
  assert.equal(cfg['navigator.platform'],'MacIntel');
  assert.equal(cfg['screen.width'],summary['screen.width']);
  assert.match(previews[index].label,/^macOS/);
 }
 h.prefs.set('cloakfox.container.7.persona_os_mode','legacy');
 const legacyList=h.context.listPersonas('Darwin');
 assert.ok(legacyList.some(p=>p.label.startsWith('Windows')));
});

test('saved 146 OS/hardware filters survive the port and invalid strings keep the legacy path', () => {
  const h = harness('157.0.1');
  h.prefs.set('cloakfox.container.7.persona_os', 'windows');
  h.prefs.set('cloakfox.container.7.persona_hardware', 'intel');
  h.context.fillPersonaKeys(seed, 7);
  assert.deepEqual(h.filters, [{os:'windows', hardware:'intel'}]);
  h.prefs.set('cloakfox.container.7.persona_os', 'invalid');
  h.prefs.set('cloakfox.container.7.persona_hardware', 'invalid');
  h.context.fillPersonaKeys(seed, 7);
  assert.equal(h.filters.length, 1);
});

test('selected recent Firefox version updates navigator, HTTP UA and appVersion together', () => {
  const h = harness('158.0.1');
  h.prefs.set('cloakfox.container.7.persona_os', 'windows');
  h.prefs.set('cloakfox.container.7.persona_browser', 'firefox');
  h.prefs.set('cloakfox.container.7.persona_version', '156');
  const cfg = h.context.fillPersonaKeys(seed, 7);
  assert.match(cfg['navigator.userAgent'], /rv:156\.0/);
  assert.match(cfg['navigator.userAgent'], /Firefox\/156\.0/);
  assert.equal(cfg['headers.User-Agent'], cfg['navigator.userAgent']);
  assert.equal(cfg['navigator.appVersion'], cfg['navigator.userAgent'].replace(/^Mozilla\//, ''));
  assert.deepEqual(h.filters, [{browser:'firefox', version:'156', os:'windows', hardware:'auto'}]);
});

test('browser identity selection is independent from the rendering engine control', () => {
  const h = harness('158.0.1');
  h.prefs.set('cloakfox.container.7.persona_os', 'windows');
  h.prefs.set('cloakfox.container.7.persona_browser', 'chrome');
  h.prefs.set('cloakfox.container.7.persona_version', '154');
  const cfg = h.context.fillPersonaKeys(seed, 7);
  assert.match(cfg['navigator.userAgent'], /Chrome\/154\.0\.0\.0/);
  assert.doesNotMatch(cfg['navigator.userAgent'], /Firefox\//);
  assert.equal(cfg['headers.User-Agent'], cfg['navigator.userAgent']);
  assert.equal(cfg['navigator.appVersion'], cfg['navigator.userAgent'].replace(/^Mozilla\//, ''));
  assert.equal(cfg['navigator.platform'], 'Win32');
});

test('timing keys vary by launch salt and seed, and preserve explicit media choices', () => {
  const h=harness();
  const a=h.context.deriveTimingSessionKey(seed, seed);
  const other=Buffer.alloc(32, 27).toString('base64');
  assert.notDeepEqual(h.context.deriveTimingSessionKey(seed,other), a);
  assert.notDeepEqual(h.context.deriveTimingSessionKey(other,seed), a);
  const before={...legacy(),'mediaDevices:enabled':false};
  setExisting(h,before);h.start();
  const cfg=h.cfg();
  assert.equal(cfg['mediaDevices:enabled'],false);
  assert.ok(cfg['timing:session_key_hi']>0);
  assert.ok(cfg['timing:session_key_lo']>0);
  h.context.refreshContainerConfig(7);
  assert.equal(h.cfg()['timing:session_key_hi'],cfg['timing:session_key_hi']);
  assert.equal(h.cfg()['timing:session_key_lo'],cfg['timing:session_key_lo']);
});

test('media exposure caps are editable without inventing devices or changing the identity', () => {
  const h=harness();h.start();
  h.context.setOverride(7,'mediaDevices:micros',2);
  h.context.refreshContainerConfig(7);
  assert.equal(h.cfg()['mediaDevices:micros'],2);
  assert.throws(()=>h.context.setOverride(7,'mediaDevices:micros',-1));
  assert.throws(()=>h.context.setOverride(7,'mediaDevices:webcams',65));
  h.context.clearOverride(7,'mediaDevices:micros');
  h.context.refreshContainerConfig(7);
  assert.equal(h.cfg()['mediaDevices:micros'],1);
});

// Snapshot the old emitted device tables independently of the new generator.
function legacyGraphics(renderer) {
  const base = {3379:16384,34076:16384,34024:16384,3386:[32767,32767],
    34921:16,36347:4096,36348:30,36349:1024,34930:16,35660:16,
    35661:32,33902:[1,1],33901:[1,1024],36183:4,7936:'Mozilla',7937:renderer};
  if (/NVIDIA/.test(renderer)) Object.assign(base,{3386:[32768,32768],36183:8});
  if (/AMD/.test(renderer)) Object.assign(base,{3386:[16384,16384],36183:8});
  if (/Intel/.test(renderer)) Object.assign(base,{3386:[16384,16384]});
  if (/Apple/.test(renderer)) Object.assign(base,{3386:[16384,16384],35661:80,36348:32});
  return {'webGl:renderer':renderer, 'webGl:parameters':base,
    'webGl2:parameters':{...base,35375:24,35380:256,32883:2048,35071:256}};
}

test('startup migrates only the exact generated legacy GPU profile without rotating identity', () => {
  for (const renderer of ['NVIDIA GTX 980','AMD Radeon','Intel UHD','Apple M1','Generic GPU']) {
    const h = harness(); const before = {...legacy(),...legacyGraphics(renderer)};
    setExisting(h,before); h.prefs.set('cloakfox.container.7.override.canvas:seed',789);
    h.start(); const after=h.cfg();
    assert.equal(after['webGl:parameters'][36347],1024,renderer);
    assert.equal(after['webGl2:parameters'][35658],4096,renderer);
    assert.equal(after['webGl2:parameters'][35657],4096,renderer);
    assert.equal(after['webGl2:parameters'][37157],renderer==='Apple M1'?128:120,renderer);
    assert.equal(after['webGl:renderer'],renderer);
    assert.equal(after['canvas:seed'],789,'explicit scalar override still wins');
    assert.equal(after['audio:seed'],before['audio:seed']);
    const saved=h.prefs.get('cloakfox.s.cloak_cfg_7'); h.start();
    assert.equal(h.prefs.get('cloakfox.s.cloak_cfg_7'),saved,'migration is idempotent');
    assert.equal(before['webGl:parameters'][36347],4096,'input was not mutated');
  }
});

test('customized, partial, and renderer-mismatched legacy GPU tables survive migration', () => {
  const variants = [
    cfg=>cfg['webGl:parameters'][3379]=8192,
    cfg=>cfg['webGl2:parameters'][3379]=8192,
    cfg=>cfg['webGl2:parameters'].custom=1,
    cfg=>delete cfg['webGl:parameters'][34921],
    cfg=>delete cfg['webGl2:parameters'],
    cfg=>cfg['webGl:renderer']='Other renderer',
    cfg=>cfg['webGl:parameters'][33901]=[1,64],
  ];
  for(const change of variants) {
    const h=harness(); const before={...legacy(),...legacyGraphics('NVIDIA GTX 980')};
    change(before);setExisting(h,before);h.start(); const after=h.cfg();
    for (const key of ['webGl:parameters','webGl2:parameters']) assert.deepEqual(after[key],before[key]);
  }
});

test('Unicode math fallback upgrades generated fonts without changing explicit font overrides', () => {
  const h = harness(); setExisting(h, legacy()); h.start();
  assert.ok(h.cfg().fonts.includes('Noto Sans Math'));
  h.prefs.set('cloakfox.container.7.override.fonts', JSON.stringify(['Arial']));
  h.start(); assert.deepEqual(Array.from(h.cfg().fonts), ['Arial']);
});


test('new containers persist fpgen while existing seeds without source retain BrowserForge', () => {
 const fresh=harness(); fresh.start();
 assert.equal(fresh.prefs.get('cloakfox.container.7.persona_source'),'fpgen');
 assert.equal(fresh.cfg()['navigator.hardwareConcurrency'],24);
 const old=harness();setExisting(old,legacy());old.start();
 assert.equal(old.prefs.has('cloakfox.container.7.persona_source'),false);
 const calls=old.fpgenFilters.length;old.context.refreshContainerConfig(7);assert.equal(old.fpgenFilters.length,calls);
 const implicit=JSON.stringify(old.context.fillPersonaKeys(seed,7));
 old.prefs.set('cloakfox.container.7.persona_source','browserforge');
 assert.equal(JSON.stringify(old.context.fillPersonaKeys(seed,7)),implicit);
});
test('explicit provider and filters are per container and rejected generation leaves publication intact', () => {
 const h=harness(); setExisting(h,legacy()); h.start();h.fpgenFilters.length=0;
 for(const [key,value] of Object.entries({source:'fpgen',os:'linux',hardware:'intel',browser:'firefox',version:'154'})) h.prefs.set(`cloakfox.container.7.persona_${key}`,value);
 const value=h.context.fillPersonaKeys(seed,7);
 assert.equal(value['navigator.hardwareConcurrency'],24);
 assert.deepEqual(h.fpgenFilters.at(-1),{os:'linux',hardware:'intel',browser:'firefox',version:'154'});
 h.context.fillPersonaKeys(seed,8);assert.equal(h.fpgenFilters.length,1);
 const previous=h.prefs.get('cloakfox.s.cloak_cfg_7');
 h.prefs.set('cloakfox.container.7.persona_hardware','impossible');
 assert.throws(()=>h.context.refreshContainerConfig(7),/fpgen/);
 assert.equal(h.prefs.get('cloakfox.s.cloak_cfg_7'),previous);
 h.prefs.set('cloakfox.container.7.persona_source','unknown');
 assert.throws(()=>h.context.fillPersonaKeys(seed,7),/source/);
});

test('legacy configuration or preview without a master seed does not acquire a new provider', () => {
 for(const setup of [h=>h.prefs.set('cloakfox.s.cloak_cfg_7',JSON.stringify(legacy())),h=>h.prefs.set('cloakfox.container.7.persona_index',3)]) {
  const h=harness();setup(h);h.start();assert.equal(h.prefs.has('cloakfox.container.7.persona_source'),false);
  assert.equal(h.context.personaSource(7),'browserforge');
 }
});
