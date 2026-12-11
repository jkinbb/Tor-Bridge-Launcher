const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TorService, AUTO_MIN_SPEED_KBPS, AUTO_REQUIRED_LOW_SPEED_SAMPLES, extractTraceIp, isControlErrorLine, parseExitRelayStats, shouldRotateAutoCircuit, socksProxyUrl } = require('../src/main/tor-service');

function service() {
  return new TorService({ runtimeRoot: '/not-used-in-test' });
}

test('does not treat a circuit identifier beginning with 5 as a ControlPort error', () => {
  assert.equal(isControlErrorLine('5 BUILT $FINGERPRINT~Relay PURPOSE=GENERAL'), false);
  assert.equal(isControlErrorLine('551 Unrecognized command'), true);
});

test('extracts the IPv4 exit address from a Tor trace response', () => {
  assert.equal(extractTraceIp('fl=29f154\nh=www.cloudflare.com\nip=94.72.104.135\nts=1\n'), '94.72.104.135');
  assert.equal(extractTraceIp('ip=not-an-ip\n'), null);
});

test('counts current usable exit relays by country and excludes BadExit', () => {
  const result = parseExitRelayStats({
    relays: [
      { country: 'de', flags: ['Exit', 'Fast'], consensus_weight: 8000 },
      { country: 'DE', flags: ['Exit'], consensus_weight: 2000 },
      { country: 'ca', flags: ['Exit', 'BadExit'], consensus_weight: 9000 },
      { country: 'us', flags: ['Guard', 'Fast'], consensus_weight: 5000 },
      { country: '??', flags: ['Exit'], consensus_weight: 5000 },
    ],
  }, '2026-08-18T00:00:00.000Z');

  assert.equal(result.fetchedAt, '2026-08-18T00:00:00.000Z');
  assert.equal(result.totalRelays, 2);
  assert.deepEqual(result.countries, { DE: { count: 2, bandwidth: 10000 } });
});

test('accepts an obfs4 bridge with the Bridge prefix', () => {
  const result = service().validateBridgeLines('Bridge obfs4 203.0.113.10:443 0123456789ABCDEF0123456789ABCDEF01234567 cert=abc iat-mode=0');
  assert.equal(result.length, 1);
  assert.match(result[0], /^Bridge obfs4 /);
});

test('adds a Bridge prefix when the user omits it', () => {
  const result = service().validateBridgeLines('198.51.100.9:9001 0123456789ABCDEF0123456789ABCDEF01234567');
  assert.equal(result[0], 'Bridge 198.51.100.9:9001 0123456789ABCDEF0123456789ABCDEF01234567');
});

test('rejects a malformed bridge address', () => {
  assert.throws(() => service().validateBridgeLines('obfs4 no-port'), /Could not parse bridge line/);
});

test('limits the number of bridge lines', () => {
  const input = Array.from({ length: 21 }, (_, index) => `Bridge 203.0.113.${index + 1}:443 0123456789ABCDEF0123456789ABCDEF01234567`).join('\n');
  assert.throws(() => service().validateBridgeLines(input), /No more than 20/);
});

