(function (global) {
  'use strict';

  /**
   * DSDMenuUI - Controller for Classic Splash Main Menu, In-Game Pause Menu,
   * Save/Load Slot Picker Modal (localStorage + JSON Export/Import), Tutorial Notice, and About Modal.
   */
  const state = {
    initialized: false,
    slotModalMode: 'load', // 'load' | 'save'
    returnToOverlay: 'main', // 'main' | 'pause'
    pauseSubmenu: 'main', // 'main' | 'settings'
    hotkeysModalOpen: false,
    listeningActionId: null
  };

  const dom = {};
  const boundPauseEls = new WeakSet();

  function bindPauseElOnce(el, eventName, handler, options) {
    if (!el || boundPauseEls.has(el)) return;
    boundPauseEls.add(el);
    el.addEventListener(eventName, handler, options);
  }

  const MENU_TYPE_TEXT = 'RECEIVING SIMULATOR';
  let typeTimerId = null;
  let typeAnimState = {
    phase: 'typing',
    charCount: 0
  };

  function cacheDom() {
    dom.mainOverlay = document.getElementById('main-menu-overlay');
    dom.menuLogoTypeText = document.getElementById('menu-logo-type-text');
    dom.menuLogoCursor = document.getElementById('menu-logo-cursor');
    dom.btnNewGame = document.getElementById('btn-menu-new-game');
    dom.btnMainLoad = document.getElementById('btn-menu-load-game');
    dom.btnTutorial = document.getElementById('btn-menu-tutorial');
    dom.btnAbout = document.getElementById('btn-menu-about');
    dom.mainLoadBadge = document.getElementById('menu-load-badge');
    dom.menuVersionFooter = document.getElementById('menu-version-footer');

    dom.hudPauseBtn = document.getElementById('pause-menu-btn');
    dom.pauseOverlay = document.getElementById('pause-menu-overlay');
    dom.pauseMetaText = document.getElementById('pause-shift-summary');
    dom.btnResume = document.getElementById('btn-pause-resume');
    dom.btnPauseSave = document.getElementById('btn-pause-save');
    dom.btnPauseLoad = document.getElementById('btn-pause-load');
    dom.btnPauseSettings = document.getElementById('btn-pause-settings');
    dom.btnPauseSettingsBack = document.getElementById('btn-pause-settings-back');
    dom.pauseMainView = document.getElementById('pause-main-view');
    dom.pauseSettingsView = document.getElementById('pause-settings-view');
    dom.btnReturnMain = document.getElementById('btn-pause-main-menu');
    dom.btnPauseMute = document.getElementById('btn-pause-mute');
    dom.pauseVolSlider = document.getElementById('pause-vol-slider');
    dom.pauseVolVal = document.getElementById('pause-vol-val');
    dom.btnPauseMusicMute = document.getElementById('btn-pause-music-mute');
    dom.pauseMusicSlider = document.getElementById('pause-music-slider');
    dom.pauseMusicVal = document.getElementById('pause-music-val');
    dom.btnPauseGfx = document.getElementById('btn-pause-gfx');
    dom.pauseFpsVal = document.getElementById('pause-fps-val');
    dom.btnPauseFpsHud = document.getElementById('btn-pause-fps-hud');
    dom.btnPauseUiScale = document.getElementById('btn-pause-ui-scale');
    dom.pauseUiScaleInfo = document.getElementById('pause-ui-scale-info');
    dom.btnPauseTouch = document.getElementById('btn-pause-touch');
    dom.pauseTouchInfo = document.getElementById('pause-touch-info');
    dom.pauseHotkeysRow = document.querySelector('.pause-hotkeys-row');
    dom.btnPauseHotkeys = document.getElementById('btn-pause-hotkeys');
    dom.pauseHotkeysInfo = document.getElementById('pause-hotkeys-info');

    dom.hotkeysModal = document.getElementById('hotkeys-modal');
    dom.hkStatusBanner = document.getElementById('hk-status-banner');
    dom.hkCategoriesGrid = document.getElementById('hk-categories-grid');
    dom.btnHotkeysRestore = document.getElementById('btn-hotkeys-restore');
    dom.btnHotkeysRestoreFtr = document.getElementById('btn-hotkeys-restore-ftr');
    dom.btnHotkeysClose = document.getElementById('btn-hotkeys-close');
    dom.btnHotkeysDone = document.getElementById('btn-hotkeys-done');

    dom.saveLoadModal = document.getElementById('save-load-modal');
    dom.slmTitle = document.getElementById('slm-title');
    dom.slmSubtitle = document.getElementById('slm-subtitle');
    dom.slmSlotsList = document.getElementById('slm-slots-list');
    dom.slmStatus = document.getElementById('slm-status-msg');
    dom.slmCloseBtn = document.getElementById('slm-close-btn');
    dom.slmExportBtn = document.getElementById('slm-export-btn');
    dom.slmImportBtn = document.getElementById('slm-import-btn');
    dom.slmImportFile = document.getElementById('slm-import-file');

    dom.infoModal = document.getElementById('menu-info-modal');
    dom.mimTitle = document.getElementById('mim-title');
    dom.mimBody = document.getElementById('mim-body');
    dom.mimCloseBtn = document.getElementById('mim-close-btn');
  }

  function playClick() {
    if (global.SoundSystem && typeof global.SoundSystem.playButtonClick === 'function') {
      global.SoundSystem.playButtonClick();
    }
  }

  function playSuccess() {
    if (global.SoundSystem && typeof global.SoundSystem.playSuccessChime === 'function') {
      global.SoundSystem.playSuccessChime();
    }
  }

  function playError() {
    if (global.SoundSystem && typeof global.SoundSystem.playErrorBuzzer === 'function') {
      global.SoundSystem.playErrorBuzzer();
    }
  }

  function escapeHtml(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatSavedTimestamp(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      });
    } catch (_) {
      return '';
    }
  }

  function fmtIconHtml(text) {
    if (global.SvgIcons && typeof global.SvgIcons.formatHtml === 'function') {
      return global.SvgIcons.formatHtml(text);
    }
    return escapeHtml(text);
  }

  function syncAudioControls() {
    if (global.SoundSystem && typeof global.SoundSystem.getSettings === 'function') {
      const s = global.SoundSystem.getSettings();
      if (dom.btnPauseMute) {
        dom.btnPauseMute.innerHTML = fmtIconHtml(s.muted ? '[[ico:volumeOff]] MUTED' : '[[ico:volumeOn]] SOUND: ON');
        dom.btnPauseMute.classList.toggle('muted', Boolean(s.muted));
      }
      if (dom.pauseVolSlider) {
        const pct = Math.round((Number(s.masterVolume) || 0) * 100);
        dom.pauseVolSlider.value = String(pct);
        if (dom.pauseVolVal) dom.pauseVolVal.textContent = pct + '%';
      }
      if (dom.btnPauseMusicMute) {
        dom.btnPauseMusicMute.innerHTML = fmtIconHtml(s.musicMuted ? '[[ico:volumeOff]] MUSIC: OFF' : '[[ico:volumeOn]] MUSIC: ON');
        dom.btnPauseMusicMute.classList.toggle('muted', Boolean(s.musicMuted));
      }
      if (dom.pauseMusicSlider) {
        const mpct = Math.round((Number(s.musicVolume !== undefined ? s.musicVolume : 0.55) || 0) * 100);
        dom.pauseMusicSlider.value = String(mpct);
        if (dom.pauseMusicVal) dom.pauseMusicVal.textContent = mpct + '%';
      }
    }
    if (global.DSDGraphics && typeof global.DSDGraphics.getSettings === 'function') {
      const gs = global.DSDGraphics.getSettings();
      if (dom.btnPauseGfx) {
        dom.btnPauseGfx.innerHTML = fmtIconHtml('[[ico:terminal]] GFX: ' + String(gs.quality || 'balanced').toUpperCase());
      }
      if (dom.btnPauseFpsHud) {
        dom.btnPauseFpsHud.textContent = gs.showFps ? 'FPS HUD: ON' : 'FPS HUD: OFF';
        dom.btnPauseFpsHud.classList.toggle('active', Boolean(gs.showFps));
      }
      if (dom.pauseFpsVal && typeof global.DSDGraphics.getMetrics === 'function') {
        const m = global.DSDGraphics.getMetrics();
        dom.pauseFpsVal.textContent = m && m.fps > 0 ? `${m.fps} FPS · ${m.avgMs.toFixed(1)}ms` : '-- FPS';
      }
    }
    if (global.DSDUIScale && typeof global.DSDUIScale.getSettings === 'function') {
      const us = global.DSDUIScale.getSettings();
      const pct = Math.round((Number(us.scale) || 1) * 100);
      if (dom.btnPauseUiScale) {
        const modeLabel = us.mode === 'auto' ? 'AUTO' : (pct + '%');
        dom.btnPauseUiScale.innerHTML = fmtIconHtml('[[ico:target]] SCALE: ' + modeLabel);
      }
      if (dom.pauseUiScaleInfo) {
        const tag = us.mode === 'auto'
          ? (us.isTabletAuto ? 'TABLET AUTO' : 'DESKTOP')
          : 'MANUAL';
        dom.pauseUiScaleInfo.textContent = `${pct}% · ${tag}`;
      }
    }
    if (dom.btnPauseTouch || dom.pauseTouchInfo) {
      const rt = global.DSDRuntime;
      const ts = (rt && typeof rt.getTouchControlsSettings === 'function')
        ? rt.getTouchControlsSettings()
        : { mode: 'auto', enabled: false, override: null, detected: false };
      const mode = ts.mode || (ts.override === null ? 'auto' : (ts.override ? 'on' : 'off'));
      if (dom.btnPauseTouch) {
        const label = mode === 'auto' ? 'AUTO' : (ts.enabled ? 'ON' : 'OFF');
        dom.btnPauseTouch.innerHTML = fmtIconHtml('[[ico:scannerArrows]] TOUCH: ' + label);
        dom.btnPauseTouch.classList.toggle('auto', mode === 'auto');
        dom.btnPauseTouch.classList.toggle('muted', mode === 'off');
      }
      if (dom.pauseTouchInfo) {
        const srcTag = mode === 'auto' ? 'AUTO' : 'MANUAL';
        const devTag = ts.enabled ? 'TOUCH UI' : 'DESKTOP';
        dom.pauseTouchInfo.textContent = `${srcTag} · ${devTag}`;
      }
    }
  }

  function isMainMenuAnimationEligible() {
    const g = global.DSDGame;
    if (!dom.mainOverlay || !dom.menuLogoTypeText) return false;
    if (!dom.mainOverlay.classList.contains('active') || dom.mainOverlay.classList.contains('submodal-open')) {
      return false;
    }
    if (g) {
      if (typeof g.isMainMenuOpen === 'function' && !g.isMainMenuOpen()) return false;
      if (typeof g.isSaveLoadModalOpen === 'function' && g.isSaveLoadModalOpen()) return false;
      if (typeof g.isInfoModalOpen === 'function' && g.isInfoModalOpen()) return false;
    }
    return true;
  }

  function stopLogoTypewriter() {
    if (typeTimerId !== null) {
      clearTimeout(typeTimerId);
      typeTimerId = null;
    }
    if (dom.menuLogoCursor) {
      dom.menuLogoCursor.classList.remove('blinking');
    }
  }

  function renderLogoTypewriterFrame() {
    if (dom.menuLogoTypeText) {
      dom.menuLogoTypeText.textContent = MENU_TYPE_TEXT.slice(0, typeAnimState.charCount);
    }
    if (dom.menuLogoCursor) {
      const shouldBlink = typeAnimState.phase === 'hold_end' || typeAnimState.phase === 'hold_empty';
      dom.menuLogoCursor.classList.toggle('blinking', shouldBlink);
    }
  }

  function stepLogoTypewriter() {
    typeTimerId = null;
    if (!isMainMenuAnimationEligible()) {
      stopLogoTypewriter();
      return;
    }

    let delayMs = 85;
    if (typeAnimState.phase === 'typing') {
      if (typeAnimState.charCount < MENU_TYPE_TEXT.length) {
        typeAnimState.charCount += 1;
        delayMs = 85;
      } else {
        typeAnimState.phase = 'hold_end';
        delayMs = 3200;
      }
    } else if (typeAnimState.phase === 'hold_end') {
      typeAnimState.phase = 'backspacing';
      typeAnimState.charCount = Math.max(0, MENU_TYPE_TEXT.length - 1);
      delayMs = 55;
    } else if (typeAnimState.phase === 'backspacing') {
      if (typeAnimState.charCount > 0) {
        typeAnimState.charCount -= 1;
        delayMs = 55;
      } else {
        typeAnimState.phase = 'hold_empty';
        delayMs = 550;
      }
    } else {
      typeAnimState.phase = 'typing';
      typeAnimState.charCount = 0;
      delayMs = 85;
    }

    renderLogoTypewriterFrame();
    typeTimerId = setTimeout(stepLogoTypewriter, delayMs);
  }

  function startLogoTypewriter() {
    if (!isMainMenuAnimationEligible() || typeTimerId !== null) return;
    typeAnimState = { phase: 'typing', charCount: 0 };
    renderLogoTypewriterFrame();
    typeTimerId = setTimeout(stepLogoTypewriter, 120);
  }

  function isLogoTypewriterRunning() {
    return typeTimerId !== null;
  }

  function syncOverlaysFromGame() {
    const g = global.DSDGame;
    if (!g) return;
    const mainOpen = typeof g.isMainMenuOpen === 'function' ? g.isMainMenuOpen() : false;
    const pauseOpen = typeof g.isPauseMenuOpen === 'function' ? g.isPauseMenuOpen() : false;
    const saveOpen = typeof g.isSaveLoadModalOpen === 'function' ? g.isSaveLoadModalOpen() : false;
    const infoOpen = typeof g.isInfoModalOpen === 'function' ? g.isInfoModalOpen() : false;

    if (dom.mainOverlay) {
      dom.mainOverlay.classList.toggle('active', mainOpen);
      dom.mainOverlay.classList.toggle('submodal-open', mainOpen && (saveOpen || infoOpen));
    }
    if (mainOpen && !saveOpen && !infoOpen) startLogoTypewriter();
    else stopLogoTypewriter();
    if (dom.pauseOverlay) {
      const isTut = Boolean(
        (g && typeof g.isTutorialMode === 'function' && g.isTutorialMode()) ||
        (global.DSDTutorial && typeof global.DSDTutorial.isActive === 'function' && global.DSDTutorial.isActive())
      );
      if (!pauseOpen || mainOpen) {
        state.pauseSubmenu = 'main';
      }
      dom.pauseOverlay.classList.toggle('active', pauseOpen && !mainOpen);
      dom.pauseOverlay.classList.toggle('settings-open', pauseOpen && !mainOpen && state.pauseSubmenu === 'settings');
      if (pauseOpen && dom.pauseMetaText && global.ShiftClock && global.ShiftStats) {
        const snap = global.ShiftClock.getTimeSnapshot();
        const score = global.ShiftStats.getLiveScore();
        const scoreStr = (score < 0 ? '-' : '+') + Math.abs(score) + ' pts';
        dom.pauseMetaText.textContent = (snap.tutorialMode || isTut)
          ? `Tutorial · ${snap.formatted12h} · ${scoreStr}`
          : `${snap.dayName} ${snap.dateLabel} · ${snap.formatted12h} · DAY ${snap.workdayIndex}/21 · ${scoreStr}`;
      }
      if (dom.btnPauseSave) {
        dom.btnPauseSave.disabled = isTut;
        dom.btnPauseSave.classList.toggle('muted', isTut);
        const badge = dom.btnPauseSave.querySelector('.menu-badge');
        if (badge) badge.textContent = isTut ? 'TUTORIAL' : 'SLOTS';
      }
      if (dom.btnPauseLoad) {
        dom.btnPauseLoad.disabled = isTut;
        dom.btnPauseLoad.classList.toggle('muted', isTut);
        const badge = dom.btnPauseLoad.querySelector('.menu-badge');
        if (badge) badge.textContent = isTut ? 'TUTORIAL' : 'RESTORE';
      }
    }
    if (dom.saveLoadModal) {
      dom.saveLoadModal.classList.toggle('active', saveOpen);
      dom.saveLoadModal.classList.toggle('from-main-menu', mainOpen);
    }
    if (dom.infoModal) {
      dom.infoModal.classList.toggle('active', infoOpen);
    }
    const pcBrowser = !isMobileOrTabletDevice();
    if (!pcBrowser && state.hotkeysModalOpen) {
      state.hotkeysModalOpen = false;
      state.listeningActionId = null;
    }
    if (dom.pauseHotkeysRow) {
      dom.pauseHotkeysRow.style.display = pcBrowser ? '' : 'none';
    }
    if (dom.btnPauseHotkeys) {
      dom.btnPauseHotkeys.disabled = !pcBrowser;
    }
    if (dom.hotkeysModal) {
      dom.hotkeysModal.classList.toggle('active', Boolean(pcBrowser && state.hotkeysModalOpen));
    }
    if (dom.pauseHotkeysInfo && global.DSDKeybinds) {
      const custom = typeof global.DSDKeybinds.isCustomized === 'function' && global.DSDKeybinds.isCustomized();
      dom.pauseHotkeysInfo.textContent = custom ? 'CUSTOM' : 'DEFAULT';
    }
    if (dom.hudPauseBtn) {
      dom.hudPauseBtn.style.display = mainOpen ? 'none' : 'flex';
    }
    if (dom.mainLoadBadge && global.SaveSystem && typeof global.SaveSystem.hasAnySave === 'function') {
      const hasSave = global.SaveSystem.hasAnySave();
      dom.mainLoadBadge.textContent = hasSave ? 'READY' : 'EMPTY';
      dom.mainLoadBadge.classList.toggle('has-save', hasSave);
    }
    syncAudioControls();
  }

  function setStatusMessage(msg, isError) {
    if (!dom.slmStatus) return;
    dom.slmStatus.textContent = msg || '';
    dom.slmStatus.style.color = isError ? '#f87171' : '#4ade80';
  }

  function renderSaveLoadSlots() {
    if (!dom.slmSlotsList || !global.SaveSystem) return;
    const slots = global.SaveSystem.listSlots();
    const isSave = state.slotModalMode === 'save';

    if (dom.slmTitle) {
      dom.slmTitle.innerHTML = fmtIconHtml(isSave ? '[[ico:save]] SAVE SHIFT PROGRESS' : '[[ico:folder]] LOAD SHIFT PROGRESS');
    }
    if (dom.slmSubtitle) {
      dom.slmSubtitle.textContent = isSave
        ? 'Choose a manual slot (1-3) to snapshot the full dock, clock, receipts, & backstock.'
        : 'Select any saved shift (Autosave or Slots 1-3), or import a .json backup file.';
    }
    if (dom.slmExportBtn) {
      dom.slmExportBtn.style.display = (isSave || global.SaveSystem.hasAnySave()) ? 'inline-flex' : 'none';
    }
    if (dom.slmImportBtn) {
      dom.slmImportBtn.style.display = isSave ? 'none' : 'inline-flex';
    }

    dom.slmSlotsList.innerHTML = slots.map((slot) => {
      const isAuto = slot.slotId === 'autosave';
      const disableRow = (isSave && isAuto) || (!isSave && (!slot.exists || slot.corrupted));
      let detailHtml = '<span class="slm-empty-note">Empty Save Slot</span>';

      if (slot.corrupted) {
        detailHtml = '<span class="slm-corrupt-note">Corrupted Save Data</span>';
      } else if (slot.exists && slot.meta) {
        const m = slot.meta;
        const scoreVal = Number(m.liveScore) || 0;
        const scoreTxt = (scoreVal < 0 ? '-' : '+') + Math.abs(scoreVal) + ' pts';
        const stamp = formatSavedTimestamp(slot.savedAt);
        detailHtml = `
          <div class="slm-meta-main">${escapeHtml(m.dayName || '')} ${escapeHtml(m.dateLabel || '')} · <strong>${escapeHtml(m.timeLabel || '')}</strong> · Day ${escapeHtml(m.workdayIndex || 1)}/21</div>
          <div class="slm-meta-sub">Score: <span style="color:${scoreVal < 0 ? '#f87171' : '#4ade80'};font-weight:800;">${scoreTxt}</span> · Deliveries: ${Number(m.deliveriesCompleted) || 0}/${Number(m.deliveriesTotal) || 0} · Receipts: ${Number(m.receiptsCount) || 0}${stamp ? ' · Saved ' + escapeHtml(stamp) : ''}</div>
        `;
      }

      const actionLabel = isSave
        ? (isAuto ? 'AUTO ONLY' : (slot.exists ? 'OVERWRITE' : 'SAVE HERE'))
        : (slot.exists && !slot.corrupted ? 'LOAD' : 'EMPTY');

      const showExportBtn = slot.exists && !slot.corrupted;
      const showDeleteBtn = Boolean(slot.exists);

      return `
        <div class="slm-slot-row ${isAuto ? 'is-auto' : ''} ${slot.exists ? 'has-data' : ''}">
          <div class="slm-slot-info">
            <div class="slm-slot-name">${escapeHtml(slot.label)}${isAuto ? ' <span class="slm-tag">AUTOMATIC</span>' : ''}</div>
            ${detailHtml}
          </div>
          <div class="slm-slot-actions">
            ${showExportBtn ? `<button type="button" class="slm-mini-btn" data-sl-export="${escapeHtml(slot.slotId)}" title="Export JSON">${fmtIconHtml('[[ico:download]] JSON')}</button>` : ''}
            ${showDeleteBtn ? `<button type="button" class="slm-mini-btn danger" data-sl-delete="${escapeHtml(slot.slotId)}" title="Delete Save">✕</button>` : ''}
            <button type="button" class="slm-primary-btn ${isSave && !isAuto ? 'save-btn' : ''}" data-sl-pick="${escapeHtml(slot.slotId)}" ${disableRow ? 'disabled' : ''}>${actionLabel}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function openSaveLoadModal(mode, fromOverlay) {
    if (global.SaveSystem && typeof global.SaveSystem.isTutorialSaveBlocked === 'function' && global.SaveSystem.isTutorialSaveBlocked()) {
      playClick();
      return;
    }
    state.slotModalMode = (mode === 'save') ? 'save' : 'load';
    state.returnToOverlay = fromOverlay || (global.DSDGame && global.DSDGame.isMainMenuOpen() ? 'main' : 'pause');
    setStatusMessage('', false);
    if (global.DSDGame && typeof global.DSDGame.setSaveLoadModalOpen === 'function') {
      global.DSDGame.setSaveLoadModalOpen(true);
    }
    renderSaveLoadSlots();
    syncOverlaysFromGame();
    playClick();
  }

  function closeSaveLoadModal(silent) {
    if (global.DSDGame && typeof global.DSDGame.setSaveLoadModalOpen === 'function') {
      global.DSDGame.setSaveLoadModalOpen(false);
    }
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function resolveGameVersion() {
    if (global.DSDGame && typeof global.DSDGame.getVersion === 'function') {
      return global.DSDGame.getVersion();
    }
    return global.DSD_GAME_VERSION || 'v0.1.07-0002';
  }

  function openInfoModal(kind) {
    const isTutorial = kind === 'tutorial';
    const ver = resolveGameVersion();
    if (dom.mimTitle) {
      dom.mimTitle.innerHTML = fmtIconHtml(isTutorial ? '[[ico:book]] TRAINING TUTORIAL' : '[[ico:info]] ABOUT 3D DSD RECEIVING SIMULATOR');
    }
    if (dom.mimBody) {
      const kb = global.DSDKeybinds;
      const getLbl = (id, fallback, style) => (kb && typeof kb.getActionKeyLabel === 'function')
        ? (kb.getActionKeyLabel(id, style || 'infotip') || fallback)
        : fallback;
      const moveKeys = getLbl('moveForward', 'W') + getLbl('moveLeft', 'A') + getLbl('moveBackward', 'S') + getLbl('moveRight', 'D');
      const interactKey = getLbl('interact', 'E');
      const jackKey = getLbl('palletJack', 'Space');
      const scannerKey = getLbl('toggleScanner', 'F');
      const receiptsKey = getLbl('toggleReceiptsBar', 'V');
      const prevRecKey = getLbl('receiptPrev', '←', 'arrow');
      const nextRecKey = getLbl('receiptNext', '→', 'arrow');

      if (isTutorial) {
        dom.mimBody.innerHTML = `
          <div class="mim-notice-box">
            <strong>Tutorial Mode — Not Implemented Yet</strong>
            <p>An interactive step-by-step training shift is planned for a future update.</p>
          </div>
          <div class="mim-section">
            <h4>QUICK FIELD BRIEFING</h4>
            <ul>
              <li><strong>Side Door &amp; Dock Trucks:</strong> Open doors with <code>[${escapeHtml(interactKey)}]</code>, let drivers in, inspect temp &amp; verify items with Handheld Scanner <code>[${escapeHtml(scannerKey)}]</code>, then print &amp; hand over Store Receipts.</li>
              <li><strong>Warehouse Trucks (Dept 01):</strong> Prioritize Dept 01 trailers first to avoid Priority Adherence penalties. Hitch the Electric Walkie Jack with <code>[${escapeHtml(jackKey)}]</code> and haul pallets into matching <strong>F / C / D</strong> staging zones.</li>
              <li><strong>End-of-Shift Checklist:</strong> Resolve Night Drops, Backstock Putaway &amp; Audit, Claims Totes, Recall Cart, Home Office Tasks, and Daily Paper Filing before <strong>2:00 PM</strong>.</li>
            </ul>
          </div>
        `;
      } else {
        dom.mimBody.innerHTML = `
          <div class="mim-section">
            <h4>OVERVIEW · <code>${escapeHtml(ver)}</code></h4>
            <p><strong>3D DSD Receiving Simulator</strong> is a first-person 1996 backroom logistics simulation built around authentic Direct Store Delivery workflows, pallet staging, cold-chain compliance, claims sorting, and daily invoice auditing.</p>
          </div>
          <div class="mim-section">
            <h4>CONTROLS (DESKTOP &amp; MOBILE)</h4>
            <ul>
              <li><strong>Desktop:</strong> Click viewport to lock mouse · <code>${escapeHtml(moveKeys)}</code> Move · <code>[${escapeHtml(interactKey)}]</code> Interact / Doors / Drivers / Terminal · <code>[${escapeHtml(jackKey)}]</code> Walkie Jack / Pallets · <code>[${escapeHtml(scannerKey)}]</code> Handheld Scanner · <code>[${escapeHtml(receiptsKey)}]</code> / <code>[${escapeHtml(prevRecKey)}][${escapeHtml(nextRecKey)}]</code> Held Receipts Bar · <code>[ESC]</code> Pause Menu.</li>
              <li><strong>Mobile / Touch:</strong> Left thumbpad to walk · Right screen drag to look · Context action buttons appear automatically above the dock bar · Tap <strong>MENU</strong> top-right to Pause or Save.</li>
            </ul>
          </div>
          <div class="mim-section">
            <h4>SAVING ON GITHUB PAGES</h4>
            <p>Progress auto-saves in your browser's local storage every 5 in-game minutes and when leaving/hiding the tab. Use <strong>Pause → Save Game → ${fmtIconHtml('[[ico:download]]')} JSON</strong> anytime to back up or move saves across devices.</p>
          </div>
        `;
      }
    }
    if (global.DSDGame && typeof global.DSDGame.setInfoModalOpen === 'function') {
      global.DSDGame.setInfoModalOpen(true);
    }
    syncOverlaysFromGame();
    playClick();
  }

  function closeInfoModal(silent) {
    if (global.DSDGame && typeof global.DSDGame.setInfoModalOpen === 'function') {
      global.DSDGame.setInfoModalOpen(false);
    }
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function openPauseMenu() {
    if (!global.DSDGame) return;
    if (global.DSDGame.isMainMenuOpen() || global.DSDGame.isShiftSummaryOpen()) return;
    if (document.exitPointerLock) document.exitPointerLock();
    state.pauseSubmenu = 'main';
    global.DSDGame.setPauseMenuOpen(true);
    syncOverlaysFromGame();
    playClick();
  }

  function setHotkeysBanner(msg, tone) {
    if (!dom.hkStatusBanner) return;
    dom.hkStatusBanner.textContent = msg || 'Select an action key badge below to reassign its hotkey.';
    dom.hkStatusBanner.classList.remove('is-listening', 'is-error', 'is-ok');
    if (tone === 'listening') dom.hkStatusBanner.classList.add('is-listening');
    else if (tone === 'error') dom.hkStatusBanner.classList.add('is-error');
    else if (tone === 'ok') dom.hkStatusBanner.classList.add('is-ok');
  }

  function renderHotkeysModal() {
    if (!dom.hkCategoriesGrid || !global.DSDKeybinds) return;
    const cats = global.DSDKeybinds.getCategories();
    const actions = global.DSDKeybinds.getAllActions();

    dom.hkCategoriesGrid.innerHTML = cats.map((cat) => {
      const catActions = actions.filter((a) => a.category === cat.id);
      if (catActions.length === 0) return '';
      const rowsHtml = catActions.map((a) => {
        const isListening = state.listeningActionId === a.id;
        const badgeText = isListening ? 'PRESS KEY...' : a.keyLabel;
        return `
          <div class="hk-row ${isListening ? 'is-listening' : ''}">
            <div class="hk-row-info">
              <div class="hk-row-label">${escapeHtml(a.label)}</div>
              <div class="hk-row-desc">${escapeHtml(a.description)}</div>
            </div>
            <div class="hk-row-controls">
              ${a.isCustom ? `<button type="button" class="hk-reset-btn" data-hk-reset="${escapeHtml(a.id)}" title="Reset to default (${escapeHtml(global.DSDKeybinds.formatKeyLabel(a.defaultCode))})">↺</button>` : ''}
              <button type="button" class="hk-bind-btn ${a.isCustom ? 'is-custom' : ''} ${isListening ? 'is-listening' : ''}" data-hk-bind="${escapeHtml(a.id)}">${escapeHtml(badgeText)}</button>
            </div>
          </div>
        `;
      }).join('');

      return `
        <section class="hk-category-card" aria-label="${escapeHtml(cat.title)}">
          <div class="hk-cat-hdr">
            <span class="hk-cat-title">${escapeHtml(cat.title)}</span>
            <span class="hk-cat-sub">${escapeHtml(cat.subtitle)}</span>
          </div>
          <div class="hk-rows">${rowsHtml}</div>
        </section>
      `;
    }).join('');
  }

  function isMobileOrTabletDevice(env) {
    const e = env || {};
    const ua = String(e.userAgent !== undefined ? e.userAgent : ((global.navigator && global.navigator.userAgent) || ''));
    const maxTouch = Number(e.maxTouchPoints !== undefined ? e.maxTouchPoints : ((global.navigator && global.navigator.maxTouchPoints) || 0));
    const coarsePointer = e.coarsePointer !== undefined
      ? Boolean(e.coarsePointer)
      : Boolean(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);

    const mobileOrTabletUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Tablet|PlayBook|Silk/i.test(ua) ||
      (/Macintosh/i.test(ua) && maxTouch > 1);
    if (mobileOrTabletUa) return true;
    if (coarsePointer) return true;
    if (!env && global.DSDUIScale && typeof global.DSDUIScale.detectTabletEnvironment === 'function' && global.DSDUIScale.detectTabletEnvironment()) {
      return true;
    }
    return false;
  }

  function openHotkeysModal(silent) {
    if (!dom.hotkeysModal || isMobileOrTabletDevice()) return false;
    state.hotkeysModalOpen = true;
    state.listeningActionId = null;
    renderHotkeysModal();
    setHotkeysBanner('Select an action key badge below to reassign its hotkey.', 'info');
    syncOverlaysFromGame();
    if (!silent) playClick();
    return true;
  }

  function closeHotkeysModal(silent) {
    state.hotkeysModalOpen = false;
    state.listeningActionId = null;
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function closePauseMenu(silent) {
    if (!global.DSDGame) return;
    state.pauseSubmenu = 'main';
    state.hotkeysModalOpen = false;
    state.listeningActionId = null;
    global.DSDGame.setSaveLoadModalOpen(false);
    global.DSDGame.setInfoModalOpen(false);
    global.DSDGame.setPauseMenuOpen(false);
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function openPauseSettings(silent) {
    if (!global.DSDGame) return;
    if (global.DSDGame.isMainMenuOpen() || global.DSDGame.isShiftSummaryOpen()) return;
    if (!global.DSDGame.isPauseMenuOpen()) {
      global.DSDGame.setPauseMenuOpen(true);
    }
    state.pauseSubmenu = 'settings';
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function closePauseSettings(silent) {
    if (!global.DSDGame) return;
    state.pauseSubmenu = 'main';
    syncOverlaysFromGame();
    if (!silent) playClick();
  }

  function togglePauseMenu() {
    if (!global.DSDGame) return;
    if (state.hotkeysModalOpen) {
      if (state.listeningActionId) {
        state.listeningActionId = null;
        renderHotkeysModal();
        setHotkeysBanner('Reassignment canceled.', 'info');
      } else {
        closeHotkeysModal();
      }
      return;
    }
    if (global.DSDGame.isSaveLoadModalOpen()) {
      closeSaveLoadModal();
      return;
    }
    if (global.DSDGame.isInfoModalOpen()) {
      closeInfoModal();
      return;
    }
    if (global.DSDGame.isMainMenuOpen() || global.DSDGame.isShiftSummaryOpen()) return;
    if (global.DSDGame.isPauseMenuOpen()) {
      if (state.pauseSubmenu === 'settings') {
        closePauseSettings();
      } else {
        closePauseMenu();
      }
    } else {
      openPauseMenu();
    }
  }

  function bindEvents() {
    if (dom.btnNewGame) {
      dom.btnNewGame.addEventListener('click', () => {
        playSuccess();
        if (global.DSDGame && typeof global.DSDGame.startNewGame === 'function') {
          global.DSDGame.startNewGame();
        }
        syncOverlaysFromGame();
      });
    }

    if (dom.btnMainLoad) {
      dom.btnMainLoad.addEventListener('click', () => {
        openSaveLoadModal('load', 'main');
      });
    }

    if (dom.btnTutorial) {
      dom.btnTutorial.addEventListener('click', () => {
        if (global.DSDGame && typeof global.DSDGame.startTutorialShift === 'function') {
          playSuccess();
          global.DSDGame.startTutorialShift();
          syncOverlaysFromGame();
        } else {
          openInfoModal('tutorial');
        }
      });
    }

    if (dom.btnAbout) {
      dom.btnAbout.addEventListener('click', () => {
        openInfoModal('about');
      });
    }

    if (dom.hudPauseBtn) {
      const handlePausePress = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openPauseMenu();
      };
      dom.hudPauseBtn.addEventListener('click', handlePausePress);
      dom.hudPauseBtn.addEventListener('touchend', handlePausePress, { passive: false });
    }

    if (dom.btnResume) {
      dom.btnResume.addEventListener('click', () => {
        closePauseMenu();
      });
    }

    if (dom.btnPauseSave) {
      dom.btnPauseSave.addEventListener('click', () => {
        openSaveLoadModal('save', 'pause');
      });
    }

    if (dom.btnPauseLoad) {
      dom.btnPauseLoad.addEventListener('click', () => {
        openSaveLoadModal('load', 'pause');
      });
    }

    if (dom.btnPauseSettings) {
      dom.btnPauseSettings.addEventListener('click', () => {
        openPauseSettings();
      });
    }

    if (dom.btnPauseSettingsBack) {
      dom.btnPauseSettingsBack.addEventListener('click', () => {
        closePauseSettings();
      });
    }

    if (dom.btnReturnMain) {
      dom.btnReturnMain.addEventListener('click', () => {
        state.pauseSubmenu = 'main';
        playClick();
        if (global.DSDGame && typeof global.DSDGame.returnToMainMenu === 'function') {
          global.DSDGame.returnToMainMenu();
        }
        syncOverlaysFromGame();
      });
    }

    global.addEventListener('dsd-ui-scale-change', () => {
      syncAudioControls();
    });
    global.addEventListener('dsd-touch-controls-change', () => {
      syncAudioControls();
    });
    global.addEventListener('dsd-keybinds-change', () => {
      if (state.hotkeysModalOpen) renderHotkeysModal();
      syncOverlaysFromGame();
    });

    bindPauseElOnce(global, 'keydown', (e) => {
      if (!state.hotkeysModalOpen) return;
      if (state.listeningActionId) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        if (e.code === 'Escape') {
          state.listeningActionId = null;
          renderHotkeysModal();
          setHotkeysBanner('Reassignment canceled.', 'info');
          playClick();
          return;
        }
        if (global.DSDKeybinds) {
          const actionId = state.listeningActionId;
          const res = global.DSDKeybinds.setBinding(actionId, e.code);
          if (res && res.ok) {
            state.listeningActionId = null;
            renderHotkeysModal();
            const actions = global.DSDKeybinds.getAllActions();
            const act = actions.find((x) => x.id === actionId);
            const label = act ? act.label : actionId;
            const keyName = global.DSDKeybinds.formatKeyLabel(res.code);
            const swapNote = res.swappedLabel ? ' (swapped with ' + res.swappedLabel + ')' : '';
            setHotkeysBanner('Assigned "' + label + '" to [' + keyName + ']' + swapNote + '.', 'ok');
            playSuccess();
          } else {
            playError();
            setHotkeysBanner((res && res.error) || 'Key cannot be assigned.', 'error');
          }
        }
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        closeHotkeysModal();
      }
    }, true);

    if (dom.slmCloseBtn) {
      dom.slmCloseBtn.addEventListener('click', () => closeSaveLoadModal());
    }

    if (dom.mimCloseBtn) {
      dom.mimCloseBtn.addEventListener('click', () => closeInfoModal());
    }

    if (dom.slmSlotsList) {
      dom.slmSlotsList.addEventListener('click', (e) => {
        const pickBtn = e.target.closest('[data-sl-pick]');
        if (pickBtn) {
          const slotId = pickBtn.getAttribute('data-sl-pick');
          if (state.slotModalMode === 'save') {
            const res = global.SaveSystem.saveGame(slotId);
            if (res.ok) {
              playSuccess();
              setStatusMessage(`Saved to ${res.label} (${res.meta.dateLabel} · ${res.meta.timeLabel})`, false);
              renderSaveLoadSlots();
            } else {
              playError();
              setStatusMessage('Save failed: ' + (res.error || 'Unknown error'), true);
            }
          } else {
            const res = global.SaveSystem.loadGame(slotId);
            if (res.ok) {
              playSuccess();
              closeSaveLoadModal(true);
              closePauseMenu(true);
              if (global.DSDGame && typeof global.DSDGame.syncAfterLoad === 'function') {
                global.DSDGame.syncAfterLoad();
              }
              syncOverlaysFromGame();
            } else {
              playError();
              setStatusMessage('Load failed: ' + (res.error || 'Unable to load slot'), true);
            }
          }
          return;
        }

        const expBtn = e.target.closest('[data-sl-export]');
        if (expBtn && global.SaveSystem) {
          const slotId = expBtn.getAttribute('data-sl-export');
          const res = global.SaveSystem.downloadSaveFile(slotId);
          if (res.ok) {
            playClick();
            setStatusMessage(`Exported ${res.filename}`, false);
          } else {
            playError();
            setStatusMessage('Export failed: ' + (res.error || 'Unknown error'), true);
          }
          return;
        }

        const delBtn = e.target.closest('[data-sl-delete]');
        if (delBtn && global.SaveSystem) {
          const slotId = delBtn.getAttribute('data-sl-delete');
          global.SaveSystem.deleteSave(slotId);
          playClick();
          setStatusMessage(`Deleted ${slotId.toUpperCase()}`, false);
          renderSaveLoadSlots();
          syncOverlaysFromGame();
        }
      });
    }

    if (dom.slmExportBtn && global.SaveSystem) {
      dom.slmExportBtn.addEventListener('click', () => {
        const res = global.SaveSystem.downloadSaveFile(null);
        if (res.ok) {
          playClick();
          setStatusMessage(`Downloaded ${res.filename}`, false);
        } else {
          playError();
          setStatusMessage('Export failed: ' + (res.error || 'Unknown error'), true);
        }
      });
    }

    if (dom.slmImportBtn && dom.slmImportFile) {
      dom.slmImportBtn.addEventListener('click', () => {
        playClick();
        dom.slmImportFile.value = '';
        dom.slmImportFile.click();
      });
      dom.slmImportFile.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const res = global.SaveSystem.importSaveJson(String(reader.result || ''), {
            targetSlot: 'autosave',
            loadImmediately: true
          });
          if (res.ok) {
            playSuccess();
            closeSaveLoadModal(true);
            closePauseMenu(true);
            if (global.DSDGame && typeof global.DSDGame.syncAfterLoad === 'function') {
              global.DSDGame.syncAfterLoad();
            }
            syncOverlaysFromGame();
          } else {
            playError();
            setStatusMessage('Import failed: ' + (res.error || 'Invalid save file'), true);
          }
        };
        reader.readAsText(file);
      });
    }
  }

  function bindPauseSettingsControls() {
    bindPauseElOnce(dom.btnPauseMute, 'click', () => {
      if (global.SoundSystem && typeof global.SoundSystem.toggleMute === 'function') {
        global.SoundSystem.toggleMute();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.pauseVolSlider, 'input', () => {
      if (global.SoundSystem && typeof global.SoundSystem.setSettings === 'function') {
        const v = Math.max(0, Math.min(1, Number(dom.pauseVolSlider.value) / 100));
        global.SoundSystem.setSettings({ masterVolume: v, muted: v === 0 });
        syncAudioControls();
      }
    });

    bindPauseElOnce(dom.btnPauseMusicMute, 'click', () => {
      if (global.SoundSystem && typeof global.SoundSystem.toggleMusicMute === 'function') {
        global.SoundSystem.toggleMusicMute();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.pauseMusicSlider, 'input', () => {
      if (global.SoundSystem && typeof global.SoundSystem.setSettings === 'function') {
        const v = Math.max(0, Math.min(1, Number(dom.pauseMusicSlider.value) / 100));
        global.SoundSystem.setSettings({ musicVolume: v, musicMuted: v === 0 });
        syncAudioControls();
      }
    });

    bindPauseElOnce(dom.btnPauseGfx, 'click', () => {
      if (global.DSDGraphics && typeof global.DSDGraphics.cycleQuality === 'function') {
        global.DSDGraphics.cycleQuality();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.btnPauseFpsHud, 'click', () => {
      if (global.DSDGraphics && typeof global.DSDGraphics.toggleFpsHud === 'function') {
        global.DSDGraphics.toggleFpsHud();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.btnPauseUiScale, 'click', () => {
      if (global.DSDUIScale && typeof global.DSDUIScale.cycleMode === 'function') {
        global.DSDUIScale.cycleMode();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.btnPauseTouch, 'click', () => {
      if (dom.btnPauseTouch && typeof dom.btnPauseTouch.blur === 'function') dom.btnPauseTouch.blur();
      if (global.DSDRuntime && typeof global.DSDRuntime.toggleTouchControls === 'function') {
        global.DSDRuntime.toggleTouchControls();
        syncAudioControls();
        playClick();
      }
    });

    bindPauseElOnce(dom.btnPauseHotkeys, 'click', () => {
      openHotkeysModal();
    });

    bindPauseElOnce(dom.btnHotkeysClose, 'click', () => {
      closeHotkeysModal();
    });

    bindPauseElOnce(dom.btnHotkeysDone, 'click', () => {
      closeHotkeysModal();
    });

    const handleRestoreDefaults = () => {
      state.listeningActionId = null;
      if (global.DSDKeybinds && typeof global.DSDKeybinds.restoreDefaults === 'function') {
        global.DSDKeybinds.restoreDefaults();
      }
      renderHotkeysModal();
      setHotkeysBanner('All hotkeys restored to defaults.', 'ok');
      playSuccess();
    };
    bindPauseElOnce(dom.btnHotkeysRestore, 'click', handleRestoreDefaults);
    bindPauseElOnce(dom.btnHotkeysRestoreFtr, 'click', handleRestoreDefaults);

    bindPauseElOnce(dom.hkCategoriesGrid, 'click', (e) => {
      if (!global.DSDKeybinds) return;
      const resetBtn = e.target.closest('[data-hk-reset]');
      if (resetBtn) {
        const actionId = resetBtn.getAttribute('data-hk-reset');
        state.listeningActionId = null;
        const res = global.DSDKeybinds.resetAction(actionId);
        renderHotkeysModal();
        if (res && res.ok) {
          setHotkeysBanner('Reset hotkey to default [' + global.DSDKeybinds.formatKeyLabel(res.code) + '].', 'ok');
          playClick();
        }
        return;
      }
      const bindBtn = e.target.closest('[data-hk-bind]');
      if (bindBtn) {
        const actionId = bindBtn.getAttribute('data-hk-bind');
        state.listeningActionId = (state.listeningActionId === actionId) ? null : actionId;
        renderHotkeysModal();
        if (state.listeningActionId) {
          const act = global.DSDKeybinds.getAllActions().find((x) => x.id === actionId);
          setHotkeysBanner('Press a new key for "' + (act ? act.label : actionId) + '" (ESC to cancel)...', 'listening');
        } else {
          setHotkeysBanner('Reassignment canceled.', 'info');
        }
        playClick();
      }
    });
  }

  function init() {
    cacheDom();
    if (dom.menuVersionFooter) {
      dom.menuVersionFooter.textContent = resolveGameVersion();
    }
    if (!state.initialized) {
      state.initialized = true;
      bindEvents();
    }
    bindPauseSettingsControls();
    syncOverlaysFromGame();
  }

  global.DSDMenuUI = {
    init: init,
    syncOverlaysFromGame: syncOverlaysFromGame,
    openPauseMenu: openPauseMenu,
    closePauseMenu: closePauseMenu,
    openPauseSettings: openPauseSettings,
    closePauseSettings: closePauseSettings,
    getPauseSubmenu: () => state.pauseSubmenu,
    togglePauseMenu: togglePauseMenu,
    openSaveLoadModal: openSaveLoadModal,
    closeSaveLoadModal: closeSaveLoadModal,
    openInfoModal: openInfoModal,
    closeInfoModal: closeInfoModal,
    openHotkeysModal: openHotkeysModal,
    closeHotkeysModal: closeHotkeysModal,
    isHotkeysModalOpen: () => Boolean(state.hotkeysModalOpen),
    isMobileOrTabletDevice: isMobileOrTabletDevice,
    isPcBrowser: () => !isMobileOrTabletDevice(),
    isLogoTypewriterRunning: isLogoTypewriterRunning
  };
})(window);
