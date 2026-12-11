const el = (id) => document.getElementById(id);
const state = { running: false, status: null, samples: [], sort: 'at', direction: 'desc', socksPort: 19050, exitRelayStats: null, exitRelayStatsLoading: false, pendingMode: null, language: 'en', locales: [], strings: {}, connection: { active: false, restarting: false, startedAt: 0, timer: null }, circuit: { active: false, startedAt: 0, timer: null } };
const controls = {
  connect: el('connect-button'), stop: el('stop-button'), probe: el('probe-button'), newCircuit: el('new-circuit-button'), language: el('language-select'),
  bridges: el('bridges'), bundlePath: el('bundle-path'), chooseBundle: el('choose-bundle-button'), downloadBundle: el('download-bundle-button'), bundleHint: el('bundle-hint'), statusText: el('status-text'), pill: el('connection-pill'), history: el('history-body'), logOutput: el('log-output'), diagnosticStatus: el('diagnostic-status'), copyReport: el('copy-report-button'), saveReport: el('save-report-button'),
  country: el('country-value'), exitIp: el('exit-ip-value'), latency: el('latency-value'), speed: el('speed-value'), exitCountry: el('exit-country'), exitCountryHelp: el('exit-country-help'), applyExitCountry: el('apply-exit-country-button'), exitCountryStatus: el('exit-country-status'),
  circuitProgress: el('circuit-progress'), circuitStage: el('circuit-stage'), circuitElapsed: el('circuit-elapsed'), circuitBar: el('circuit-bar'), circuitDetail: el('circuit-detail'),
  connectionProgress: el('connection-progress'), connectionStage: el('connection-stage'), connectionElapsed: el('connection-elapsed'), connectionBar: el('connection-bar'), connectionDetail: el('connection-detail'),
  modeDialog: el('mode-change-dialog'), cancelModeChange: el('cancel-mode-change-button'), confirmModeChange: el('confirm-mode-change-button'),
};