test('discovers an external Expert Bundle and builds an isolated torrc for it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tor-launcher-'));
  const bundleRoot = path.join(root, 'tor-expert-bundle');
  const torDirectory = path.join(bundleRoot, 'tor');
  const dataDirectory = path.join(bundleRoot, 'data');
  const runtimeRoot = path.join(root, 'runtime');
  fs.mkdirSync(path.join(torDirectory, 'pluggable_transports'), { recursive: true });
  fs.mkdirSync(dataDirectory, { recursive: true });
  fs.writeFileSync(path.join(torDirectory, 'tor.exe'), 'stub');
  fs.writeFileSync(path.join(torDirectory, 'pluggable_transports', 'lyrebird.exe'), 'stub');
  fs.writeFileSync(path.join(torDirectory, 'pluggable_transports', 'conjure-client.exe'), 'stub');
  fs.writeFileSync(path.join(dataDirectory, 'geoip'), '16777216,16777471,AU\n');
  fs.writeFileSync(path.join(dataDirectory, 'geoip6'), '# stub\n');
  const instance = new TorService({ runtimeRoot });
  const bundle = instance.validateBundlePath(bundleRoot);
  assert.equal(bundle.root, bundleRoot);
  assert.equal(instance.validateBundlePath(torDirectory).root, bundleRoot);
  assert.deepEqual(instance.discoverNearbyBundles(root).map((item) => item.root), [bundleRoot]);
  const bridgeLines = instance.validateBridgeLines('Bridge obfs4 203.0.113.10:443 0123456789ABCDEF0123456789ABCDEF01234567 cert=abc iat-mode=0');
  const torrc = instance.buildTorrc({ bridgeLines, bundle, mode: 'static', exitCountry: 'DE' });
  const content = fs.readFileSync(torrc, 'utf8');
  assert.match(content, /SocksPort 127\.0\.0\.1:19050 NoIsolateSOCKSAuth/);
  assert.doesNotMatch(content, /PreferSOCKSNoAuth/);
  assert.match(content, /MaxCircuitDirtiness 86400/);
  assert.match(content, /NewCircuitPeriod 86400/);
  assert.match(content, /ConfluxEnabled 0/);
  assert.match(content, /ExitNodes \{de\}/);
  assert.match(content, /ControlPort 127\.0\.0\.1:19051/);
  assert.match(content, /CookieAuthentication 1/);
  assert.match(content, /UseBridges 1/);
  assert.match(content, /ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec pluggable_transports\/lyrebird\.exe/);
  assert.doesNotMatch(content, /ClientTransportPlugin .*".*lyrebird\.exe"/);
  assert.doesNotMatch(content, /^Log\s+/m);

  const snowflakeLines = instance.validateBridgeLines('Bridge snowflake 192.0.2.10:80 0123456789ABCDEF0123456789ABCDEF01234567');
  const snowflakeContent = fs.readFileSync(instance.buildTorrc({ bridgeLines: snowflakeLines, bundle, mode: 'static' }), 'utf8');
  assert.match(snowflakeContent, /ClientTransportPlugin snowflake exec pluggable_transports\/lyrebird\.exe/);

  const conjureLines = instance.validateBridgeLines('Bridge conjure 192.0.2.11:443 0123456789ABCDEF0123456789ABCDEF01234567');
  const conjureContent = fs.readFileSync(instance.buildTorrc({ bridgeLines: conjureLines, bundle, mode: 'static' }), 'utf8');
  assert.match(conjureContent, /ClientTransportPlugin conjure exec pluggable_transports\/conjure-client\.exe -registerURL https:\/\/registration\.refraction\.network\/api/);

  const autoTorrc = instance.buildTorrc({ bridgeLines, bundle, mode: 'auto', exitCountry: 'DE' });
  const autoContent = fs.readFileSync(autoTorrc, 'utf8');
  assert.match(autoContent, /SocksPort 127\.0\.0\.1:19050 IsolateSOCKSAuth/);
  assert.doesNotMatch(autoContent, /NoIsolateSOCKSAuth/);
  assert.doesNotMatch(autoContent, /MaxCircuitDirtiness 86400/);
  assert.doesNotMatch(autoContent, /NewCircuitPeriod 86400/);
  assert.doesNotMatch(autoContent, /ExitNodes/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('keeps static mode free of background checks and keeps scheduled checks only in auto mode', () => {
  const staticInstance = service();
  staticInstance.mode = 'static';
  staticInstance.startTimers();
  assert.equal(staticInstance.probeTimer, null);
  assert.equal(staticInstance.autoTimer, null);

  const autoInstance = service();
  autoInstance.mode = 'auto';
  autoInstance.startTimers();
  assert.notEqual(autoInstance.probeTimer, null);
  assert.notEqual(autoInstance.autoTimer, null);
  autoInstance.stopTimers();
});

test('uses SOCKS5h so launcher DNS lookups are delegated to Tor', () => {
  assert.equal(socksProxyUrl(19050), 'socks5h://127.0.0.1:19050');
});

test('uses only confirmed low speed and probe errors when deciding whether auto-mode should rotate', () => {
  const lowSpeed = { ok: true, latencyMs: 1, speedKbps: AUTO_MIN_SPEED_KBPS - 1 };
  assert.equal(shouldRotateAutoCircuit({ ok: true, latencyMs: 9000, speedKbps: AUTO_MIN_SPEED_KBPS }, 0), false);
  assert.equal(shouldRotateAutoCircuit(lowSpeed, AUTO_REQUIRED_LOW_SPEED_SAMPLES - 1), false);
  assert.equal(shouldRotateAutoCircuit(lowSpeed, AUTO_REQUIRED_LOW_SPEED_SAMPLES), true);
  assert.equal(shouldRotateAutoCircuit({ ok: false, latencyMs: null, speedKbps: null }, 0), true);
});

test('keeps the route after one low-speed sample and runs another probe', async () => {
  const instance = service();
  instance.latestSample = { ok: true, latencyMs: 1000, speedKbps: AUTO_MIN_SPEED_KBPS - 1 };
  instance.lowSpeedSampleCount = AUTO_REQUIRED_LOW_SPEED_SAMPLES - 1;
  let requested = false;
  instance.requestNewCircuit = async () => { requested = true; };
  const expected = { ok: true, speedKbps: AUTO_MIN_SPEED_KBPS + 20 };
  instance.probe = async () => expected;

  const result = await instance.autoMaintain();
  assert.equal(requested, false);
  assert.equal(result, expected);
});

test('uses the new-circuit result directly after auto-mode detects a degraded route', async () => {
  const instance = service();
  instance.latestSample = { ok: false, latencyMs: null, speedKbps: null };
  let automaticOption;
  let probeCalls = 0;
  const newSample = { ok: true, latencyMs: 120, speedKbps: 900 };
  instance.requestNewCircuit = async (options) => {
    automaticOption = options;
    return newSample;
  };
  instance.probe = async () => {
    probeCalls += 1;
    return newSample;
  };

  const result = await instance.autoMaintain();
  assert.deepEqual(automaticOption, { automatic: true });
  assert.equal(probeCalls, 0);
  assert.equal(result, newSample);
});

test('masks bridge credentials in the diagnostic report', () => {
  const instance = service();
  instance.recordLog('error', 'Bridge obfs4 203.0.113.10:443 ABCDEF cert=secret-value iat-mode=0');
  const report = instance.getDiagnosticReport();
  assert.match(report, /Bridge <redacted>/);
  assert.doesNotMatch(report, /secret-value/);
  assert.doesNotMatch(report, /203\.0\.113\.10/);
});

test('keeps raw Tor warnings in diagnostics instead of forwarding them as user-facing notices', () => {
  const events = [];
  const instance = new TorService({ runtimeRoot: '/not-used-in-test', onEvent: (event) => events.push(event) });
  instance.consumeTorOutput('Aug 19 20:28:38.000 [warn] Your application is giving Tor only an IP address.\n');
  assert.equal(events.some((event) => event.type === 'notice'), false);
  assert.equal(instance.logEntries.at(-1).level, 'error');
  assert.match(instance.logEntries.at(-1).message, /only an IP address/);
});

test('waits for a 100 percent Tor bootstrap before considering the connection ready', async () => {
  const instance = service();
  const waiting = instance.waitForBootstrap(1000);
  instance.consumeTorOutput('Aug 18 18:54:24.000 [notice] Bootstrapped 100% (done): Done\n');
  await waiting;
  assert.equal(instance.bootstrapProgress, 100);
});

test('buffers a bootstrap line split across output chunks', async () => {
  const instance = service();
  const waiting = instance.waitForBootstrap(1000);
  instance.consumeTorOutput('Aug 18 18:54:24.000 [notice] Bootstrapped 10');
  assert.equal(instance.bootstrapProgress, 0);
  instance.consumeTorOutput('0% (done): Done\n');
  await waiting;
  assert.equal(instance.bootstrapProgress, 100);
});

test('flushes a trailing partial line without a newline', () => {
  const instance = service();
  instance.consumeTorOutput('Aug 18 18:54:24.000 [notice] Bootstrapped 100% (done): Done');
  assert.equal(instance.bootstrapProgress, 0);
  instance.flushTorOutput();
  assert.equal(instance.bootstrapProgress, 100);
});

test('joins concurrent probes instead of running them in parallel', async () => {
  const instance = service();
  let calls = 0;
  const sample = { ok: true, speedKbps: 900 };
  instance.probeInternal = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return sample;
  };
  const [first, second] = await Promise.all([instance.probe(), instance.probe()]);
  assert.equal(calls, 1);
  assert.equal(first, sample);
  assert.equal(second, sample);
  // After the in-flight probe settles the next call really runs again.
  await instance.probe();
  assert.equal(calls, 2);
});

