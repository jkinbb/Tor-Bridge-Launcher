const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const https = require('node:https');
const { SocksProxyAgent } = require('socks-proxy-agent');

const DEFAULT_SOCKS_PORT = 19050;
const DEFAULT_CONTROL_PORT = 19051;
const PROBE_URL = 'https://speed.cloudflare.com/__down?bytes=300000';
const EXIT_TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace';
const ONIONOO_EXIT_DETAILS_URL = 'https://onionoo.torproject.org/details?type=relay&running=true&flag=Exit&fields=country,flags,consensus_weight';
const EXIT_RELAY_STATS_TTL_MS = 10 * 60 * 1000;
const AUTO_MIN_SPEED_KBPS = 500;
const AUTO_REQUIRED_LOW_SPEED_SAMPLES = 2;

function quoteTorPath(value) {
  return `"${value.replace(/\\/g, '/').replace(/"/g, '\\"')}"`;
}

function ipToNumber(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3]);
}

function countryFlag(code) {
  if (!/^[A-Z]{2}$/.test(code || '')) return '🌐';
  return String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)));
}

function extractTraceIp(body) {
  const value = String(body || '').match(/^ip=([^\r\n]+)$/m)?.[1]?.trim() || '';
  return ipToNumber(value) === null ? null : value;
}

function parseExitRelayStats(payload, fetchedAt = new Date().toISOString()) {
  if (!payload || !Array.isArray(payload.relays)) throw new Error('Onionoo returned a response without a relay list.');
  const countries = {};
  let totalRelays = 0;

  for (const relay of payload.relays) {
    const flags = Array.isArray(relay.flags) ? relay.flags : [];
    if (!flags.includes('Exit') || flags.includes('BadExit')) continue;
    const countryCode = String(relay.country || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) continue;
    const bandwidth = Number(relay.consensus_weight ?? 0);
    const country = countries[countryCode] || { count: 0, bandwidth: 0 };
    country.count += 1;
    country.bandwidth += Number.isFinite(bandwidth) && bandwidth > 0 ? bandwidth : 0;
    countries[countryCode] = country;
    totalRelays += 1;
  }

  return { fetchedAt, totalRelays, countries };
}

function socksProxyUrl(port) {
  return `socks5h://127.0.0.1:${port}`;
}

function shouldRotateAutoCircuit(sample, lowSpeedSampleCount = 0) {
  if (!sample?.ok) return true;
  return Number.isFinite(sample.speedKbps)
    && sample.speedKbps < AUTO_MIN_SPEED_KBPS
    && lowSpeedSampleCount >= AUTO_REQUIRED_LOW_SPEED_SAMPLES;
}

function isControlErrorLine(line) {
  return /^5\d\d(?:[ -]|$)/.test(String(line || ''));
}

function redactDiagnosticText(value) {
  return String(value || '')
    .replace(/^(\s*Bridge\s+).+$/gim, '$1<redacted>')
    .replace(/\b(cert|iat-mode)=\S+/gi, '$1=<redacted>')
    .replace(/\$[A-F0-9]{40}/gi, '$<fingerprint>')
    .replace(/[A-Za-z]:\\\\Users\\\\[^\\\\\s]+/gi, 'C:\\Users\\<user>');
}

class TorService {
  constructor({ runtimeRoot, onEvent = () => {} }) {
    this.runtimeRoot = runtimeRoot;
    this.onEvent = onEvent;
    this.process = null;
    this.bundle = null;
    this.socksPort = DEFAULT_SOCKS_PORT;
    this.controlPort = DEFAULT_CONTROL_PORT;
    this.cookiePath = path.join(runtimeRoot, 'data', 'control_auth_cookie');
    this.logPath = path.join(runtimeRoot, 'tor.log');
    this.mode = 'static';
    this.exitCountry = '';
    this.geoRanges = null;
    this.latestSample = null;
    this.samples = [];
    this.probeTimer = null;
    this.autoTimer = null;
    this.lastNewnym = 0;
    this.lowSpeedSampleCount = 0;
    this.bootstrapProgress = 0;
    this.bootstrapWaiter = null;
    this.logEntries = [];
    this.exitRelayStats = null;
    this.lifecycleState = 'stopped';
    this.startPromise = null;
    this.stopPromise = null;
    this.probePromise = null;
    this.newCircuitPromise = null;
    this.outputBuffer = '';
    this.recordLog('info', 'Launcher is ready. Waiting for Tor Expert Bundle selection.');
  }

