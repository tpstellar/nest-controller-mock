/* ── State ─────────────────────────────────────────────────────────────────── */
const state = {
  configured: false,
  authenticated: false,
  devices: [],
  units: localStorage.getItem('units') || 'F',
  loading: false,
  streamModal: { deviceName: null, streamToken: null },
};

/* ── Init ──────────────────────────────────────────────────────────────────── */
async function init() {
  const urlParams = new URLSearchParams(window.location.search);
  const urlError = urlParams.get('error');
  if (urlError) {
    showToast(formatAuthError(urlError), 'error');
    history.replaceState(null, '', '/');
  }

  try {
    const cfg = await api('/api/config');
    state.configured = cfg.configured;
    state.authenticated = cfg.authenticated;

    const redirectEl = document.getElementById('setupRedirectUri');
    if (redirectEl && cfg.redirectUri) redirectEl.textContent = cfg.redirectUri;
  } catch {
    state.configured = false;
    state.authenticated = false;
  }

  updateUnitToggle();
  render();

  if (state.authenticated) refreshDevices();
}

/* ── API helper ────────────────────────────────────────────────────────────── */
async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/* ── Auth ──────────────────────────────────────────────────────────────────── */
function login()  { window.location.href = '/auth/login'; }
function logout() { window.location.href = '/auth/logout'; }

function formatAuthError(err) {
  const map = {
    not_configured: 'Server not configured — fill in .env and restart.',
    auth_failed:    'Authentication failed — check your OAuth credentials.',
    access_denied:  'Access denied.',
  };
  return map[err] || `Auth error: ${err}`;
}

/* ── Devices ───────────────────────────────────────────────────────────────── */
async function refreshDevices() {
  if (!state.authenticated) return;
  setLoading(true);
  const btn = document.getElementById('refreshBtn');
  if (btn) btn.classList.add('spinning');

  try {
    const data = await api('/api/devices');
    state.devices = data.devices || [];
    renderDevices();
  } catch (err) {
    showToast('Failed to load devices: ' + err.message, 'error');
  } finally {
    setLoading(false);
    if (btn) btn.classList.remove('spinning');
  }
}

async function sendCommand(deviceName, command, params = {}) {
  try {
    await api('/api/command', {
      method: 'POST',
      body: JSON.stringify({ deviceName, command, params }),
    });
    showToast('Command sent', 'success');
    setTimeout(refreshDevices, 1500);
  } catch (err) {
    showToast('Command failed: ' + err.message, 'error');
  }
}

/* ── Temperature helpers ───────────────────────────────────────────────────── */
function cToF(c) { return Math.round(c * 9 / 5 + 32); }
function fToC(f) { return (f - 32) * 5 / 9; }

function displayTemp(celsius) {
  if (celsius == null) return '—';
  return state.units === 'F' ? `${cToF(celsius)}°F` : `${celsius.toFixed(1)}°C`;
}

function displayTempNum(celsius) {
  if (celsius == null) return '—';
  return state.units === 'F' ? cToF(celsius) : Math.round(celsius * 10) / 10;
}

function tempUnit() { return state.units === 'F' ? '°F' : '°C'; }

function stepCelsius() { return state.units === 'F' ? (5 / 9) : 0.5; }

function toggleUnits() {
  state.units = state.units === 'F' ? 'C' : 'F';
  localStorage.setItem('units', state.units);
  updateUnitToggle();
  renderDevices();
}

function updateUnitToggle() {
  const el = document.getElementById('unitToggle');
  if (el) el.textContent = state.units === 'F' ? '°F' : '°C';
}

/* ── Render ────────────────────────────────────────────────────────────────── */
function render() {
  show('appHeader',     state.authenticated);
  show('setupPanel',    !state.configured);
  show('loginPanel',    state.configured && !state.authenticated);
  show('devicesPanel',  state.configured && state.authenticated);
}

function show(id, visible) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle('hidden', !visible);
}

