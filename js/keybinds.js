(function (global) {
  'use strict';

  /**
   * DSDKeybinds - Central hotkey assignment registry, validation, and localStorage persistence.
   * Disallows Function keys (F1-F24), Lock keys (CapsLock/NumLock/ScrollLock),
   * Modifier keys, and reserved browser/system keys.
   */
  const STORAGE_KEY = 'dsd_rec_sim_keybinds_v1';

  const CATEGORIES = Object.freeze([
    { id: 'movement', title: 'MOVEMENT', subtitle: 'Walking & directional controls' },
    { id: 'actions', title: 'CORE ACTIONS', subtitle: 'Doors, drivers, scanner & pallet jack' },
    { id: 'hud', title: 'HUD & OVERLAYS', subtitle: 'Quick-toggle panels & indicators' },
    { id: 'scanner', title: 'SCANNER & RECEIPTS', subtitle: 'Handheld keypad & receipt switching' }
  ]);

  const ACTIONS = Object.freeze([
    // Movement
    { id: 'moveForward', category: 'movement', scope: 'global', label: 'Move Forward', description: 'Walk forward (Arrow Up also active)', defaultCode: 'KeyW' },
    { id: 'moveBackward', category: 'movement', scope: 'global', label: 'Move Backward', description: 'Walk backward (Arrow Down also active)', defaultCode: 'KeyS' },
    { id: 'moveLeft', category: 'movement', scope: 'global', label: 'Strafe Left', description: 'Walk left (Arrow Left also active)', defaultCode: 'KeyA' },
    { id: 'moveRight', category: 'movement', scope: 'global', label: 'Strafe Right', description: 'Walk right (Arrow Right also active)', defaultCode: 'KeyD' },

    // Core Actions
    { id: 'interact', category: 'actions', scope: 'global', label: 'Interact / Use', description: 'Doors, drivers, terminal, archive & cases', defaultCode: 'KeyE' },
    { id: 'palletJack', category: 'actions', scope: 'global', label: 'Pallet Jack / Pallet', description: 'Equip jack or lift & drop pallets', defaultCode: 'Space' },
    { id: 'toggleScanner', category: 'actions', scope: 'global', label: 'Toggle Hand Scanner', description: 'Equip or holster Handheld Scanner', defaultCode: 'KeyF' },
    { id: 'quickScan', category: 'actions', scope: 'global', label: 'Quick Scan Barcode', description: 'Trigger scanner laser on target item', defaultCode: 'KeyR' },
    { id: 'nightDropTerminal', category: 'actions', scope: 'global', label: 'Night Drop → Terminal', description: 'Open Terminal Create Receipt when Night Drop open', defaultCode: 'KeyT' },

    // HUD & Overlays
    { id: 'toggleDeliveries', category: 'hud', scope: 'global', label: 'Pending Deliveries', description: 'Expand or collapse Pending Deliveries panel', defaultCode: 'KeyP' },
    { id: 'toggleMessages', category: 'hud', scope: 'global', label: 'Message Log', description: 'Open or close Command Bar Message Log', defaultCode: 'KeyL' },
    { id: 'toggleLegend', category: 'hud', scope: 'global', label: 'Remaining Work Legend', description: 'Toggle Remaining Work breakdown popover', defaultCode: 'KeyK' },
    { id: 'toggleCalendar', category: 'hud', scope: 'global', label: 'Shift Calendar', description: 'Toggle February 1996 shift calendar popover', defaultCode: 'KeyC' },
    { id: 'toggleDoorLights', category: 'hud', scope: 'global', label: 'Dock Beacons', description: 'Toggle Dock Door Lights status popup', defaultCode: 'KeyB' },
    { id: 'toggleReceiptsBar', category: 'hud', scope: 'global', label: 'Held Receipts Bar', description: 'Toggle printed receipt slips bar', defaultCode: 'KeyV' },

    // Scanner & Receipts
    { id: 'receiptPrev', category: 'scanner', scope: 'scanner', label: 'Previous Held Receipt', description: 'Cycle left through held printed slips', defaultCode: 'ArrowLeft' },
    { id: 'receiptNext', category: 'scanner', scope: 'scanner', label: 'Next Held Receipt', description: 'Cycle right through held printed slips', defaultCode: 'ArrowRight' },
    { id: 'scannerConfirm', category: 'scanner', scope: 'scanner', label: 'Scanner ENT / Confirm', description: 'Confirm active screen or input on Scanner', defaultCode: 'Enter' },
    { id: 'scannerClear', category: 'scanner', scope: 'scanner', label: 'Scanner CLR / Backspace', description: 'Clear or backspace on Scanner keypad', defaultCode: 'Backspace' },
    { id: 'scannerMinus', category: 'scanner', scope: 'scanner', label: 'Scanner Credit / Minus (-)', description: 'Toggle negative/credit quantity mode', defaultCode: 'Minus' },
    { id: 'scannerTotals', category: 'scanner', scope: 'scanner', label: 'Scanner F2 Totals', description: 'Open Totals & Costs screen on Scanner', defaultCode: 'NumpadMultiply' },
    { id: 'scannerItemList', category: 'scanner', scope: 'scanner', label: 'Scanner F4 Item List', description: 'Open Item List or Cart on Scanner', defaultCode: 'Slash' },
    { id: 'scannerFinalize', category: 'scanner', scope: 'scanner', label: 'Scanner F5 Finalize', description: 'Finalize receipt, order, or audit on Scanner', defaultCode: 'NumpadAdd' }
  ]);

  const ACTIONS_BY_ID = {};
  ACTIONS.forEach((a) => {
    ACTIONS_BY_ID[a.id] = a;
  });

  const DISALLOWED_LOCK_CODES = new Set([
    'CapsLock', 'NumLock', 'ScrollLock'
  ]);

  const DISALLOWED_MODIFIER_CODES = new Set([
    'ShiftLeft', 'ShiftRight',
    'ControlLeft', 'ControlRight',
    'AltLeft', 'AltRight',
    'MetaLeft', 'MetaRight',
    'OSLeft', 'OSRight'
  ]);

  const DISALLOWED_SYSTEM_CODES = new Set([
    'Escape', 'Tab', 'PrintScreen', 'Pause', 'ContextMenu',
    'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'Help', 'Clear', 'Power', 'Sleep', 'WakeUp', 'Unidentified',
    'Fn', 'FnLock', 'Convert', 'NonConvert', 'KanaMode', 'Lang1', 'Lang2'
  ]);

  function isDisallowedKeyCode(code) {
    const raw = String(code || '').trim();
    if (!raw || raw === 'Unidentified') {
      return { disallowed: true, reason: 'Unrecognized or empty key cannot be assigned.' };
    }
    if (/^F\d{1,2}$/i.test(raw)) {
      return { disallowed: true, reason: 'Function keys (F1-F24) are reserved and cannot be assigned.' };
    }
    if (DISALLOWED_LOCK_CODES.has(raw)) {
      return { disallowed: true, reason: 'Lock keys (Caps Lock, Num Lock, Scroll Lock) cannot be assigned.' };
    }
    if (DISALLOWED_MODIFIER_CODES.has(raw)) {
      return { disallowed: true, reason: 'Modifier keys (Shift, Ctrl, Alt, Meta) cannot be assigned.' };
    }
    if (DISALLOWED_SYSTEM_CODES.has(raw) || /^(AudioVolume|Browser|Media|Launch)/i.test(raw)) {
      return { disallowed: true, reason: 'System/reserved key "' + formatKeyLabel(raw) + '" cannot be assigned.' };
    }
    return { disallowed: false, reason: '' };
  }

  const bindings = {};

  function applyDefaultBindings() {
    ACTIONS.forEach((a) => {
      bindings[a.id] = a.defaultCode;
    });
  }

  function loadFromStorage() {
    applyDefaultBindings();
    try {
      if (!global.localStorage) return;
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const map = (parsed && parsed.bindings && typeof parsed.bindings === 'object') ? parsed.bindings : parsed;
      if (!map || typeof map !== 'object') return;
      Object.keys(map).forEach((id) => {
        if (!ACTIONS_BY_ID[id]) return;
        const code = String(map[id] || '').trim();
        if (!isDisallowedKeyCode(code).disallowed) {
          bindings[id] = code;
        }
      });
    } catch (_) {
      // Safe fallback to defaults if storage is blocked or malformed
    }
  }

  function saveToStorage() {
    try {
      if (!global.localStorage) return;
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, bindings: bindings }));
    } catch (_) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function emitChange(detail) {
    try {
      if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('dsd-keybinds-change', { detail: detail || {} }));
      }
    } catch (_) {
      // Ignore environments without CustomEvent
    }
  }

  const KEY_LABEL_MAP = Object.freeze({
    Space: 'SPACE',
    Enter: 'ENTER',
    NumpadEnter: 'NUM ENTER',
    Backspace: 'BKSP',
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
    ArrowLeft: 'LEFT',
    ArrowRight: 'RIGHT',
    Minus: '-',
    Equal: '=',
    Slash: '/',
    Backslash: '\\',
    Comma: ',',
    Period: '.',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Backquote: '`',
    NumpadAdd: 'NUM +',
    NumpadSubtract: 'NUM -',
    NumpadMultiply: 'NUM *',
    NumpadDivide: 'NUM /',
    NumpadDecimal: 'NUM .'
  });

  function formatKeyLabel(code) {
    const raw = String(code || '').trim();
    if (!raw) return '—';
    if (KEY_LABEL_MAP[raw]) return KEY_LABEL_MAP[raw];
    if (/^Key([A-Z])$/.test(raw)) return raw.slice(3);
    if (/^Digit([0-9])$/.test(raw)) return raw.slice(5);
    if (/^Numpad([0-9])$/.test(raw)) return 'NUM ' + raw.slice(6);
    return raw.toUpperCase();
  }

  function getBinding(actionId) {
    if (bindings[actionId]) return bindings[actionId];
    return ACTIONS_BY_ID[actionId] ? ACTIONS_BY_ID[actionId].defaultCode : '';
  }

  function getActionKeyLabel(actionId, style) {
    const code = getBinding(actionId);
    if (!code) return '';
    if (style === 'infotip' || style === 'title') {
      if (code === 'Space') return 'Space';
      if (code === 'Enter') return 'Enter';
      if (code === 'Backspace') return 'Bksp';
    }
    if (style === 'arrow') {
      if (code === 'ArrowLeft') return '←';
      if (code === 'ArrowRight') return '→';
      if (code === 'ArrowUp') return '↑';
      if (code === 'ArrowDown') return '↓';
    }
    return formatKeyLabel(code);
  }

  function getDefaultBinding(actionId) {
    return ACTIONS_BY_ID[actionId] ? ACTIONS_BY_ID[actionId].defaultCode : '';
  }

  function setBinding(actionId, code) {
    const action = ACTIONS_BY_ID[actionId];
    if (!action) {
      return { ok: false, error: 'Unknown action: ' + actionId };
    }
    const check = isDisallowedKeyCode(code);
    if (check.disallowed) {
      return { ok: false, error: check.reason, disallowed: true };
    }
    const cleanCode = String(code).trim();
    const prevCode = bindings[actionId] || action.defaultCode;
    if (prevCode === cleanCode) {
      return { ok: true, actionId: actionId, code: cleanCode, swappedWith: null };
    }

    // Swap if another action in the same scope already holds cleanCode
    let swappedAction = null;
    for (let i = 0; i < ACTIONS.length; i++) {
      const other = ACTIONS[i];
      if (other.id === actionId) continue;
      if (other.scope !== action.scope) continue;
      if (bindings[other.id] === cleanCode) {
        bindings[other.id] = prevCode;
        swappedAction = other;
        break;
      }
    }

    bindings[actionId] = cleanCode;
    saveToStorage();
    emitChange({ actionId: actionId, code: cleanCode, swappedWith: swappedAction ? swappedAction.id : null });
    return {
      ok: true,
      actionId: actionId,
      code: cleanCode,
      swappedWith: swappedAction ? swappedAction.id : null,
      swappedLabel: swappedAction ? swappedAction.label : null
    };
  }

  function resetAction(actionId) {
    const action = ACTIONS_BY_ID[actionId];
    if (!action) return { ok: false, error: 'Unknown action: ' + actionId };
    return setBinding(actionId, action.defaultCode);
  }

  function restoreDefaults() {
    applyDefaultBindings();
    saveToStorage();
    emitChange({ restoredDefaults: true });
    return exportBindings();
  }

  function isCustomized() {
    return ACTIONS.some((a) => bindings[a.id] !== a.defaultCode);
  }

  function matchesEvent(actionId, e) {
    if (!e || !e.code) return false;
    const bound = getBinding(actionId);
    if (!bound) return false;
    if (e.code === bound) return true;
    // Support Numpad equivalents cleanly when action uses the standard matching key
    if (bound === 'Enter' && e.code === 'NumpadEnter') return true;
    if (bound === 'Minus' && e.code === 'NumpadSubtract') return true;
    if (bound === 'Slash' && e.code === 'NumpadDivide') return true;
    if (bound === 'NumpadAdd' && e.key === '+') return true;
    if (bound === 'NumpadMultiply' && e.key === '*') return true;
    return false;
  }

  function getCategories() {
    return CATEGORIES.slice();
  }

  function getAllActions() {
    return ACTIONS.map((a) => Object.assign({}, a, {
      code: getBinding(a.id),
      keyLabel: formatKeyLabel(getBinding(a.id)),
      isCustom: getBinding(a.id) !== a.defaultCode
    }));
  }

  function exportBindings() {
    return Object.assign({}, bindings);
  }

  loadFromStorage();

  global.DSDKeybinds = {
    STORAGE_KEY: STORAGE_KEY,
    CATEGORIES: CATEGORIES,
    isDisallowedKeyCode: isDisallowedKeyCode,
    formatKeyLabel: formatKeyLabel,
    getCategories: getCategories,
    getAllActions: getAllActions,
    getBinding: getBinding,
    getActionKeyLabel: getActionKeyLabel,
    getDefaultBinding: getDefaultBinding,
    setBinding: setBinding,
    resetAction: resetAction,
    restoreDefaults: restoreDefaults,
    isCustomized: isCustomized,
    matchesEvent: matchesEvent,
    exportBindings: exportBindings
  };
})(window);
