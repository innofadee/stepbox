import { $ } from './ui-core.js';
import { renderKnobGroup } from './ui-fx.js';

let _ctx = null;
export function initMixerUI(ctx) {
  _ctx = ctx;
}

export function renderMixer() {
  const wrap = $('mixer-channels');
  wrap.innerHTML = '';
  _ctx.state.tracks.forEach((track) => {
    const ch = document.createElement('div');
    ch.className = 'mix-ch mix-strip';
    ch.style.setProperty('--tc', track.color);
    ch.innerHTML = `
      <div class="mix-strip-top">
        <span class="mix-strip-id">T${track.id + 1}</span>
        <strong class="mix-strip-name">${track.short || track.name}</strong>
      </div>
      <div class="mix-strip-body">
        <div class="mix-vu" aria-hidden="true">
          <div class="mix-vu-fill" id="meter-${track.id}"></div>
          <div class="mix-vu-peak" id="meter-peak-${track.id}"></div>
        </div>
        <div class="mix-fader-wrap">
          <input class="mix-fader" type="range" min="0" max="1" step="0.01" value="${track.level}" aria-label="${track.name} volume" />
        </div>
      </div>
      <span class="mix-strip-val" data-lvl-lbl="${track.id}">${Math.round(track.level * 100)}%</span>
      <div class="mix-btns">
        <button type="button" class="${track.mute ? 'muted' : ''}" data-act="mute">M</button>
        <button type="button" class="${track.solo ? 'soloed' : ''}" data-act="solo">S</button>
      </div>
    `;
    const slider = ch.querySelector('input');
    const lbl = ch.querySelector(`[data-lvl-lbl="${track.id}"]`);
    slider.addEventListener('input', () => {
      track.level = Number(slider.value);
      lbl.textContent = `${Math.round(track.level * 100)}%`;
      _ctx.scheduleSave();
    });
    ch.querySelector('[data-act="mute"]').addEventListener('click', () => {
      track.mute = !track.mute;
      _ctx.scheduleSave();
      renderMixer();
      _ctx.renderTrackList();
    });
    ch.querySelector('[data-act="solo"]').addEventListener('click', () => {
      track.solo = !track.solo;
      _ctx.scheduleSave();
      renderMixer();
    });
    wrap.appendChild(ch);
  });

  renderKnobGroup($('master-controls'), _ctx.state.fx, [
    { key: 'master', label: 'MASTER VOL', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` }
  ]);

  const drumMixWrap = $('drum-mixer-lanes');
  const drumTrack = _ctx.state.tracks[0];
  if (drumMixWrap && drumTrack?.isDrum) {
    drumMixWrap.innerHTML = '';
    drumTrack.lanes.forEach((lane, lIdx) => {
      const card = document.createElement('div');
      card.className = `drum-mix-ch ${lane.mute ? 'muted' : ''}`;
      card.style.setProperty('--lc', lane.color);
      const lvlPct = Math.round((lane.level ?? 0.8) * 100);
      const panVal = lane.pan ?? 0;
      const fmtPan = (v) => (Math.abs(v) < 0.04 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
      card.innerHTML = `
        <div class="drum-mix-head">
          <span>${lane.short}</span>
          <button type="button" class="track-mute-btn ${lane.mute ? 'muted' : ''}" data-dmute="${lIdx}">M</button>
        </div>
        <div class="knob-row">
          <label>LVL <span data-dlvl="${lIdx}">${lvlPct}%</span></label>
          <input type="range" min="0" max="1" step="0.01" value="${lane.level ?? 0.8}" data-dinput-lvl="${lIdx}" />
        </div>
        <div class="knob-row">
          <label>PAN <span data-dpan="${lIdx}">${fmtPan(panVal)}</span></label>
          <input type="range" min="-1" max="1" step="0.02" value="${panVal}" data-dinput-pan="${lIdx}" />
        </div>
      `;
      card.querySelector('[data-dmute]').addEventListener('click', () => {
        lane.mute = !lane.mute;
        _ctx.scheduleSave();
        renderMixer();
        if (_ctx.getCurrentView?.() === 'seq') _ctx.renderSeqView?.();
      });
      card.querySelector('[data-dinput-lvl]').addEventListener('input', (e) => {
        lane.level = Number(e.target.value);
        card.querySelector(`[data-dlvl="${lIdx}"]`).textContent = `${Math.round(lane.level * 100)}%`;
        _ctx.scheduleSave();
      });
      card.querySelector('[data-dinput-pan]').addEventListener('input', (e) => {
        lane.pan = Number(e.target.value);
        card.querySelector(`[data-dpan="${lIdx}"]`).textContent = fmtPan(lane.pan);
        _ctx.scheduleSave();
      });
      drumMixWrap.appendChild(card);
    });
  }
}

// --- MIDI ---

export function renderMidiChannelGrid() {
  const wrap = $('midi-channel-grid');
  wrap.innerHTML = '';
  _ctx.state.tracks.forEach((track) => {
    const item = document.createElement('div');
    item.className = 'midi-ch-item';
    item.innerHTML = `
      <label class="toggle-label">
        <input type="checkbox" ${track.midiEnabled ? 'checked' : ''} />
        <span>T${track.id + 1} ${track.short}</span>
      </label>
      <select class="compact-select" aria-label="${track.name} MIDI channel">
        ${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" ${track.midiChannel === i + 1 ? 'selected' : ''}>CH ${i + 1}</option>`).join('')}
      </select>
    `;
    item.querySelector('input').addEventListener('change', (e) => {
      track.midiEnabled = e.target.checked;
      _ctx.scheduleSave();
    });
    item.querySelector('select').addEventListener('change', (e) => {
      track.midiChannel = Number(e.target.value);
      _ctx.scheduleSave();
    });
    wrap.appendChild(item);
  });
}

export function syncMidiUI(info) {
  const pill = $('midi-pill');
  const txt = $('midi-status-text');
  const sel = $('midi-output-select');
  $('chk-midi-enable').checked = _ctx.midi.enabled;
  $('chk-midi-clock').checked = _ctx.midi.sendClock;

  if (!info.supported) {
    pill.textContent = 'NO MIDI';
    pill.classList.remove('on');
    txt.textContent = info.error || 'Web MIDI is not supported in this browser.';
  } else if (info.error) {
    pill.textContent = 'MIDI ERR';
    pill.classList.remove('on');
    txt.textContent = info.error;
  } else if (info.connected) {
    const count = info.outputs.length;
    txt.textContent = count
      ? `Connected. ${count} output device${count > 1 ? 's' : ''} found.`
      : 'Web MIDI active, no output devices detected yet. Plug in a MIDI device via USB.';
    pill.textContent = _ctx.midi.enabled && count ? 'MIDI ON' : 'MIDI RDY';
    pill.classList.toggle('on', _ctx.midi.enabled && count > 0);
  } else {
    pill.textContent = 'MIDI OFF';
    pill.classList.remove('on');
  }

  sel.innerHTML = '';
  if (!info.outputs.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No MIDI output';
    sel.appendChild(opt);
  } else {
    info.outputs.forEach((o) => {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.name;
      if (o.id === info.outputId) opt.selected = true;
      sel.appendChild(opt);
    });
  }
}