function renderDevices() {
  const container = document.getElementById('roomSections');
  const empty = document.getElementById('emptyState');
  if (!container) return;

  if (!state.devices.length) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  // Group by room
  const rooms = {};
  for (const device of state.devices) {
    const room = device.parentRelations?.[0]?.displayName || 'Other Devices';
    if (!rooms[room]) rooms[room] = [];
    rooms[room].push(device);
  }

  container.innerHTML = Object.entries(rooms).map(([roomName, devices]) => `
    <div class="room-section">
      <div class="room-label">${esc(roomName)}</div>
      <div class="device-grid">
        ${devices.map(buildCard).join('')}
      </div>
    </div>
  `).join('');
}

/* ── Card dispatcher ───────────────────────────────────────────────────────── */
function buildCard(device) {
  const type = device.type || '';
  if (type.includes('THERMOSTAT')) return thermostatCard(device);
  if (type.includes('CAMERA'))    return cameraCard(device);
  if (type.includes('DOORBELL'))  return doorbellCard(device);
  if (type.includes('DISPLAY'))   return displayCard(device);
  return unknownCard(device);
}

/* ── Card helpers ──────────────────────────────────────────────────────────── */
function getDeviceName(device) {
  return device.traits?.['sdm.devices.traits.Info']?.customName || shortId(device.name);
}

function shortId(name) {
  const parts = (name || '').split('/');
  return parts[parts.length - 1].slice(0, 8) + '…';
}

function connectivityBadge(device) {
  const status = (device.traits?.['sdm.devices.traits.Connectivity']?.status || 'UNKNOWN').toLowerCase();
  return `<span class="connectivity-badge ${status}">${status}</span>`;
}

function typeLabel(type) {
  if (type.includes('THERMOSTAT')) return 'Thermostat';
  if (type.includes('CAMERA'))    return 'Camera';
  if (type.includes('DOORBELL'))  return 'Doorbell';
  if (type.includes('DISPLAY'))   return 'Smart Display';
  return 'Device';
}

function iconEmoji(type, iconClass) {
  const map = { thermostat: '🌡️', camera: '📷', doorbell: '🔔', display: '📺', unknown: '💡' };
  return `<div class="device-icon ${iconClass}">${map[iconClass] || '💡'}</div>`;
}

function cardHeader(device, iconClass) {
  return `
    <div class="card-header">
      ${iconEmoji(device.type, iconClass)}
      <div class="card-title">
        <h3>${esc(getDeviceName(device))}</h3>
        <div class="device-type">${typeLabel(device.type || '')}</div>
      </div>
      ${connectivityBadge(device)}
    </div>
  `;
}

function devId(device) {
  // base64-encode device name to safely pass in data attributes
  return btoa(device.name);
}

/* ── Thermostat card ───────────────────────────────────────────────────────── */
function thermostatCard(device) {
  const traits = device.traits || {};
  const ambientC = traits['sdm.devices.traits.Temperature']?.ambientTemperatureCelsius;
  const humidity  = traits['sdm.devices.traits.Humidity']?.ambientHumidityPercent;
  const modeInfo  = traits['sdm.devices.traits.ThermostatMode'] || {};
  const setpoint  = traits['sdm.devices.traits.ThermostatTemperatureSetpoint'] || {};
  const hvac      = traits['sdm.devices.traits.ThermostatHvac']?.status || 'OFF';
  const fan       = traits['sdm.devices.traits.Fan'] || {};
  const mode      = modeInfo.mode || 'OFF';
  const available = modeInfo.availableModes || ['HEAT', 'COOL', 'HEATCOOL', 'OFF'];

  const ringClass = { HEAT: 'mode-heat', COOL: 'mode-cool', HEATCOOL: 'mode-heatcool' }[mode] || '';

  const heatC = setpoint.heatCelsius;
  const coolC = setpoint.coolCelsius;

  const modeButtons = available.map(m => {
    const labels = { HEAT: 'Heat', COOL: 'Cool', HEATCOOL: 'Auto', OFF: 'Off' };
    const activeClass = m === mode ? `active-${m.toLowerCase()}` : '';
    return `<button class="mode-btn ${activeClass}"
      onclick="setThermostatMode('${esc(device.name)}', '${m}')">${labels[m] || m}</button>`;
  }).join('');

  const setpointControls = buildSetpointControls(device.name, mode, heatC, coolC);
  const fanControl = buildFanControl(device.name, fan);

  return `
    <div class="device-card">
      ${cardHeader(device, 'thermostat')}
      <div class="card-body">
        <div class="thermo-main">
          <div class="thermo-dial">
            <div class="thermo-ring ${ringClass}">
              <div class="thermo-temp">${displayTempNum(ambientC)}${tempUnit()}</div>
              <div class="thermo-label">current</div>
            </div>
          </div>
          <div class="thermo-info">
            <div class="thermo-row">
              <span class="hvac-badge ${hvac}">${hvacLabel(hvac)}</span>
            </div>
            ${humidity != null ? `
            <div class="thermo-row">
              <span class="humidity-chip">💧 ${Math.round(humidity)}% humidity</span>
            </div>` : ''}
          </div>
        </div>

        <div class="section-label">Mode</div>
        <div class="mode-btns">${modeButtons}</div>

        ${setpointControls}
        ${fanControl}
      </div>
    </div>
  `;
}