test('joins concurrent new-circuit requests and rejects start while running', async () => {
  const instance = service();
  let circuitCalls = 0;
  instance.requestNewCircuitInternal = async () => {
    circuitCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { ok: true };
  };
  await Promise.all([instance.requestNewCircuit(), instance.requestNewCircuit({ automatic: true })]);
  assert.equal(circuitCalls, 1);

  let startCalls = 0;
  instance.startInternal = async () => {
    startCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { joined: true };
  };
  const [firstStart, secondStart] = await Promise.all([instance.start({}), instance.start({})]);
  assert.equal(startCalls, 1);
  assert.deepEqual(firstStart, { joined: true });
  assert.deepEqual(secondStart, { joined: true });

  instance.lifecycleState = 'running';
  await assert.rejects(instance.start({}), /Tor is already running/);
});

test('returns to stopped when the Tor executable cannot be launched', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tor-launcher-bad-'));
  try {
    const bundleRoot = path.join(root, 'bundle');
    fs.mkdirSync(path.join(bundleRoot, 'tor'), { recursive: true });
    fs.mkdirSync(path.join(bundleRoot, 'data'), { recursive: true });
    // An empty tor.exe: spawn fails immediately instead of starting Tor.
    fs.writeFileSync(path.join(bundleRoot, 'tor', 'tor.exe'), '');
    fs.writeFileSync(path.join(bundleRoot, 'data', 'geoip'), '16777216,16777471,AU\n');
    fs.writeFileSync(path.join(bundleRoot, 'data', 'geoip6'), '# stub\n');
    const instance = new TorService({ runtimeRoot: path.join(root, 'runtime') });
    await assert.rejects(instance.start({ bundlePath: bundleRoot }));
    assert.equal(instance.lifecycleState, 'stopped');
    assert.equal(instance.status.running, false);
    assert.equal(instance.process, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