function t(key, values = {}) {
  let value = state.strings[key] || key;
  for (const [name, replacement] of Object.entries(values)) value = value.replaceAll(`{${name}}`, String(replacement));
  return value;
}
function locale() { return state.language || 'en'; }
function countryFor(code) {
  try { return /^[A-Z]{2}$/.test(code || '') ? new Intl.DisplayNames([locale()], { type: 'region' }).of(code) : t('value.unknownCountry'); }
  catch { return code || t('value.unknownCountry'); }
}
function flagFor(code) { return /^[A-Z]{2}$/.test(code || '') ? String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0))) : '🌐'; }
function selectedMode() { return document.querySelector('input[name="mode"]:checked').value; }
function normalizeBridgeInput(value) { return String(value || '').replace(/\r/g, '').split('\n').map((line) => line.trim().replace(/^Bridge\s+/i, '')).filter(Boolean).join('\n'); }
function formatLatency(value) { return Number.isFinite(value) ? `${value.toLocaleString(locale())} ${t('unit.ms')}` : t('value.pending'); }
function formatSpeed(value) {
  if (!Number.isFinite(value)) return t('value.pending');
  return value >= 1000 ? `${(value / 1000).toLocaleString(locale(), { maximumFractionDigits: 2 })} ${t('unit.mbps')}` : `${value.toLocaleString(locale())} ${t('unit.kbps')}`;
}
function formatElapsed(milliseconds) { return `${(milliseconds / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('unit.seconds')}`; }
function statusLabel(kind) { return t(`status.${kind === 'starting' ? 'starting' : kind === 'connected' ? 'connected' : kind === 'error' ? 'error' : 'stopped'}`); }
function setPill(kind, message) {
  controls.pill.className = `connection-pill ${kind === 'connected' ? 'online' : kind === 'starting' ? 'connecting' : kind === 'error' ? 'error' : 'offline'}`;
  controls.pill.replaceChildren(Object.assign(document.createElement('span'), { className: 'pulse' }), Object.assign(document.createElement('span'), { textContent: statusLabel(kind) }));
  if (message) controls.statusText.textContent = message;
}
function setControls() {
  controls.connect.disabled = state.running || state.connection.active;
  controls.stop.disabled = !state.running || state.connection.active;
  controls.probe.disabled = !state.running || state.connection.active;
  controls.newCircuit.disabled = !state.running || state.connection.active || state.circuit.active;
  controls.language.disabled = state.connection.active;
  document.querySelectorAll('input[name="mode"]').forEach((input) => { input.disabled = state.connection.active || !controls.modeDialog.hidden; });
}
function refreshConnectionTimer() { if (state.connection.active) controls.connectionElapsed.textContent = formatElapsed(Date.now() - state.connection.startedAt); }
function refreshCircuitTimer() { if (state.circuit.active) controls.circuitElapsed.textContent = formatElapsed(Date.now() - state.circuit.startedAt); }
function startConnectionProgress(stage, detail, progress = 8, { restarting = false } = {}) {
  clearInterval(state.connection.timer);
  state.connection = { active: true, restarting, startedAt: Date.now(), timer: setInterval(refreshConnectionTimer, 100) };
  controls.connectionProgress.hidden = false; controls.connectionProgress.className = 'circuit-progress connection-progress active';
  controls.connectionStage.textContent = stage; controls.connectionDetail.textContent = detail; controls.connectionElapsed.textContent = formatElapsed(0); controls.connectionBar.style.width = `${progress}%`; setControls();
}
function updateConnectionProgress(stage, detail, progress) { if (state.connection.active) { controls.connectionStage.textContent = stage; controls.connectionDetail.textContent = detail; controls.connectionBar.style.width = `${progress}%`; } }
function finishConnectionProgress(sample) {
  if (!state.connection.active) return;
  const elapsed = Date.now() - state.connection.startedAt; clearInterval(state.connection.timer); state.connection.active = false; state.connection.timer = null;
  controls.connectionProgress.hidden = false; controls.connectionProgress.className = 'circuit-progress connection-progress complete';
  controls.connectionStage.textContent = sample?.ok === false ? t('connection.noProbe') : t('connection.checked'); controls.connectionElapsed.textContent = formatElapsed(elapsed); controls.connectionBar.style.width = '100%';
  controls.connectionDetail.textContent = sample?.ok === false ? t('connection.noProbe.detail') : sample?.exitIp ? t('connection.checked.detail', { ip: sample.exitIp, country: countryFor(sample.countryCode) }) : t('connection.partial.detail'); setControls();
}
function failConnectionProgress(message) {
  if (!state.connection.active) return;
  clearInterval(state.connection.timer); state.connection.active = false; state.connection.timer = null; controls.connectionProgress.hidden = false; controls.connectionProgress.className = 'circuit-progress connection-progress failed'; controls.connectionStage.textContent = t('connection.failed'); controls.connectionBar.style.width = '100%'; controls.connectionDetail.textContent = message; setControls();
}
function startCircuitProgress(stage, detail, progress = 12) {
  clearInterval(state.circuit.timer); state.circuit = { active: true, startedAt: Date.now(), timer: setInterval(refreshCircuitTimer, 100) }; controls.circuitProgress.hidden = false; controls.circuitProgress.className = 'circuit-progress active'; controls.circuitStage.textContent = stage; controls.circuitDetail.textContent = detail; controls.circuitElapsed.textContent = formatElapsed(0); controls.circuitBar.style.width = `${progress}%`; setControls();
}
function updateCircuitProgress(stage, detail, progress) { if (!state.circuit.active) startCircuitProgress(stage, detail, progress); else { controls.circuitStage.textContent = stage; controls.circuitDetail.textContent = detail; controls.circuitBar.style.width = `${progress}%`; } }
function finishCircuitProgress(sample) {
  if (!state.circuit.active) return;
  const elapsed = Date.now() - state.circuit.startedAt; clearInterval(state.circuit.timer); state.circuit.active = false; state.circuit.timer = null; controls.circuitProgress.hidden = false; controls.circuitProgress.className = 'circuit-progress complete'; controls.circuitStage.textContent = t('circuit.complete'); controls.circuitElapsed.textContent = formatElapsed(elapsed); controls.circuitBar.style.width = '100%'; controls.circuitDetail.textContent = sample?.exitIp ? t('circuit.complete.detail', { ip: sample.exitIp, country: countryFor(sample.countryCode) }) : t('circuit.complete.noIp'); setControls();
}
function failCircuitProgress(message) { clearInterval(state.circuit.timer); state.circuit.active = false; state.circuit.timer = null; controls.circuitProgress.hidden = false; controls.circuitProgress.className = 'circuit-progress failed'; controls.circuitStage.textContent = t('circuit.failed'); controls.circuitBar.style.width = '100%'; controls.circuitDetail.textContent = message; setControls(); }
function updateMetrics(sample) {
  if (!sample) return;
  controls.country.textContent = `${flagFor(sample.countryCode)} ${countryFor(sample.countryCode)}`;
  controls.exitIp.textContent = sample.exitIp ? t('value.exit', { ip: sample.exitIp }) : sample.ok ? t('value.partialExit') : t('value.testFailed'); controls.latency.textContent = formatLatency(sample.latencyMs); controls.speed.textContent = formatSpeed(sample.speedKbps);
}
function sortedSamples() {
  const multiplier = state.direction === 'asc' ? 1 : -1;
  return [...state.samples].sort((a, b) => { const left = a[state.sort] ?? (state.direction === 'asc' ? Infinity : -Infinity); const right = b[state.sort] ?? (state.direction === 'asc' ? Infinity : -Infinity); return typeof left === 'string' ? multiplier * left.localeCompare(right, locale()) : multiplier * (left - right); });
}
function textCell(text, className = '') {
  const cell = document.createElement('td');
  if (className) cell.className = className;
  cell.textContent = text;
  return cell;
}
function countryCell(code) {
  const cell = document.createElement('td');
  cell.className = 'country-cell';
  const flag = document.createElement('span');
  flag.textContent = flagFor(code);
  cell.append(flag, document.createTextNode(countryFor(code)));
  return cell;
}
function renderHistory() {
  if (!state.samples.length) {
    const row = document.createElement('tr');
    row.className = 'empty-row';
    const cell = textCell(t('history.empty'));
    cell.colSpan = 6;
    row.append(cell);
    controls.history.replaceChildren(row);
    return;
  }
  controls.history.replaceChildren(...sortedSamples().map((sample) => {
    const row = document.createElement('tr');
    const at = new Date(sample.at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'medium' });
    row.append(
      countryCell(sample.countryCode),
      textCell(sample.exitIp || t('value.pending'), 'mono'),
      textCell(formatLatency(sample.latencyMs)),
      textCell(formatSpeed(sample.speedKbps)),
      textCell(at, 'mono'),
      textCell(sample.ok ? t('history.ready') : t('history.failed'), sample.ok ? 'success' : 'failed'),
    );
    return row;
  }));
}
function syncStatus(status) {
  state.status = status; state.running = Boolean(status?.running); state.samples = status?.samples || state.samples;
  if (status?.bundle?.root) { controls.bundlePath.value = status.bundle.root; controls.bundleHint.textContent = t('bundle.selected', { path: status.bundle.root }); }
  if (status?.sample) updateMetrics(status.sample); if (status?.exitRelayStats) { state.exitRelayStats = status.exitRelayStats; updateExitRelayOptions(); }
  if (status?.exitCountry !== undefined && status.exitCountry !== controls.exitCountry.value) controls.exitCountry.value = status.exitCountry || '';
  el('proxy-value').textContent = `127.0.0.1:${status?.socksPort || state.socksPort}`; el('proxy-port-config').textContent = String(status?.socksPort || state.socksPort); renderHistory(); if (state.connection.active && status?.running && status?.sample) finishConnectionProgress(status.sample); setControls(); updateExitCountryState();
}
function renderReport(report) { const text = String(report || '').trimEnd(); controls.logOutput.textContent = text || t('history.noLog'); controls.logOutput.dataset.empty = text ? 'false' : 'true'; controls.logOutput.scrollTop = controls.logOutput.scrollHeight; }
function appendLog(entry) { const line = `${entry.at} [${entry.source}/${String(entry.level).toUpperCase()}] ${entry.message}`; const lines = controls.logOutput.dataset.empty === 'true' ? [] : controls.logOutput.textContent.split('\n'); controls.logOutput.textContent = [...lines, line].slice(-140).join('\n'); controls.logOutput.dataset.empty = 'false'; controls.logOutput.scrollTop = controls.logOutput.scrollHeight; }
async function copyDiagnosticReport() { try { await window.launcher.copyReport(); controls.diagnosticStatus.textContent = t('report.copied'); } catch (error) { showError(error); } }
async function saveDiagnosticReport() { try { const savedPath = await window.launcher.saveReport(); if (savedPath) controls.diagnosticStatus.textContent = t('report.saved', { path: savedPath }); } catch (error) { showError(error); } }
function showError(error) { const message = error?.message || String(error); failConnectionProgress(message); setPill('error', message); setControls(); }
async function handleStart() {
  try { if (!controls.bundlePath.value) throw new Error(t('error.chooseBundle')); startConnectionProgress(t('progress.startTor'), t('progress.startTor.detail'), 8); setPill('starting', t('status.startTor')); controls.connect.disabled = true; const bridges = normalizeBridgeInput(controls.bridges.value); controls.bridges.value = bridges; const result = await window.launcher.start({ bridges, mode: selectedMode(), bundlePath: controls.bundlePath.value, exitCountry: controls.exitCountry.value }); syncStatus(result); finishConnectionProgress(result.sample); void refreshExitRelayStats(); setPill('connected', t('status.torReady')); } catch (error) { showError(error); }
}
async function handleStop() { try { controls.stop.disabled = true; const result = await window.launcher.stop(); syncStatus(result); setPill('stopped', t('status.torStopped')); } catch (error) { showError(error); } }
async function handleProbe() { try { controls.probe.disabled = true; await window.launcher.probe(); } catch (error) { showError(error); } finally { setControls(); } }
async function handleApplyExitCountry() {
  try { if (!state.running || selectedMode() !== 'static') return; controls.applyExitCountry.disabled = true; controls.exitCountryStatus.textContent = t('exit.reconnecting'); startConnectionProgress(t('progress.reconnectTor'), t('progress.reconnectTor.country'), 8, { restarting: true }); setPill('starting', t('status.reconnectCountry')); const bridges = normalizeBridgeInput(controls.bridges.value); const result = await window.launcher.applyExitCountry({ bridges, mode: 'static', bundlePath: controls.bundlePath.value, exitCountry: controls.exitCountry.value }); syncStatus(result); finishConnectionProgress(result.sample); void refreshExitRelayStats(); setPill('connected', t('status.reconnected', { country: countryOptionLabel(result.exitCountry) })); } catch (error) { showError(error); } finally { updateExitCountryState(); }
}
async function handleCircuit() { try { startCircuitProgress(t('progress.closingCircuit'), t('progress.closingCircuit.detail'), 16); setPill('starting', t('status.newCircuit')); const sample = await window.launcher.newCircuit(); updateMetrics(sample); finishCircuitProgress(sample); setPill('connected', t('status.newCircuitDone')); } catch (error) { failCircuitProgress(error?.message || String(error)); showError(error); } finally { setControls(); } }
function setupSort() { document.querySelectorAll('.sort-button').forEach((button) => button.addEventListener('click', () => { const field = button.dataset.sort; if (field === state.sort) state.direction = state.direction === 'asc' ? 'desc' : 'asc'; else { state.sort = field; state.direction = field === 'latencyMs' || field === 'countryCode' ? 'asc' : 'desc'; } document.querySelectorAll('.sort-button').forEach((item) => item.classList.toggle('active', item === button)); renderHistory(); })); }
async function chooseBundle() { try { const selected = await window.launcher.chooseBundle(); if (!selected) return; controls.bundlePath.value = selected; controls.bundleHint.textContent = t('bundle.selected', { path: selected }); setPill('stopped', t('status.bundleSelected')); } catch (error) { showError(error); } }
function countryOptionLabel(code) { return code ? `${flagFor(code)} ${countryFor(code)}` : t('exit.anyLabel'); }
function relayAvailability(code) { if (!code || !state.exitRelayStats?.countries) return null; return state.exitRelayStats.countries[code] || { count: 0, bandwidth: 0 }; }
function updateExitRelayOptions() {
  for (const option of controls.exitCountry.options) {
    const code = option.value; option.dataset.baseLabel = code ? `${flagFor(code)} ${countryFor(code)}` : t('exit.any');
    const availability = relayAvailability(code); option.textContent = !code ? option.dataset.baseLabel : !availability ? `${option.dataset.baseLabel} — ${t('exit.checking')}` : availability.count > 0 ? `${option.dataset.baseLabel} — ${availability.count}` : `${option.dataset.baseLabel} — ${t('exit.none')}`;
  }
}
async function refreshExitRelayStats() { if (!state.running || state.exitRelayStatsLoading) return; state.exitRelayStatsLoading = true; updateExitCountryState(); try { state.exitRelayStats = await window.launcher.exitRelayStats(); updateExitRelayOptions(); } catch { /* Statistics are optional. */ } finally { state.exitRelayStatsLoading = false; updateExitCountryState(); } }
function exitAvailabilityText(code) {
  const availability = relayAvailability(code); if (!code) return t('exit.unrestricted'); if (!availability) return state.exitRelayStatsLoading ? t('exit.statsLoading') : t('exit.statsAfterConnect'); if (availability.count === 0) return t('exit.zero'); const updated = new Date(state.exitRelayStats.fetchedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); return t('exit.stats', { count: availability.count, time: updated });
}
function updateExitCountryState() {
  const staticMode = selectedMode() === 'static'; const activeCountry = state.status?.exitCountry || ''; const pending = controls.exitCountry.value !== activeCountry; controls.exitCountry.disabled = !staticMode; controls.applyExitCountry.disabled = !state.running || !staticMode || !pending; controls.exitCountryHelp.textContent = staticMode ? t('exit.staticHelp', { availability: exitAvailabilityText(controls.exitCountry.value) }) : t('exit.autoHelp'); controls.exitCountryStatus.textContent = !staticMode ? t('exit.autoStatus') : !state.running ? t('exit.pendingStart') : pending ? t('exit.pending', { country: countryOptionLabel(controls.exitCountry.value) }) : t('exit.active', { country: countryOptionLabel(activeCountry) });
}
function activeMode() { return state.status?.mode === 'auto' ? 'auto' : 'static'; }
function setSelectedMode(mode) { document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true; document.querySelectorAll('.mode-option').forEach((item) => item.classList.toggle('selected', item.dataset.mode === mode)); }
function closeModeDialog() { state.pendingMode = null; controls.modeDialog.hidden = true; setControls(); }
function showModeDialog(nextMode) { state.pendingMode = nextMode; setSelectedMode(activeMode()); controls.modeDialog.hidden = false; setControls(); controls.confirmModeChange.focus(); }
async function confirmModeChange() {
  const nextMode = state.pendingMode; if (!nextMode || !state.running) return closeModeDialog();
  try { closeModeDialog(); setSelectedMode(nextMode); updateExitCountryState(); const mode = t(nextMode === 'auto' ? 'mode.auto.title' : 'mode.static.title'); startConnectionProgress(t('progress.reconnectTor'), t('progress.applyMode', { mode }), 8, { restarting: true }); setPill('starting', t('status.modeRestart')); const bridges = normalizeBridgeInput(controls.bridges.value); controls.bridges.value = bridges; const result = await window.launcher.restart({ bridges, mode: nextMode, bundlePath: controls.bundlePath.value, exitCountry: nextMode === 'static' ? controls.exitCountry.value : '' }); syncStatus(result); finishConnectionProgress(result.sample); void refreshExitRelayStats(); setPill('connected', t('status.modeRestarted', { mode: t(nextMode === 'auto' ? 'mode.auto.short' : 'mode.static.short') })); } catch (error) { showError(error); }
}
function setupModes() {
  document.querySelectorAll('input[name="mode"]').forEach((input) => input.addEventListener('change', () => { if (!input.checked) return; const nextMode = input.value === 'auto' ? 'auto' : 'static'; if (!state.running) { setSelectedMode(nextMode); updateExitCountryState(); setControls(); return; } if (nextMode !== activeMode()) showModeDialog(nextMode); else setSelectedMode(activeMode()); }));
  controls.exitCountry.addEventListener('change', updateExitCountryState); controls.cancelModeChange.addEventListener('click', () => { setSelectedMode(activeMode()); closeModeDialog(); updateExitCountryState(); }); controls.confirmModeChange.addEventListener('click', confirmModeChange); updateExitCountryState();
}
function applyStaticTranslations() {
  document.documentElement.lang = locale(); document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((node) => { node.textContent = t(node.dataset.i18n); });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => { node.placeholder = t(node.dataset.i18nPlaceholder); });
  updateExitRelayOptions(); renderHistory(); if (state.status?.sample) updateMetrics(state.status.sample); updateExitCountryState();
  // Dynamic texts are deliberately outside [data-i18n]: the generic pass above
  // would wipe the log, the selected-bundle hint and in-flight progress
  // stages with static defaults. Refresh them from current state instead.
  controls.bundleHint.textContent = controls.bundlePath.value ? t('bundle.selected', { path: controls.bundlePath.value }) : t('bundle.hint');
  controls.diagnosticStatus.textContent = t('diagnostics.initial');
  if (!state.connection.active && !state.circuit.active) setPill(state.running ? 'connected' : 'stopped', state.running ? t('status.torReady') : t('hero.status.initial'));
}
function setupLanguages(boot) {
  state.locales = boot.locales || []; const requested = String(boot.settings.language || 'en').toLowerCase(); const localeData = state.locales.find((item) => item.code === requested) || state.locales.find((item) => item.code === 'en'); state.language = localeData?.code || 'en'; state.strings = localeData?.strings || {};
  controls.language.replaceChildren(...state.locales.map((item) => Object.assign(document.createElement('option'), { value: item.code, textContent: item.name, selected: item.code === state.language }))); applyStaticTranslations();
  controls.language.addEventListener('change', async () => { const requestedCode = controls.language.value; const next = state.locales.find((item) => item.code === requestedCode); if (!next) return; try { await window.launcher.setLanguage(requestedCode); state.language = next.code; state.strings = next.strings; applyStaticTranslations(); try { renderReport(await window.launcher.getReport()); } catch { /* In-memory log is intact in the main process; a later log line or Copy/Save still shows it. */ } } catch (error) { controls.language.value = state.language; showError(error); } });
}
async function initialise() {
  const boot = await window.launcher.bootstrap(); state.socksPort = boot.socksPort; setupLanguages(boot); controls.bridges.value = normalizeBridgeInput(boot.settings.bridges); controls.bundlePath.value = boot.settings.bundlePath || boot.nearbyBundles[0] || ''; if (controls.bundlePath.value) controls.bundleHint.textContent = boot.settings.bundlePath ? t('bundle.selected', { path: controls.bundlePath.value }) : t('bundle.selected', { path: controls.bundlePath.value }); else controls.bundleHint.textContent = t('bundle.hint'); setSelectedMode(boot.settings.mode); controls.exitCountry.value = boot.settings.exitCountry || boot.status?.exitCountry || ''; setupModes(); setupSort(); syncStatus(boot.status); if (state.running) void refreshExitRelayStats(); renderReport(await window.launcher.getReport()); el('proxy-value').textContent = `127.0.0.1:${boot.socksPort}`; el('proxy-port-config').textContent = String(boot.socksPort);
  controls.connect.addEventListener('click', handleStart); controls.stop.addEventListener('click', handleStop); controls.probe.addEventListener('click', handleProbe); controls.newCircuit.addEventListener('click', handleCircuit); controls.applyExitCountry.addEventListener('click', handleApplyExitCountry); controls.chooseBundle.addEventListener('click', chooseBundle); controls.downloadBundle.addEventListener('click', () => window.launcher.openExternal('https://www.torproject.org/download/tor/').catch(showError)); controls.copyReport.addEventListener('click', copyDiagnosticReport); controls.saveReport.addEventListener('click', saveDiagnosticReport); el('get-bridges-button').addEventListener('click', () => window.launcher.openExternal('https://bridges.torproject.org/').catch(showError));
  window.launcher.onEvent((event) => {
    if (event.type === 'log' && event.entry) appendLog(event.entry);
    if (event.type === 'state') { if (event.state === 'starting') setPill('starting', t('status.startTor')); if (event.state === 'stopped') { state.running = false; if (state.connection.active) { if (state.connection.restarting) updateConnectionProgress(t('progress.reconnectTor'), t('progress.previousStopped'), 18); else failConnectionProgress(event.message); } setControls(); } if (event.state === 'connected') { state.running = true; if (state.connection.active) updateConnectionProgress(t('connection.checked'), t('progress.firstExit.detail'), 86); setControls(); } }
    if (event.type === 'bootstrap') { setPill('starting', `${event.progress}% — ${event.message}`); if (state.connection.active) { const progress = Math.max(18, Math.min(80, Math.round(event.progress * 0.8))); updateConnectionProgress(event.progress < 100 ? t('progress.network') : t('progress.consensus'), `${event.progress}% — ${event.message}`, progress); } }
    if (event.type === 'notice') controls.statusText.textContent = event.message;
    if (event.type === 'circuit') { const stages = { closing: [t('circuit.stage.closing'), t('circuit.detail.closing'), 26], building: [t('circuit.stage.building'), t('circuit.detail.building'), 58], testing: [t('circuit.stage.testing'), t('circuit.detail.testing'), 84], 'auto-building': [t('circuit.stage.autoBuilding'), t('circuit.detail.autoBuilding'), 52], 'auto-testing': [t('circuit.stage.autoTesting'), t('circuit.detail.autoTesting'), 84] }; const stage = stages[event.state]; if (event.state === 'done') finishCircuitProgress(event.sample); else if (event.state === 'auto-done') { finishCircuitProgress(event.sample); setPill('connected', t('status.autoDone')); } else if (event.state === 'auto-failed') { failCircuitProgress(event.message || t('status.autoFailed')); controls.statusText.textContent = t('status.autoFailed'); } else if (stage) updateCircuitProgress(...stage); }
    if (event.type === 'exit-relay-stats' && event.stats) { state.exitRelayStats = event.stats; updateExitRelayOptions(); updateExitCountryState(); }
    if (event.type === 'probe' && event.state === 'running' && state.connection.active) updateConnectionProgress(t('progress.firstExit'), t('progress.firstExit.detail'), 94);
    if (event.type === 'probe' && event.sample) { state.samples = [event.sample, ...state.samples.filter((sample) => sample.id !== event.sample.id)].slice(0, 50); updateMetrics(event.sample); renderHistory(); if (event.state === 'done') { if (state.connection.active) finishConnectionProgress(event.sample); setPill('connected', t('status.torReady')); } if (event.state === 'error') { if (state.connection.active) finishConnectionProgress(event.sample); else showError(new Error(event.sample.error)); } }
  });
}
initialise().catch(showError);