function hvacLabel(status) {
  return { HEATING: '▲ Heating', COOLING: '▼ Cooling', OFF: '● Idle' }[status] || status;
}

function buildSetpointControls(deviceName, mode, heatC, coolC) {
  if (mode === 'OFF') return '';

  const dn = esc(deviceName);

  if (mode === 'HEAT' && heatC != null) {
    return `
      <div class="section-label">Heat target</div>
      <div class="setpoint-group">
        <div class="setpoint-row">
          <button class="step-btn" onclick="adjustTemp('${dn}', 'heat', -1)">−</button>
          <div class="setpoint-val">${displayTempNum(heatC)}${tempUnit()}</div>
          <button class="step-btn" onclick="adjustTemp('${dn}', 'heat', +1)">+</button>
        </div>
      </div>`;
  }

  if (mode === 'COOL' && coolC != null) {
    return `
      <div class="section-label">Cool target</div>
      <div class="setpoint-group">
        <div class="setpoint-row">
          <button class="step-btn" onclick="adjustTemp('${dn}', 'cool', -1)">−</button>
          <div class="setpoint-val">${displayTempNum(coolC)}${tempUnit()}</div>
          <button class="step-btn" onclick="adjustTemp('${dn}', 'cool', +1)">+</button>
        </div>
      </div>`;
  }

  if (mode === 'HEATCOOL') {
    return `
      <div class="section-label">Temperature range</div>
      <div class="setpoint-group">
        <div class="setpoint-label-row">
          <span class="setpoint-label" style="color:var(--heat)">Heat to</span>
          <span class="setpoint-label" style="color:var(--cool)">Cool to</span>
        </div>
        <div class="setpoint-row">
          <button class="step-btn" onclick="adjustTemp('${dn}', 'heat', -1)">−</button>
          <div class="setpoint-val" style="color:var(--heat)">${heatC != null ? displayTempNum(heatC) : '—'}${tempUnit()}</div>
          <button class="step-btn" onclick="adjustTemp('${dn}', 'heat', +1)">+</button>
          <span style="color:var(--text-muted);padding:0 4px">|</span>
          <button class="step-btn" onclick="adjustTemp('${dn}', 'cool', -1)">−</button>
          <div class="setpoint-val" style="color:var(--cool)">${coolC != null ? displayTempNum(coolC) : '—'}${tempUnit()}</div>
          <button class="step-btn" onclick="adjustTemp('${dn}', 'cool', +1)">+</button>
        </div>
      </div>`;
  }

  return '';
}

function buildFanControl(deviceName, fan) {
  if (!fan || Object.keys(fan).length === 0) return '';
  const isOn = fan.timerMode === 'ON';
  const dn = esc(deviceName);
  return `
    <div class="section-label" style="margin-top:14px">Fan</div>
    <div class="fan-btns">
      <button class="fan-btn ${isOn ? 'active' : ''}" onclick="setFan('${dn}', 'ON', 900)">15 min</button>
      <button class="fan-btn" onclick="setFan('${dn}', 'ON', 3600)">1 hr</button>
      <button class="fan-btn ${!isOn ? 'active' : ''}" onclick="setFan('${dn}', 'OFF', 0)">Off</button>
    </div>`;
}