  recordLog(level, message, source = 'launcher') {
    const entry = {
      at: new Date().toISOString(),
      level,
      source,
      message: redactDiagnosticText(message).slice(0, 4000),
    };
    this.logEntries = [...this.logEntries, entry].slice(-300);
    this.onEvent({ type: 'log', entry });
    return entry;
  }

  getDiagnosticReport() {
    const bundleName = this.bundle?.root ? path.basename(this.bundle.root) : 'not selected';
    const summary = [
      'Tor Bridge Launcher — local diagnostic report',
      `Created: ${new Date().toISOString()}`,
      `Status: ${this.process && !this.process.killed ? 'running' : 'stopped'}`,
      `Mode: ${this.mode}`,
      `Expert Bundle: ${redactDiagnosticText(bundleName)}`,
      `SOCKS5: 127.0.0.1:${this.socksPort}`,
      `ControlPort: 127.0.0.1:${this.controlPort}`,
      'Bridges, certificates, and fingerprints are masked in this report.',
      '',
      '--- LOG ---',
    ];
    const rows = this.logEntries.map((entry) => `${entry.at} [${entry.source}/${entry.level.toUpperCase()}] ${entry.message}`);
    return `${[...summary, ...rows].join('\n')}\n`;
  }

  get status() {
    return {
      running: this.lifecycleState === 'running' && Boolean(this.process && !this.process.killed),
      lifecycleState: this.lifecycleState,
      socksPort: this.socksPort,
      controlPort: this.controlPort,
      mode: this.mode,
      exitCountry: this.exitCountry,
      bundle: this.bundle ? { root: this.bundle.root, torDirectory: this.bundle.torDirectory } : null,
      sample: this.latestSample,
      samples: this.samples,
      exitRelayStats: this.exitRelayStats,
    };
  }

  validateBundlePath(selectedPath) {
    if (!selectedPath) throw new Error('Choose a folder containing an extracted Tor Expert Bundle.');
    const selected = path.resolve(selectedPath);
    const variants = [
      { root: selected, torDirectory: path.join(selected, 'tor'), dataDirectory: path.join(selected, 'data') },
      { root: path.dirname(selected), torDirectory: selected, dataDirectory: path.join(path.dirname(selected), 'data') },
    ];
    for (const candidate of variants) {
      const torExecutable = path.join(candidate.torDirectory, 'tor.exe');
      const geoip = path.join(candidate.dataDirectory, 'geoip');
      const geoip6 = path.join(candidate.dataDirectory, 'geoip6');
      if (fs.existsSync(torExecutable) && fs.existsSync(geoip) && fs.existsSync(geoip6)) {
        return {
          ...candidate,
          torExecutable,
          geoip,
          geoip6,
          transportExecutable: path.join(candidate.torDirectory, 'pluggable_transports', 'lyrebird.exe'),
          conjureExecutable: path.join(candidate.torDirectory, 'pluggable_transports', 'conjure-client.exe'),
        };
      }
    }
    throw new Error('No valid Tor Expert Bundle was found in the selected folder. Required files: tor\\tor.exe, data\\geoip, and data\\geoip6.');
  }

  discoverNearbyBundles(baseDirectory) {
    const candidates = [baseDirectory];
    try {
      for (const entry of fs.readdirSync(baseDirectory, { withFileTypes: true })) {
        if (entry.isDirectory()) candidates.push(path.join(baseDirectory, entry.name));
      }
    } catch {
      return [];
    }
    const discovered = [];
    for (const candidate of candidates) {
      try {
        const bundle = this.validateBundlePath(candidate);
        if (!discovered.some((item) => item.root === bundle.root)) discovered.push(bundle);
      } catch {
        // This folder is not an Expert Bundle and is ignored.
      }
    }
    return discovered;
  }

