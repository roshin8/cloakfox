import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const config = readFileSync(new URL('../../settings/cloakfox.cfg', import.meta.url), 'utf8');
// AutoConfig pref() writes the user branch; defaultPref() writes only defaults.
// A new context models each startup; the saved user branch survives restart.
function startup(saved = {}) {
  const user = { ...saved };
  const defaults = {};
  const locked = {};
  vm.runInNewContext(config, {
    lockPref: (key, value) => { locked[key] = value; },
    pref: (key, value) => { user[key] = value; },
    defaultPref: (key, value) => { defaults[key] = value; },
  });
  return { user, defaults, effective: { ...defaults, ...user, ...locked } };
}

test('fresh profiles enable URL protection and avoid outgoing search suggestions', () => {
  const { effective } = startup();
  for (const key of ['browser.safebrowsing.malware.enabled',
    'browser.safebrowsing.phishing.enabled', 'dom.security.https_only_mode']) {
    assert.equal(effective[key], true, key);
  }
  assert.equal(effective['browser.search.suggest.enabled'], false);
  assert.equal(effective['browser.urlbar.suggest.searches'], false);
});

test('ordinary browser choices survive two startups including protective exceptions and search opt-in', () => {
  const choices = {
    'browser.safebrowsing.malware.enabled': false,
    'browser.safebrowsing.phishing.enabled': false,
    'dom.security.https_only_mode': false,
    'browser.search.suggest.enabled': true,
    'browser.urlbar.suggest.searches': true,
    'browser.urlbar.suggest.history': false,
    'browser.urlbar.suggest.bookmark': false,
    'browser.urlbar.suggest.topsites': false,
    'browser.urlbar.maxRichResults': 4,
    'browser.newtabpage.enabled': false,
    'browser.newtabpage.activity-stream.feeds.topsites': false,
    'signon.rememberSignons': false,
    'browser.formfill.enable': false,
    'reader.parse-on-load.enabled': false,
    'browser.tabs.warnOnClose': false,
    'browser.tabs.tabmanager.enabled': false,
    'layout.spellcheckDefault': 2,
    'ui.prefersReducedMotion': 1,
    'privacy.userContext.ui.enabled': false,
    'browser.uiCustomization.state': '{"placements":{}}',
  };
  let profile = startup(choices);
  profile = startup(profile.user);
  for (const [key, value] of Object.entries(choices)) {
    assert.equal(profile.effective[key], value, key);
  }
});

test('native OS reduced-motion choice is not overridden on a fresh profile', () => {
  assert.equal(startup().effective['ui.prefersReducedMotion'], undefined);
});

test('mandatory RFP and container invariants are restored at startup', () => {
  const { effective } = startup({
    'privacy.resistFingerprinting': true,
    'privacy.userContext.enabled': false,
  });
  assert.equal(effective['privacy.resistFingerprinting'], false);
  assert.equal(effective['privacy.userContext.enabled'], true);
});

test('native exact-host routing defaults on while an explicit opt-out survives restart', () => {
  const key = 'privacy.containers.switchDuringNavigation.enabled';
  assert.equal(startup().effective[key], true);
  const first = startup({ [key]: false });
  assert.equal(startup(first.user).effective[key], false);
});

test('ads, widgets and reporting stay off even with saved opt-ins', () => {
  const keys = [
    'browser.newtabpage.activity-stream.showSponsoredTopSites',
    'browser.newtabpage.activity-stream.widgets.enabled',
    'browser.newtabpage.activity-stream.feeds.adsfeed',
    'browser.newtabpage.activity-stream.feeds.section.topstories',
    'browser.newtabpage.activity-stream.telemetry.privatePing.enabled',
    'browser.urlbar.suggest.quicksuggest.sponsored',
    'browser.vpn_promo.enabled',
    'datareporting.healthreport.uploadEnabled',
    'datareporting.usage.uploadEnabled',
    'toolkit.telemetry.enabled',
  ];
  const saved = Object.fromEntries(keys.map(key => [key, true]));
  for (const { effective } of [startup(), startup(saved)]) {
    for (const key of keys) assert.equal(effective[key], false, key);
    assert.equal(effective['browser.newtabpage.enabled'], true);
    for (const id of ['onboarding', 'cfr', 'messaging-experiments']) {
      const config = effective['browser.newtabpage.activity-stream.asrouter.providers.' + id];
      assert.equal(JSON.parse(config).enabled, false, id);
    }
  }
});