/* ── Camera card ───────────────────────────────────────────────────────────── */
function cameraCard(device) {
  const traits = device.traits || {};
  const liveStream  = traits['sdm.devices.traits.CameraLiveStream'];
  const motion      = traits['sdm.devices.traits.CameraMotion'];
  const person      = traits['sdm.devices.traits.CameraPersonDetection'];
  const sound       = traits['sdm.devices.traits.CameraSound'];
  const image       = traits['sdm.devices.traits.CameraImage'];

  const res = liveStream?.maxVideoResolution;
  const resLabel = res ? `${res.width}×${res.height}` : null;
  const motionActive = motion?.lastDetectedTime;
  const personActive = person?.lastDetectedTime;

  const dn = esc(device.name);

  return `
    <div class="device-card">
      ${cardHeader(device, 'camera')}
      <div class="card-body">
        <div class="camera-placeholder">
          <div class="cam-icon">📷</div>
          <span>Live stream requires RTSP player</span>
        </div>
        <div class="camera-meta">
          ${resLabel ? `<span class="meta-chip">📐 ${resLabel}</span>` : ''}
          ${motionActive ? `<span class="meta-chip motion-active">🏃 Motion detected</span>` : '<span class="meta-chip">🔍 No motion</span>'}
          ${personActive ? `<span class="meta-chip motion-active">👤 Person detected</span>` : ''}
          ${sound ? '<span class="meta-chip">🔊 Audio enabled</span>' : ''}
          ${image ? '<span class="meta-chip">📸 Snapshot capable</span>' : ''}
        </div>
        ${liveStream ? `<button class="btn-secondary" style="width:100%" onclick="openStream('${dn}', '${esc(getDeviceName(device))}')">
          🎥 Get Stream URL
        </button>` : '<p style="font-size:0.8rem;color:var(--text-muted)">No live stream available for this device.</p>'}
      </div>
    </div>
  `;
}

/* ── Doorbell card ─────────────────────────────────────────────────────────── */
function doorbellCard(device) {
  const traits = device.traits || {};
  const chime = traits['sdm.devices.traits.DoorbellChime'];
  const motion = traits['sdm.devices.traits.CameraMotion'];
  const liveStream = traits['sdm.devices.traits.CameraLiveStream'];
  const dn = esc(device.name);

  return `
    <div class="device-card">
      ${cardHeader(device, 'doorbell')}
      <div class="card-body">
        <div class="doorbell-status">
          <div class="doorbell-icon">🔔</div>
          <div>
            <div style="font-size:0.9rem;font-weight:600">Doorbell</div>
            <div style="font-size:0.78rem;color:var(--text-muted)">${chime ? 'Chime enabled' : 'Ready'}</div>
          </div>
        </div>
        <div class="camera-meta">
          ${motion?.lastDetectedTime ? '<span class="meta-chip motion-active">🏃 Motion detected</span>' : '<span class="meta-chip">🔍 No motion</span>'}
        </div>
        ${liveStream ? `<button class="btn-secondary" style="width:100%" onclick="openStream('${dn}', '${esc(getDeviceName(device))}')">
          🎥 Get Stream URL
        </button>` : ''}
      </div>
    </div>
  `;
}

/* ── Smart display card ────────────────────────────────────────────────────── */
function displayCard(device) {
  const traits = device.traits || {};
  const info = traits['sdm.devices.traits.Info'] || {};

  return `
    <div class="device-card">
      ${cardHeader(device, 'display')}
      <div class="card-body">
        <div class="trait-list">
          ${info.customName ? `<div class="trait-row"><span>Name</span><strong>${esc(info.customName)}</strong></div>` : ''}
          <div class="trait-row"><span>Type</span><strong>Nest Hub / Smart Display</strong></div>
        </div>
      </div>
    </div>
  `;
}