  validateBridgeLines(input) {
    const lines = String(input || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length > 20) throw new Error('No more than 20 bridge lines can be added.');

    return lines.map((line) => {
      const normalized = line.startsWith('Bridge ') ? line : `Bridge ${line}`;
      if (normalized.length > 2000 || /[\0]/.test(normalized)) {
        throw new Error('A bridge line contains unsupported characters or is too long.');
      }
      if (!/^Bridge\s+(?:[a-z0-9_-]+\s+)?(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9._-]+):\d{1,5}(?:\s+.+)?$/i.test(normalized)) {
        throw new Error(`Could not parse bridge line: ${line.slice(0, 90)}`);
      }
      return normalized;
    });
  }

  buildTorrc({ bridgeLines, bundle, mode, exitCountry = '' }) {
    const staticMode = mode === 'static';
    const selectedExit = String(exitCountry || '').trim().toUpperCase();
    if (selectedExit && !/^[A-Z]{2}$/.test(selectedExit)) throw new Error('Choose a country from the list or leave exit selection unrestricted.');
    const dataDirectory = path.join(this.runtimeRoot, 'data');
    const torrcPath = path.join(this.runtimeRoot, 'torrc');
    const entries = [
      '# Generated by Tor Bridge Launcher. Do not edit while the launcher is running.',
      `DataDirectory ${quoteTorPath(dataDirectory)}`,
      `GeoIPFile ${quoteTorPath(bundle.geoip)}`,
      `GeoIPv6File ${quoteTorPath(bundle.geoip6)}`,
      `SocksPort 127.0.0.1:${this.socksPort} ${staticMode ? 'NoIsolateSOCKSAuth' : 'IsolateSOCKSAuth'}`,
      ...(staticMode ? ['MaxCircuitDirtiness 86400', 'NewCircuitPeriod 86400', 'ConfluxEnabled 0'] : []),
      ...(staticMode && selectedExit ? [`ExitNodes {${selectedExit.toLowerCase()}}`] : []),
      `ControlPort 127.0.0.1:${this.controlPort}`,
      'CookieAuthentication 1',
      `CookieAuthFile ${quoteTorPath(this.cookiePath)}`,
      'ClientOnly 1',
      'DisableNetwork 0',
    ];

    if (bridgeLines.length) {
      const text = bridgeLines.join('\n').toLowerCase();
      const lyrebirdTransports = ['meek_lite', 'obfs2', 'obfs3', 'obfs4', 'scramblesuit', 'webtunnel'];
      entries.push('UseBridges 1');
      if (lyrebirdTransports.some((transport) => new RegExp(`\\b${transport}\\b`).test(text))) {
        if (!fs.existsSync(bundle.transportExecutable)) throw new Error('lyrebird.exe for the specified bridge was not found in the selected Expert Bundle.');
        entries.push('ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec pluggable_transports/lyrebird.exe');
      }
      if (/\bsnowflake\b/.test(text)) {
        if (!fs.existsSync(bundle.transportExecutable)) throw new Error('lyrebird.exe for Snowflake was not found in the selected Expert Bundle.');
        entries.push('ClientTransportPlugin snowflake exec pluggable_transports/lyrebird.exe');
      }
      if (/\bconjure\b/.test(text)) {
        if (!fs.existsSync(bundle.conjureExecutable)) throw new Error('conjure-client.exe for the specified bridge was not found in the selected Expert Bundle.');
        entries.push('ClientTransportPlugin conjure exec pluggable_transports/conjure-client.exe -registerURL https://registration.refraction.network/api');
      }
      entries.push(...bridgeLines);
    }

    fs.mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
    fs.writeFileSync(torrcPath, `${entries.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
    return torrcPath;
  }

  async start(settings = {}) {
    if (this.lifecycleState === 'starting' && this.startPromise) return this.startPromise;
    if (this.lifecycleState === 'running') throw new Error('Tor is already running.');
    if (this.lifecycleState === 'stopping') throw new Error('Tor is stopping. Try again in a moment.');
    if (this.process && !this.process.killed) throw new Error('Tor is already running.');
    this.lifecycleState = 'starting';
    this.startPromise = this.startInternal(settings);
    try {
      return await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  async startInternal({ bridges = '', mode = 'static', bundlePath = '', exitCountry = '' } = {}) {
    try {
      const bundle = this.validateBundlePath(bundlePath);
      this.bundle = bundle;
      this.geoRanges = null;
      this.recordLog('info', `External Tor Expert Bundle selected: ${bundle.root}`);

      fs.mkdirSync(this.runtimeRoot, { recursive: true, mode: 0o700 });
      const bridgeLines = this.validateBridgeLines(bridges);
      this.mode = mode === 'auto' ? 'auto' : 'static';
      this.exitCountry = this.mode === 'static' ? String(exitCountry || '').trim().toUpperCase() : '';
      const torrcPath = this.buildTorrc({ bridgeLines, bundle, mode: this.mode, exitCountry: this.exitCountry });
      this.bootstrapProgress = 0;
      this.outputBuffer = '';
      this.onEvent({ type: 'state', state: 'starting', message: 'Starting Tor and connecting to the network…' });

      const child = spawn(bundle.torExecutable, ['-f', torrcPath], {
        windowsHide: true,
        cwd: bundle.torDirectory,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.process = child;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => this.consumeTorOutput(chunk));
      child.stderr.on('data', (chunk) => this.consumeTorOutput(chunk));

      let terminated = false;
      const handleTermination = (code, error) => {
        if (terminated || this.process !== child) return;
        terminated = true;
        this.flushTorOutput();
        this.process = null;
        this.stopTimers();
        const intendedStop = this.lifecycleState === 'stopping';
        if (this.lifecycleState === 'starting' || this.lifecycleState === 'running' || intendedStop) this.lifecycleState = 'stopped';
        if (this.bootstrapWaiter) {
          clearTimeout(this.bootstrapWaiter.timer);
          this.bootstrapWaiter.reject(new Error('Tor stopped before the connection finished.'));
          this.bootstrapWaiter = null;
        }
        const message = error
          ? `Tor stopped: ${error.message}`
          : `Tor stopped${code === 0 ? '' : ` (code ${code ?? 'unknown'})`}.`;
        this.recordLog(intendedStop || code === 0 ? 'info' : 'error', message, 'tor');
        this.onEvent({ type: 'state', state: 'stopped', message });
      };
      child.once('error', (error) => handleTermination(null, error));
      child.once('close', (code) => handleTermination(code));

      await this.waitForControlPort(65000);
      if (this.process !== child) throw new Error('Tor stopped before the connection finished.');
      this.onEvent({ type: 'state', state: 'starting', message: 'Tor started; waiting for circuit construction (0–100%)…' });
      await this.waitForBootstrap(180000);
      if (this.process !== child) throw new Error('Tor stopped before the connection finished.');
      this.onEvent({ type: 'state', state: 'connected', message: 'Tor is ready. The local SOCKS5 proxy is available to the browser.' });
      await this.probe().catch((error) => this.onEvent({ type: 'notice', message: `Tor connected, but the first test did not finish: ${error.message}` }));
      if (this.process !== child) throw new Error('Tor stopped before the connection finished.');
      this.lifecycleState = 'running';
      this.startTimers();
      return this.status;
    } catch (error) {
      // A half-started process must not survive a failed start: without this,
      // a bootstrap timeout left Tor running with no timers and no way back
      // through the UI (a second Connect used to return a stale status).
      try {
        if (this.process) await this.stop();
      } catch {
        // Preserve the original startup error below.
      }
      if (this.lifecycleState === 'starting' && !this.process) this.lifecycleState = 'stopped';
      throw error;
    }
  }

  consumeTorOutput(text) {
    // Pipe chunks are arbitrary byte ranges: keep an incomplete trailing
    // line buffered instead of parsing (and losing) partial lines.
    this.outputBuffer += String(text ?? '');
    const lines = this.outputBuffer.split('\n');
    this.outputBuffer = lines.pop() || '';
    for (const line of lines) this.consumeTorLine(line);
  }

  flushTorOutput() {
    if (!this.outputBuffer) return;
    const line = this.outputBuffer;
    this.outputBuffer = '';
    this.consumeTorLine(line);
  }

  consumeTorLine(rawLine) {
    const line = String(rawLine).trim();
    if (!line) return;
    const level = /\[(?:err|warn)\]/i.test(line) ? 'error' : 'info';
    this.recordLog(level, line, 'tor');
    const bootstrap = line.match(/Bootstrapped\s+(\d+)%\s+\(([^)]+)\):\s*(.+)/i);
    if (bootstrap) {
      this.bootstrapProgress = Number(bootstrap[1]);
      this.onEvent({ type: 'bootstrap', progress: this.bootstrapProgress, phase: bootstrap[2], message: bootstrap[3] });
      if (this.bootstrapProgress >= 100 && this.bootstrapWaiter) {
        clearTimeout(this.bootstrapWaiter.timer);
        this.bootstrapWaiter.resolve();
        this.bootstrapWaiter = null;
      }
    }
    // Raw Tor warnings are technical log data. They must not replace the user-facing
    // connection status, because a non-fatal warning can remain on screen after Tor is ready.
  }

  waitForBootstrap(timeoutMs) {
    if (this.bootstrapProgress >= 100) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        if (this.bootstrapWaiter === waiter) this.bootstrapWaiter = null;
        reject(new Error('Tor did not finish building a circuit in time. Check the bridge or network.'));
      }, timeoutMs);
      this.bootstrapWaiter = waiter;
    });
  }

  async stop() {
    if (this.lifecycleState === 'stopping' && this.stopPromise) return this.stopPromise;
    this.recordLog('info', 'Tor stop was requested.');
    this.stopTimers();
    const current = this.process;
    if (!current) {
      this.lifecycleState = 'stopped';
      return this.status;
    }
    this.lifecycleState = 'stopping';
    this.stopPromise = (async () => {
      try {
        try {
          await this.controlCommand('SIGNAL SHUTDOWN', 2500);
        } catch {
          // Fall through to the kill escalation below.
        }
        // Graceful first, then SIGTERM, then SIGKILL; wait for the process
        // to actually exit instead of reporting "stopped" optimistically.
        for (const signal of [null, 'SIGTERM', 'SIGKILL']) {
          if (!this.process) break;
          if (signal) {
            try {
              current.kill(signal);
            } catch {
              // The process may have exited between the check and the kill.
            }
          }
          try {
            await this.waitForStopped(3000);
            break;
          } catch (error) {
            if (signal === 'SIGKILL') throw error;
          }
        }
      } finally {
        this.lifecycleState = this.process
          ? (this.bootstrapProgress >= 100 ? 'running' : 'starting')
          : 'stopped';
        this.stopPromise = null;
      }
      return this.status;
    })();
    return this.stopPromise;
  }

  async waitForStopped(timeoutMs = 12000) {
    const deadline = Date.now() + timeoutMs;
    while (this.process && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 120));
    if (this.process) throw new Error('Tor did not stop in time. Stop it manually and try again.');
  }

  async restart(settings) {
    this.recordLog('info', 'Applying a new exit country: restarting Tor.');
    await this.stop();
    await this.waitForStopped();
    return this.start(settings);
  }

  stopTimers() {
    clearInterval(this.probeTimer);
    clearInterval(this.autoTimer);
    this.probeTimer = null;
    this.autoTimer = null;
  }

  startTimers() {
    this.stopTimers();
    // Static mode must not create background traffic or touch a stable circuit.
    // It only performs the initial check and checks explicitly requested by the user.
    if (this.mode !== 'auto') return;
    this.probeTimer = setInterval(() => this.probe().catch(() => {}), 60000);
    this.autoTimer = setInterval(() => this.autoMaintain().catch(() => {}), 180000);
  }

  async autoMaintain() {
    // Do not rotate the circuit out from under a probe that is still in
    // flight; the next scheduled pass will act on its result.
    if (this.probePromise) return this.probePromise;
    if (this.newCircuitPromise) return this.newCircuitPromise;
    if (!this.latestSample) return this.probe();
    if (shouldRotateAutoCircuit(this.latestSample, this.lowSpeedSampleCount)) {
      const reason = this.latestSample.ok
        ? `two consecutive checks were below ${AUTO_MIN_SPEED_KBPS} Kbit/s (latest: ${this.latestSample.speedKbps} Kbit/s)`
        : 'the previous connection check failed';
      this.onEvent({ type: 'notice', message: `Automatic mode requested a new Tor circuit: ${reason}.` });
      this.lowSpeedSampleCount = 0;
      return this.requestNewCircuit({ automatic: true });
    }
    return this.probe();
  }

  async closeGeneralCircuits() {
    const status = await this.controlCommand('GETINFO circuit-status');
    const circuitIds = status.split(/\r?\n/)
      .filter((line) => /^\d+\s+BUILT\s+/i.test(line) && /\bPURPOSE=GENERAL\b/i.test(line))
      .map((line) => line.trim().split(/\s+/)[0]);
    await Promise.allSettled(circuitIds.map((id) => this.controlCommand(`CLOSECIRCUIT ${id}`)));
    return circuitIds.length;
  }

  async requestNewCircuit(options = {}) {
    if (this.newCircuitPromise) return this.newCircuitPromise;
    this.newCircuitPromise = this.requestNewCircuitInternal(options);
    try {
      return await this.newCircuitPromise;
    } finally {
      this.newCircuitPromise = null;
    }
  }

  async requestNewCircuitInternal({ automatic = false } = {}) {
    if (!this.process) throw new Error('Tor is not running.');
    const now = Date.now();
    if (now - this.lastNewnym < 10000) throw new Error('A new circuit was requested recently. Wait a few seconds.');
    // A probe started before NEWNYM must not be joined below and mistaken
    // for a measurement of the new circuit; let it settle first.
    if (this.probePromise) await this.probePromise.catch(() => {});
    // Claim the throttle slot before the signal, so a parallel caller cannot
    // pass the check above while the NEWNYM signal is still in flight.
    this.lastNewnym = Date.now();
    if (automatic) this.onEvent({ type: 'circuit', state: 'auto-building' });
    else this.onEvent({ type: 'circuit', state: 'closing' });
    await this.controlCommand('SIGNAL NEWNYM');
    let closed = 0;
    if (!automatic && this.mode === 'static') closed = await this.closeGeneralCircuits();
    this.onEvent({
      type: 'notice',
      message: automatic
        ? 'A new circuit was requested for subsequent connections.'
        : `A new circuit was requested; closed current circuits: ${closed}. The browser will reconnect automatically.`,
    });
    if (automatic) this.onEvent({ type: 'circuit', state: 'auto-building', closed });
    else this.onEvent({ type: 'circuit', state: 'building', closed });
    await new Promise((resolve) => setTimeout(resolve, 4500));
    if (automatic) this.onEvent({ type: 'circuit', state: 'auto-testing' });
    else this.onEvent({ type: 'circuit', state: 'testing' });
    try {
      const sample = await this.probe();
      this.onEvent({ type: 'circuit', state: automatic ? 'auto-done' : 'done', sample });
      return sample;
    } catch (error) {
      if (automatic) this.onEvent({ type: 'circuit', state: 'auto-failed', message: error.message });
      throw error;
    }
  }

  async waitForControlPort(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let lastError;
    while (this.process && Date.now() < deadline) {
      try {
        await this.controlCommand('GETINFO version', 3000);
        return;
      } catch (error) {
        lastError = error;
        if (!this.process) break;
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
    }
    if (!this.process) throw new Error('Tor stopped before the control port became available.');
    await this.stop();
    throw new Error(`Tor did not reach the network in time${lastError ? `: ${lastError.message}` : ''}`);
  }

  readGeoRanges() {
    if (this.geoRanges) return this.geoRanges;
    if (!this.bundle) throw new Error('Tor Expert Bundle is not selected.');
    const file = this.bundle.geoip;
    const rows = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    this.geoRanges = rows
      .filter((row) => row && !row.startsWith('#'))
      .map((row) => {
        const [start, end, code] = row.split(',');
        return { start: Number(start), end: Number(end), code: (code || '??').toUpperCase() };
      })
      .filter((row) => Number.isFinite(row.start) && Number.isFinite(row.end));
    return this.geoRanges;
  }

  countryForIp(ip) {
    const target = ipToNumber(ip);
    if (target === null) return '??';
    const ranges = this.readGeoRanges();
    let low = 0;
    let high = ranges.length - 1;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const item = ranges[middle];
      if (target < item.start) high = middle - 1;
      else if (target > item.end) low = middle + 1;
      else return item.code;
    }
    return '??';
  }

  async getCurrentExit() {
    const result = await this.controlCommand('GETINFO circuit-status');
    const built = result.split(/\r?\n/).find((line) => /^\d+\s+BUILT\s+/i.test(line));
    if (!built) return { countryCode: '??', exitIp: null, fingerprint: null };
    const tokens = built.trim().split(/\s+/);
    const pathToken = tokens[2] || '';
    const lastHop = pathToken.split(',').at(-1) || '';
    const fingerprint = (lastHop.match(/\$([A-F0-9]{40})/i) || [])[1];
    if (!fingerprint) return { countryCode: '??', exitIp: null, fingerprint: null };
    const ns = await this.controlCommand(`GETINFO ns/id/$${fingerprint}`);
    const relayLine = ns.split(/\r?\n/).find((line) => /^r\s+/i.test(line));
    const exitIp = relayLine ? relayLine.trim().split(/\s+/)[6] : null;
    return { countryCode: this.countryForIp(exitIp || ''), exitIp, fingerprint };
  }

  proxyRequest(url, timeoutMs = 20000, maxBodyBytes = 1024 * 1024) {
    const agent = new SocksProxyAgent(socksProxyUrl(this.socksPort));
    return new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const request = https.get(url, { agent, headers: { 'User-Agent': 'Tor-Bridge-Launcher/0.9.4' } }, (response) => {
        // Headers received: everything before this point is SOCKS connect,
        // TLS handshake and server time-to-first-byte, not download time.
        const headersAt = performance.now();
        const ttfbMs = Math.max(1, Math.round(headersAt - startedAt));
        const chunks = [];
        let bytes = 0;
        response.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > maxBodyBytes) {
            request.destroy(new Error('Server response is too large for safe processing.'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
          if (response.statusCode < 200 || response.statusCode >= 400) {
            return reject(new Error(`Test server returned HTTP ${response.statusCode}.`));
          }
          resolve({
            durationMs,
            ttfbMs,
            transferMs: Math.max(1, durationMs - ttfbMs),
            bytes,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        response.on('error', reject);
      });
      request.once('error', reject);
      request.setTimeout(timeoutMs, () => request.destroy(new Error('Test timed out.')));
    });
  }

  async fetchExitRelayStats({ force = false } = {}) {
    if (!this.process || this.bootstrapProgress < 100) throw new Error('Exit statistics are available after Tor connects.');
    const now = Date.now();
    if (!force && this.exitRelayStats?.expiresAt && now < this.exitRelayStats.expiresAt) return this.exitRelayStats;

    this.recordLog('info', 'Loading available Tor exit relay statistics by country through SOCKS5.');
    try {
      const response = await this.proxyRequest(ONIONOO_EXIT_DETAILS_URL, 45000, 2 * 1024 * 1024);
      const parsed = parseExitRelayStats(JSON.parse(response.body));
      this.exitRelayStats = {
        ...parsed,
        expiresAt: now + EXIT_RELAY_STATS_TTL_MS,
      };
      this.recordLog('info', `Exit statistics updated: ${parsed.totalRelays} relays in ${Object.keys(parsed.countries).length} countries.`);
      this.onEvent({ type: 'exit-relay-stats', stats: this.exitRelayStats });
      return this.exitRelayStats;
    } catch (error) {
      this.recordLog('error', `Could not update exit relay statistics: ${error.message}`);
      throw error;
    }
  }

  async probe() {
    // Concurrent callers (timer, UI button, new-circuit follow-up) join the
    // same in-flight check instead of racing each other's samples.
    if (this.probePromise) return this.probePromise;
    this.probePromise = this.probeInternal();
    try {
      return await this.probePromise;
    } finally {
      this.probePromise = null;
    }
  }

  async probeInternal() {
    if (!this.process) throw new Error('Tor is not running.');
    this.recordLog('info', 'Connection check started through SOCKS5.');
    this.onEvent({ type: 'probe', state: 'running' });
    try {
      const response = await this.proxyRequest(PROBE_URL);
      const trace = await this.proxyRequest(EXIT_TRACE_URL);
      const tracedIp = extractTraceIp(trace.body);
      let exit = tracedIp
        ? { countryCode: this.countryForIp(tracedIp), exitIp: tracedIp }
        : { countryCode: '??', exitIp: null };
      if (!tracedIp) {
        try {
          exit = await this.getCurrentExit();
        } catch {
          // The speed result remains useful even if exit metadata cannot be read.
        }
      }
      const sample = {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        ok: true,
        // Latency is now time-to-first-byte (connect + TLS + server TTFB);
        // throughput is measured over the body transfer only, so a slow
        // circuit setup no longer masquerades as a slow download.
        latencyMs: response.ttfbMs,
        ttfbMs: response.ttfbMs,
        transferMs: response.transferMs,
        totalMs: response.durationMs,
        speedKbps: Math.round((response.bytes * 8) / response.transferMs),
        countryCode: exit.countryCode,
        countryFlag: countryFlag(exit.countryCode),
        exitIp: exit.exitIp,
      };
      this.latestSample = sample;
      this.lowSpeedSampleCount = sample.speedKbps < AUTO_MIN_SPEED_KBPS ? this.lowSpeedSampleCount + 1 : 0;
      this.samples = [sample, ...this.samples].slice(0, 50);
      this.recordLog('info', `Check completed: ${sample.latencyMs} ms, ${sample.speedKbps} Kbit/s, country ${sample.countryCode}.`);
      this.onEvent({ type: 'probe', state: 'done', sample });
      return sample;
    } catch (error) {
      const sample = {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        ok: false,
        latencyMs: null,
        ttfbMs: null,
        transferMs: null,
        totalMs: null,
        speedKbps: null,
        countryCode: '??',
        countryFlag: '⚠️',
        exitIp: null,
        error: error.message,
      };
      this.latestSample = sample;
      this.lowSpeedSampleCount = 0;
      this.samples = [sample, ...this.samples].slice(0, 50);
      this.recordLog('error', `Check did not complete: ${error.message}`);
      this.onEvent({ type: 'probe', state: 'error', sample });
      throw error;
    }
  }

  controlCommand(command, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: '127.0.0.1', port: this.controlPort });
      let buffer = '';
      let stage = 'protocol';
      let closed = false;
      let clientNonce;
      const replyLines = [];
      const finish = (error, value) => {
        if (closed) return;
        closed = true;
        socket.destroy();
        error ? reject(error) : resolve(value);
      };
      const timeout = setTimeout(() => finish(new Error('ControlPort did not respond in time.')), timeoutMs);
      const safeFinish = (error, value) => {
        clearTimeout(timeout);
        finish(error, value);
      };
      const safeCookieHash = (label, cookie, client, server) => crypto
        .createHmac('sha256', Buffer.from(label, 'ascii'))
        .update(Buffer.concat([cookie, client, server]))
        .digest();

      socket.setEncoding('utf8');
      socket.once('error', (error) => safeFinish(error));
      // Without this a server that closes mid-command hangs until the timeout.
      socket.once('close', () => safeFinish(new Error('ControlPort closed the connection.')));
      socket.on('data', (data) => {
        buffer += data;
        while (buffer.includes('\r\n')) {
          const position = buffer.indexOf('\r\n');
          const line = buffer.slice(0, position);
          buffer = buffer.slice(position + 2);
          if (stage === 'protocol') {
            if (line === '250 OK') {
              try {
                fs.accessSync(this.cookiePath, fs.constants.R_OK);
                clientNonce = crypto.randomBytes(32);
                socket.write(`AUTHCHALLENGE SAFECOOKIE ${clientNonce.toString('hex').toUpperCase()}\r\n`);
                stage = 'challenge';
              } catch (error) {
                safeFinish(new Error(`Could not read Tor access cookie: ${error.message}`));
              }
            } else if (isControlErrorLine(line)) {
              safeFinish(new Error(`ControlPort rejected the connection: ${line}`));
            }
            continue;
          }
          if (stage === 'challenge') {
            const match = line.match(/SERVERHASH=([A-F0-9]+)\s+SERVERNONCE=([A-F0-9]+)/i);
            if (!match) {
              if (isControlErrorLine(line)) safeFinish(new Error(`SAFECOOKIE was rejected: ${line}`));
              continue;
            }
            try {
              const cookie = fs.readFileSync(this.cookiePath);
              const serverNonce = Buffer.from(match[2], 'hex');
              const expectedServerHash = safeCookieHash('Tor safe cookie authentication server-to-controller hash', cookie, clientNonce, serverNonce);
              const suppliedServerHash = Buffer.from(match[1], 'hex');
              if (expectedServerHash.length !== suppliedServerHash.length || !crypto.timingSafeEqual(expectedServerHash, suppliedServerHash)) {
                return safeFinish(new Error('Local Tor process authentication did not pass.'));
              }
              const clientHash = safeCookieHash('Tor safe cookie authentication controller-to-server hash', cookie, clientNonce, serverNonce);
              socket.write(`AUTHENTICATE ${clientHash.toString('hex').toUpperCase()}\r\n`);
              stage = 'authenticate';
            } catch (error) {
              safeFinish(new Error(`Could not perform SAFECOOKIE authentication: ${error.message}`));
            }
            continue;
          }
          if (stage === 'authenticate') {
            if (line === '250 OK') {
              stage = 'command';
              socket.write(`${command}\r\n`);
            } else if (isControlErrorLine(line)) {
              safeFinish(new Error(`ControlPort authentication was rejected: ${line}`));
            }
            continue;
          }
          if (stage === 'command') {
            if (line === '250 OK') return safeFinish(null, replyLines.join('\n'));
            if (isControlErrorLine(line)) return safeFinish(new Error(`Tor command was rejected: ${line}`));
            replyLines.push(line.replace(/^250[+\- ]?/, ''));
          }
        }
      });
      socket.on('connect', () => socket.write('PROTOCOLINFO 1\r\n'));
    });
  }
}

module.exports = { TorService, DEFAULT_SOCKS_PORT, AUTO_MIN_SPEED_KBPS, AUTO_REQUIRED_LOW_SPEED_SAMPLES, extractTraceIp, isControlErrorLine, parseExitRelayStats, shouldRotateAutoCircuit, socksProxyUrl };