/* ── Unknown device ────────────────────────────────────────────────────────── */
function unknownCard(device) {
  const traits = device.traits || {};
  const entries = Object.entries(traits).slice(0, 5);

  return `
    <div class="device-card">
      ${cardHeader(device, 'unknown')}
      <div class="card-body">
        <div class="trait-list">
          ${entries.map(([key, val]) => {
            const label = key.split('.').pop();
            const value = typeof val === 'object' ? JSON.stringify(val).slice(0, 60) + '…' : String(val);
            return `<div class="trait-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
          }).join('')}
          ${!entries.length ? '<div class="trait-row"><span>No traits available</span></div>' : ''}
        </div>
      </div>
    </div>
  `;
}

/* ── Thermostat commands ───────────────────────────────────────────────────── */
function setThermostatMode(deviceName, mode) {
  sendCommand(deviceName, 'sdm.devices.commands.ThermostatMode.SetMode', { mode });
}

function adjustTemp(deviceName, which, direction) {
  // Find current setpoint from state
  const device = state.devices.find(d => d.name === deviceName);
  if (!device) return;
  const setpoint = device.traits?.['sdm.devices.traits.ThermostatTemperatureSetpoint'] || {};
  const mode = device.traits?.['sdm.devices.traits.ThermostatMode']?.mode || 'OFF';
  const step = 5 / 9; // ~0.556°C = 1°F step

  if (which === 'heat') {
    const current = setpoint.heatCelsius ?? 20;
    const newVal  = Math.round((current + step * direction) * 10) / 10;

    if (mode === 'HEATCOOL') {
      const coolC = setpoint.coolCelsius ?? 24;
      if (newVal >= coolC - 1) { showToast('Heat target must be below cool target', 'error'); return; }
      sendCommand(deviceName, 'sdm.devices.commands.ThermostatTemperatureSetpoint.SetRange', {
        heatCelsius: newVal, coolCelsius: coolC,
      });
    } else {
      sendCommand(deviceName, 'sdm.devices.commands.ThermostatTemperatureSetpoint.SetHeat', {
        heatCelsius: newVal,
      });
    }
  } else {
    const current = setpoint.coolCelsius ?? 24;
    const newVal  = Math.round((current + step * direction) * 10) / 10;

    if (mode === 'HEATCOOL') {
      const heatC = setpoint.heatCelsius ?? 20;
      if (newVal <= heatC + 1) { showToast('Cool target must be above heat target', 'error'); return; }
      sendCommand(deviceName, 'sdm.devices.commands.ThermostatTemperatureSetpoint.SetRange', {
        heatCelsius: heatC, coolCelsius: newVal,
      });
    } else {
      sendCommand(deviceName, 'sdm.devices.commands.ThermostatTemperatureSetpoint.SetCool', {
        coolCelsius: newVal,
      });
    }
  }
}

function setFan(deviceName, timerMode, durationSeconds) {
  const params = { timerMode };
  if (timerMode === 'ON') params.duration = `${durationSeconds}s`;
  sendCommand(deviceName, 'sdm.devices.commands.Fan.SetTimer', params);
}

/* ── Camera stream modal ───────────────────────────────────────────────────── */
async function openStream(encodedName, deviceDisplayName) {
  // encodedName is already esc()'d device.name — pass raw device.name
  const deviceName = encodedName; // it's the raw name, esc() only escapes HTML
  state.streamModal.deviceName = deviceName;

  document.getElementById('streamModalTitle').textContent = `${deviceDisplayName} — Stream`;
  document.getElementById('streamUrl').textContent = 'Generating URL…';
  document.getElementById('streamModal').classList.remove('hidden');

  await refreshStream();
}

async function refreshStream() {
  const { deviceName } = state.streamModal;
  if (!deviceName) return;

  try {
    const data = await api('/api/camera/stream', {
      method: 'POST',
      body: JSON.stringify({ deviceName }),
    });
    const url = data.results?.streamUrls?.rtspUrl || data.results?.streamUrl || JSON.stringify(data.results);
    state.streamModal.streamToken = data.results?.streamExtensionToken;
    document.getElementById('streamUrl').textContent = url || 'No RTSP URL in response';
  } catch (err) {
    document.getElementById('streamUrl').textContent = 'Error: ' + err.message;
  }
}

function copyStreamUrl() {
  const url = document.getElementById('streamUrl').textContent;
  navigator.clipboard.writeText(url).then(() => showToast('URL copied!', 'success'));
}

function closeStreamModal(event) {
  if (event && event.target !== document.getElementById('streamModal')) return;
  document.getElementById('streamModal').classList.add('hidden');
  state.streamModal.deviceName = null;
}

/* ── UI helpers ────────────────────────────────────────────────────────────── */
function setLoading(on) {
  state.loading = on;
  document.getElementById('loadingOverlay').classList.toggle('hidden', !on);
}

let toastTimer = null;
function showToast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ── Boot ──────────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', init);
