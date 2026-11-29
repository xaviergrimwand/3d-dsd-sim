(function (global) {
  'use strict';

  /**
   * DSDCatalog - Loads departments, vendors, products, PLUs, warehouse claim items,
   * and recall products from ./data/dsd-catalog.json and provides lookup helpers.
   */
  const SHIFT_CONFIG = Object.freeze({
    shiftStartHour: 6,
    shiftDurationHours: 8,
    overtimeWindowHours: 1,
    timeSpeedMultiplier: 1,
    msPerGameMinute: 6000,
    deliveryCutoffHour: 12,
    minWarehouseTrucksPerDay: 1,
    maxWarehouseTrucksPerDay: 2,
    minDeliveriesPerDay: 8,
    maxDeliveriesPerDay: 10,
    maxDryPallets: 8,
    maxChilledPallets: 6,
    maxFrozenPallets: 6,
    minNightDrops: 0,
    maxNightDrops: 2,
    minNightDropCases: 2,
    maxNightDropCases: 4,
    nightDropCreditChance: 0.35,
    minTasks: 1,
    maxTasks: 2,
    taskCutoffMinute: 690, // 11:30 AM stop dropping daily Home Office tasks
    taskFrequencySec: 180,
    discrepancyRate: 25,
    backstockPullMinPercent: 20,
    backstockPullMaxPercent: 50,
    startDate: { month: 1, day: 1, year: 1996 }, // Feb 1, 1996 (0-indexed month)
    endCampaignDate: { month: 2, day: 1, year: 1996 } // Past Feb 29, 1996 (21 working days)
  });

  const SCORING_CONFIG = Object.freeze({
    positive: Object.freeze({
      nightDropCheckin: 200,
      sideDoorCheckin: 150,
      truckCheckin: 200,
      warehouseUnload: 350,
      taskComplete: 250,
      recallComplete: 500,
      suppliesPutAway: 300,
      claimsAllDone: 400,
      backstockPutAway: 300,
      backstockInventoried: 300,
      filingComplete: 250
    }),
    negative: Object.freeze({
      refuseGoodMerch: -300,
      acceptOutOfTemp: -800,
      missedTempCheck: -150,
      inaccurateInvoice: -100,
      priorityViolation: -150,
      outstandingSideDoor: -200,
      outstandingTruck: -200,
      outstandingNightDrop: -150,
      warehouseNotUnloaded: -400,
      claimsNotDone: -300,
      suppliesNotPutAway: -200,
      backstockNotPutAway: -200,
      backstockNotInventoried: -200,
      recallNotDone: -500,
      taskNotDone: -250,
      doorLeftOpen: -200,
      doorLeftOpenProlonged: -100,
      supplyOutOfStock: -200,
      wrongClaimDisposition: -50,
      wrongHazwasteDisposition: -150,
      wrongTaskAction: -100,
      overtimePenalty: -100,
      openInitialReceipt: -100
    })
  });

  const TEMP_MAP = { refrigerated: 'chilled', chilled: 'chilled', frozen: 'frozen', ambient: 'ambient' };
  const CASE_SIZE_BY_DIM = { small: 12, medium: 8, large: 4 };
  const CREDIT_DEPTS = [10, 11, 13, 14, 15, 20, 21, 23, 30, 31, 32, 60];
  const NO_CREDIT_PRODUCE_DEPTS = [12, 22];
  const PREAMBLE_REGEX = /^[1-9]\d{2}$/;
  const INVOICE_REGEX = /^[1-9]\d{2}(?!000)\d{3}$/;
  const KNOWN_FALLBACK_PREAMBLES = Object.freeze({
    '011': '110',
    '101': '582',
    '143': '762',
    '151': '551',
    '154': '482',
    '201': '884',
    '601': '880'
  });

  function resolveUnitsPerCase(prodOrSize, fallbackSize) {
    if (prodOrSize && typeof prodOrSize === 'object') {
      const explicit = Number(prodOrSize.unitsPerCase);
      if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
      const sz = String(prodOrSize.size || fallbackSize || 'medium').toLowerCase();
      return CASE_SIZE_BY_DIM[sz] || 8;
    }
    if (typeof prodOrSize === 'number' && Number.isFinite(prodOrSize) && prodOrSize > 0) {
      return Math.round(prodOrSize);
    }
    const sz = String(prodOrSize || fallbackSize || 'medium').toLowerCase();
    return CASE_SIZE_BY_DIM[sz] || 8;
  }

  let loaded = false;
  let loadPromise = null;

  const departments = {};
  const recallProducts = [];
  const warehouseClaimProducts = [];
  const allVendorEntries = [];
  const allProducts = [];
  const productsByCode = {};
  const vendorsByNo = {};
  const vendorsByPreamble = {};
  const warehouseClaimProductsByCode = {};
  const vendorInvoiceSeqs = {};
  const archiveBaselineSeqs = {};
  let lastPreambleValidation = { valid: true, vendorCount: 0, uniquePreambleCount: 0, errors: [], preamblesByVendor: {}, vendorsByPreamble: {} };

  function clearObject(obj) {
    Object.keys(obj).forEach((k) => { delete obj[k]; });
  }

  function hydrate(data) {
    clearObject(departments);
    clearObject(productsByCode);
    clearObject(vendorsByNo);
    clearObject(vendorsByPreamble);
    clearObject(warehouseClaimProductsByCode);
    recallProducts.length = 0;
    warehouseClaimProducts.length = 0;
    allVendorEntries.length = 0;
    allProducts.length = 0;

    const rawDepts = (data && data.departments) || {};
    Object.keys(rawDepts).forEach((deptNo) => {
      const dept = rawDepts[deptNo];
      departments[deptNo] = dept;
      if (!dept || !dept.vendors) return;
      const deptNumber = parseInt(deptNo, 10);

      Object.keys(dept.vendors).forEach((vendorNo) => {
        const vendor = dept.vendors[vendorNo];
        const vendorProducts = [];

        if (vendor.products) {
          Object.keys(vendor.products).forEach((code) => {
            const prod = vendor.products[code];
            const type = prod.type || 'ambient';
            const size = prod.size || 'medium';
            const unitsPerCase = deptNumber === 1 ? 1 : resolveUnitsPerCase(prod, size);
            const entry = {
              id: prod.id || code,
              name: prod.name,
              type: type,
              temp: prod.temp || TEMP_MAP[type] || 'ambient',
              size: size,
              unitsPerCase: unitsPerCase,
              price: Number(prod.price) || 0,
              code: String(code),
              deptNo: String(deptNo),
              notScannable: Boolean(prod.notScannable),
              claimKeywords: Array.isArray(prod.claimKeywords) ? prod.claimKeywords.slice() : []
            };
            vendorProducts.push(entry);
            if (!productsByCode[entry.code]) {
              productsByCode[entry.code] = entry;
              allProducts.push(entry);
            }
          });
        }

        const givesCredit = !NO_CREDIT_PRODUCE_DEPTS.includes(deptNumber) &&
          (vendor.givesCredit !== undefined ? Boolean(vendor.givesCredit) : CREDIT_DEPTS.includes(deptNumber));
        const rawPreamble = vendor.invoicePreamble !== undefined && vendor.invoicePreamble !== null
          ? String(vendor.invoicePreamble).trim()
          : '';

        const vendorEntry = {
          vendorNo: String(vendorNo),
          name: vendor.name,
          type: vendor.type || 'side_door',
          invoicePreamble: rawPreamble,
          deptNo: String(deptNo),
          deptName: dept.name,
          products: vendorProducts,
          givesCredit: givesCredit
        };
        allVendorEntries.push(vendorEntry);
        vendorsByNo[vendorEntry.vendorNo] = vendorEntry;
        if (PREAMBLE_REGEX.test(rawPreamble) && !vendorsByPreamble[rawPreamble]) {
          vendorsByPreamble[rawPreamble] = vendorEntry;
        }
      });
    });

    const rawClaims = (data && Array.isArray(data.warehouseClaimProducts)) ? data.warehouseClaimProducts : [];
    rawClaims.forEach((p) => {
      const series = Math.floor(parseInt(p.deptNo, 10) / 10);
      const type = series === 3 ? 'frozen' : (series === 2 ? 'refrigerated' : 'ambient');
      const size = p.size || 'medium';
      const entry = {
        id: 'wcp_' + p.code,
        name: p.name,
        code: String(p.code),
        type: type,
        temp: TEMP_MAP[type],
        size: size,
        unitsPerCase: resolveUnitsPerCase(p, size),
        price: Number(p.price) || 0,
        notScannable: Boolean(p.notScannable),
        warehouseOnly: true,
        deptNo: String(p.deptNo),
        claimKeywords: []
      };
      warehouseClaimProducts.push(entry);
      warehouseClaimProductsByCode[entry.code] = entry;
      if (!productsByCode[entry.code]) {
        productsByCode[entry.code] = entry;
        allProducts.push(entry);
      }
    });

    const rawRecalls = (data && Array.isArray(data.recallProducts)) ? data.recallProducts : [];
    rawRecalls.forEach((r) => {
      recallProducts.push(Object.freeze({ key: r.key, name: r.name, bin: r.bin }));
    });

    lastPreambleValidation = validateVendorInvoicePreambles(allVendorEntries);
    if (!lastPreambleValidation.valid) {
      console.warn('[DSDCatalog] Vendor invoice preamble validation failed:', lastPreambleValidation.errors);
    }
    if (global.__DSD_ARCHIVE_HISTORY_FALLBACK__ && Object.keys(archiveBaselineSeqs).length === 0) {
      seedVendorInvoiceSequencesFromArchive(global.__DSD_ARCHIVE_HISTORY_FALLBACK__, { resetToArchive: false });
    }

    loaded = true;
  }

  function loadFallback() {
    if (global.__DSD_CATALOG_FALLBACK__) {
      hydrate(global.__DSD_CATALOG_FALLBACK__);
      return global.DSDCatalog;
    }
    return null;
  }

  function loadFallbackScript(fallbackUrl) {
    if (global.__DSD_CATALOG_FALLBACK__) {
      hydrate(global.__DSD_CATALOG_FALLBACK__);
      return Promise.resolve(global.DSDCatalog);
    }
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = fallbackUrl || './data/dsd-catalog-fallback.js';
      script.onload = () => {
        if (global.__DSD_CATALOG_FALLBACK__) {
          hydrate(global.__DSD_CATALOG_FALLBACK__);
        }
        resolve(global.DSDCatalog);
      };
      script.onerror = () => {
        console.warn('DSDCatalog failed to load fallback script:', script.src);
        resolve(global.DSDCatalog);
      };
      document.head.appendChild(script);
    });
  }

  function load(url) {
    if (loaded) return Promise.resolve(global.DSDCatalog);
    if (loadPromise) return loadPromise;

    const targetUrl = url || './data/dsd-catalog.json';

    // 1. Direct Astrocade gameConfig override if departments are provided there
    if (global.gameConfig && global.gameConfig.departments) {
      hydrate(global.gameConfig);
      return Promise.resolve(global.DSDCatalog);
    }

    // 2. Local file:// opening: browsers block fetch() via CORS, so load the JS fallback mirror
    if (global.location && global.location.protocol === 'file:') {
      loadPromise = loadFallbackScript('./data/dsd-catalog-fallback.js');
      return loadPromise;
    }

    // 3. Astrocade multi-file hosting & local HTTP server: fetch JSON directly, fallback on error
    loadPromise = fetch(targetUrl)
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + targetUrl);
        return res.json();
      })
      .then((json) => {
        hydrate(json);
        return global.DSDCatalog;
      })
      .catch((err) => {
        console.warn('DSDCatalog fetch failed for ' + targetUrl + ', using fallback:', err);
        return loadFallbackScript('./data/dsd-catalog-fallback.js');
      });

    return loadPromise;
  }

  function padDept(deptNo) {
    const clean = String(deptNo || '').replace(/\D/g, '');
    return clean ? clean.padStart(2, '0').slice(-2) : '';
  }

  function getDepartment(deptNo) {
    return departments[padDept(deptNo)] || departments[String(deptNo)] || null;
  }

  function getVendor(vendorNo) {
    return vendorsByNo[String(vendorNo)] || null;
  }

  function getVendorInDept(vendorNo, deptNo) {
    const cleanDept = padDept(deptNo);
    return allVendorEntries.find((v) => v.vendorNo === String(vendorNo) && padDept(v.deptNo) === cleanDept) || null;
  }

  function getVendorsByType(type) {
    return allVendorEntries.filter((v) => v.type === type);
  }

  function getProduct(code) {
    return productsByCode[String(code)] || null;
  }

  function getProductDeptNo(code) {
    const strCode = String(code);
    const ve = allVendorEntries.find((v) => v.products.some((p) => p.code === strCode));
    if (ve) return ve.deptNo;
    const wcp = warehouseClaimProductsByCode[strCode];
    return wcp ? wcp.deptNo : null;
  }

  function getTemperatureZone(tempOrType) {
    const val = String(tempOrType || 'ambient').toLowerCase();
    if (val === 'frozen' || val === 'f') return 'F';
    if (val === 'chilled' || val === 'refrigerated' || val === 'c') return 'C';
    return 'D';
  }

  function getBackstockRoom(deptNo) {
    const d = parseInt(deptNo, 10);
    if (d >= 10 && d <= 19) return 'dry';
    if (d >= 20 && d <= 29) return 'cooler';
    if (d >= 30 && d <= 39) return 'freezer';
    return null;
  }

  function padSeq3(n) {
    return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(3, '0');
  }

  function normalizeVendorKey(vendorNo) {
    const str = String(vendorNo === undefined || vendorNo === null ? '' : vendorNo).trim();
    if (!str) return '';
    return /^\d+$/.test(str) ? str.padStart(3, '0').slice(-3) : str;
  }

  function deriveFallbackPreamble(vendorNo, deptNo) {
    const vKey = normalizeVendorKey(vendorNo);
    if (KNOWN_FALLBACK_PREAMBLES[vKey]) return KNOWN_FALLBACK_PREAMBLES[vKey];
    if (PREAMBLE_REGEX.test(vKey) && (!vendorsByPreamble[vKey] || vendorsByPreamble[vKey].vendorNo === vKey)) {
      return vKey;
    }
    const vNum = parseInt(vKey.replace(/\D/g, ''), 10) || 1;
    const dNum = parseInt(String(deptNo || '0').replace(/\D/g, ''), 10) || 0;
    for (let attempt = 0; attempt < 900; attempt++) {
      const code = String(100 + ((vNum * 37 + dNum * 13 + attempt) % 900));
      if (!vendorsByPreamble[code]) return code;
    }
    return '999';
  }

  function getVendorInvoicePreamble(vendorNo, deptNo) {
    const vKey = normalizeVendorKey(vendorNo);
    const entry = vendorsByNo[vKey] || (deptNo ? getVendorInDept(vKey, deptNo) : null) || vendorsByNo[String(vendorNo || '')];
    if (entry && PREAMBLE_REGEX.test(String(entry.invoicePreamble || ''))) {
      return String(entry.invoicePreamble);
    }
    return deriveFallbackPreamble(vKey || vendorNo, deptNo);
  }

  function getVendorByInvoicePreamble(preamble) {
    const p = String(preamble === undefined || preamble === null ? '' : preamble).trim();
    return vendorsByPreamble[p] || null;
  }

  function parseInvoiceNo(invoiceNo) {
    const raw = String(invoiceNo === undefined || invoiceNo === null ? '' : invoiceNo).trim();
    if (!/^\d{6}$/.test(raw)) {
      return { valid: false, invoiceNo: raw, preamble: '', seqStr: '', seq: 0, error: 'Invoice # must be strictly 6 numeric digits' };
    }
    const preamble = raw.slice(0, 3);
    const seqStr = raw.slice(3, 6);
    const seq = parseInt(seqStr, 10);
    if (!PREAMBLE_REGEX.test(preamble)) {
      return { valid: false, invoiceNo: raw, preamble: preamble, seqStr: seqStr, seq: seq, error: 'Invoice preamble "' + preamble + '" must be 3 digits (100-999)' };
    }
    if (!Number.isInteger(seq) || seq < 1 || seq > 999) {
      return { valid: false, invoiceNo: raw, preamble: preamble, seqStr: seqStr, seq: seq, error: 'Invoice sequence "' + seqStr + '" must be 001-999' };
    }
    return { valid: true, invoiceNo: raw, preamble: preamble, seqStr: seqStr, seq: seq, error: null };
  }

  function formatVendorInvoiceNo(preamble, seq) {
    const p = String(preamble === undefined || preamble === null ? '' : preamble).trim();
    const s = Math.floor(Number(seq));
    if (!PREAMBLE_REGEX.test(p)) {
      throw new Error('Invalid vendor invoice preamble: ' + p);
    }
    if (!Number.isInteger(s) || s < 1 || s > 999) {
      throw new Error('Invalid invoice sequence (must be 1..999): ' + seq);
    }
    return p + padSeq3(s);
  }

  function resetVendorInvoiceSequences(opts) {
    const o = opts || {};
    clearObject(vendorInvoiceSeqs);
    if (o.toArchiveBaseline) {
      Object.keys(archiveBaselineSeqs).forEach((k) => {
        vendorInvoiceSeqs[k] = archiveBaselineSeqs[k];
      });
    } else if (o.clearArchiveBaseline) {
      clearObject(archiveBaselineSeqs);
    }
  }

  function observeVendorInvoiceNo(vendorNo, invoiceNo, deptNo, opts) {
    const vKey = normalizeVendorKey(vendorNo);
    if (!vKey) return { ok: false, matchedPreamble: false, seq: 0 };
    const parsed = parseInvoiceNo(invoiceNo);
    if (!parsed.valid) return { ok: false, matchedPreamble: false, seq: vendorInvoiceSeqs[vKey] || 0 };
    const expectedPreamble = getVendorInvoicePreamble(vKey, deptNo);
    if (parsed.preamble !== expectedPreamble) {
      return { ok: false, matchedPreamble: false, seq: vendorInvoiceSeqs[vKey] || 0 };
    }
    if (opts && opts.asArchiveBaseline) {
      archiveBaselineSeqs[vKey] = Math.max(archiveBaselineSeqs[vKey] || 0, parsed.seq);
    }
    vendorInvoiceSeqs[vKey] = Math.max(vendorInvoiceSeqs[vKey] || 0, parsed.seq);
    return { ok: true, matchedPreamble: true, seq: vendorInvoiceSeqs[vKey] };
  }

  function peekNextVendorInvoiceSeq(vendorNo) {
    const vKey = normalizeVendorKey(vendorNo);
    return (vendorInvoiceSeqs[vKey] || 0) + 1;
  }

  function allocateNextVendorInvoiceNo(vendorNo, deptNo, opts) {
    const o = opts || {};
    const vKey = normalizeVendorKey(vendorNo);
    if (!vKey) {
      throw new Error('Cannot allocate invoice number without vendorNo');
    }
    const preamble = getVendorInvoicePreamble(vKey, deptNo);
    let nextSeq = (vendorInvoiceSeqs[vKey] || 0) + 1;
    let usedSet = null;
    if (o.usedInvoiceNos instanceof Set) {
      usedSet = o.usedInvoiceNos;
    } else if (Array.isArray(o.usedInvoiceNos)) {
      usedSet = new Set(o.usedInvoiceNos.map((x) => String(x || '').trim()));
    }
    while (usedSet && nextSeq <= 999 && usedSet.has(preamble + padSeq3(nextSeq))) {
      nextSeq += 1;
    }
    if (nextSeq > 999) {
      throw new Error('Invoice sequence overflow (>999) for vendor #' + vKey + ' (preamble ' + preamble + ')');
    }
    vendorInvoiceSeqs[vKey] = nextSeq;
    const invNo = preamble + padSeq3(nextSeq);
    if (usedSet) usedSet.add(invNo);
    return invNo;
  }

  function getDerivedCreditInvoiceNo(invoiceNo, vendorNo, deptNo) {
    const parsed = parseInvoiceNo(invoiceNo);
    const preamble = parsed.valid ? parsed.preamble : getVendorInvoicePreamble(vendorNo, deptNo);
    const baseSeq = parsed.valid ? parsed.seq : 0;
    const nextSeq = Math.min(999, Math.max(1, baseSeq + 1));
    return preamble + padSeq3(nextSeq);
  }

  function seedVendorInvoiceSequencesFromArchive(archiveData, opts) {
    const o = opts || {};
    const days = Array.isArray(archiveData)
      ? archiveData
      : (archiveData && Array.isArray(archiveData.days) ? archiveData.days : []);
    if (o.resetBaseline) {
      clearObject(archiveBaselineSeqs);
    }
    if (o.resetToArchive) {
      clearObject(vendorInvoiceSeqs);
    }
    for (let i = days.length - 1; i >= 0; i--) {
      const day = days[i];
      if (!day || !Array.isArray(day.vendors)) continue;
      day.vendors.forEach((v) => {
        if (!v || !v.vendorNo) return;
        const vNo = normalizeVendorKey(v.vendorNo);
        const obsOpts = { asArchiveBaseline: o.isBaseline !== false };
        if (v.invoiceNo) observeVendorInvoiceNo(vNo, v.invoiceNo, v.deptNo, obsOpts);
        if (v.creditDoc && v.creditDoc.docNo) observeVendorInvoiceNo(vNo, v.creditDoc.docNo, v.deptNo, obsOpts);
        if (Array.isArray(v.receipts)) {
          v.receipts.forEach((r) => {
            if (r && r.invoiceNo) observeVendorInvoiceNo(vNo, r.invoiceNo, v.deptNo, obsOpts);
          });
        }
      });
    }
    return exportInvoiceSequences();
  }

  function exportInvoiceSequences() {
    return Object.assign({}, vendorInvoiceSeqs);
  }

  function importInvoiceSequences(seqMap, opts) {
    const o = opts || {};
    if (!seqMap || typeof seqMap !== 'object') return exportInvoiceSequences();
    if (!o.merge) {
      clearObject(vendorInvoiceSeqs);
    }
    Object.keys(seqMap).forEach((rawKey) => {
      const vKey = normalizeVendorKey(rawKey);
      const val = Math.floor(Number(seqMap[rawKey]));
      if (!vKey || !Number.isInteger(val) || val < 0 || val > 999) return;
      vendorInvoiceSeqs[vKey] = o.merge ? Math.max(vendorInvoiceSeqs[vKey] || 0, val) : val;
    });
    return exportInvoiceSequences();
  }

  function validateVendorInvoicePreambles(vendorList) {
    const list = Array.isArray(vendorList) ? vendorList : allVendorEntries;
    const errors = [];
    const seenPreambles = {};
    const preamblesByVendor = {};

    if (!list || list.length === 0) {
      errors.push('No vendors supplied to validateVendorInvoicePreambles');
    } else {
      list.forEach((v) => {
        const vNo = normalizeVendorKey(v && v.vendorNo);
        const p = String((v && v.invoicePreamble) || '').trim();
        if (!vNo) {
          errors.push('Vendor entry is missing vendorNo');
          return;
        }
        if (!PREAMBLE_REGEX.test(p)) {
          errors.push('Vendor #' + vNo + ' (' + (v.name || 'unknown') + ') has invalid invoicePreamble "' + p + '" (expected 3 digits 100-999)');
          return;
        }
        if (seenPreambles[p]) {
          errors.push('Duplicate invoicePreamble "' + p + '" shared by Vendor #' + seenPreambles[p].vendorNo + ' and Vendor #' + vNo);
          return;
        }
        seenPreambles[p] = v;
        preamblesByVendor[vNo] = p;
      });
    }

    return {
      valid: errors.length === 0,
      vendorCount: list ? list.length : 0,
      uniquePreambleCount: Object.keys(seenPreambles).length,
      errors: errors,
      preamblesByVendor: preamblesByVendor,
      vendorsByPreamble: seenPreambles
    };
  }

  function validateInvoiceNo(invoiceNo, vendorOrOpts, expectedDeptNo) {
    let expectedVendorNo = null;
    let deptNo = expectedDeptNo;
    let requireKnownVendor = false;
    if (vendorOrOpts && typeof vendorOrOpts === 'object') {
      expectedVendorNo = vendorOrOpts.expectedVendorNo || vendorOrOpts.vendorNo || null;
      deptNo = vendorOrOpts.expectedDeptNo || vendorOrOpts.deptNo || expectedDeptNo;
      requireKnownVendor = Boolean(vendorOrOpts.requireKnownVendor);
    } else if (vendorOrOpts !== undefined && vendorOrOpts !== null) {
      expectedVendorNo = vendorOrOpts;
    }

    const errors = [];
    const parsed = parseInvoiceNo(invoiceNo);
    if (!parsed.valid) {
      errors.push(parsed.error);
    }

    const ownerByPreamble = parsed.preamble ? getVendorByInvoicePreamble(parsed.preamble) : null;
    if (parsed.valid && expectedVendorNo) {
      const vKey = normalizeVendorKey(expectedVendorNo);
      const expectedPreamble = getVendorInvoicePreamble(vKey, deptNo);
      if (parsed.preamble !== expectedPreamble) {
        errors.push('Invoice #' + parsed.invoiceNo + ' has preamble "' + parsed.preamble + '", expected "' + expectedPreamble + '" for Vendor #' + vKey);
      }
    } else if (parsed.valid && requireKnownVendor && allVendorEntries.length > 0 && !ownerByPreamble) {
      errors.push('Invoice #' + parsed.invoiceNo + ' has unknown vendor preamble "' + parsed.preamble + '"');
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      invoiceNo: parsed.invoiceNo,
      preamble: parsed.preamble,
      seqStr: parsed.seqStr,
      seq: parsed.seq,
      vendorNo: ownerByPreamble ? ownerByPreamble.vendorNo : null
    };
  }

  function validateInvoiceDataset(input, opts) {
    const o = opts || {};
    const strictChronological = o.strictChronological !== false;
    const strictContiguous = Boolean(o.strictContiguous);
    const errors = [];
    const seenDocNos = {};
    const lastSeqByVendor = {};
    let daysChecked = 0;
    let invoiceCount = 0;
    let creditCount = 0;
    let receiptCount = 0;

    const preambleReport = validateVendorInvoicePreambles();
    if (!preambleReport.valid) {
      errors.push.apply(errors, preambleReport.errors);
    }

    function checkDoc(docNo, vNo, dNo, label, allowDuplicate, isChildRef) {
      const res = validateInvoiceNo(docNo, { expectedVendorNo: vNo, expectedDeptNo: dNo, requireKnownVendor: true });
      if (!res.valid) {
        res.errors.forEach((msg) => errors.push(label + ': ' + msg));
        return res;
      }
      if (!allowDuplicate) {
        if (seenDocNos[res.invoiceNo]) {
          errors.push(label + ': Duplicate invoice/credit #' + res.invoiceNo + ' (already seen at ' + seenDocNos[res.invoiceNo] + ')');
        } else {
          seenDocNos[res.invoiceNo] = label;
        }
      }
      if (strictChronological && vNo && !isChildRef) {
        const vKey = normalizeVendorKey(vNo);
        const prev = lastSeqByVendor[vKey] || 0;
        if (res.seq <= prev) {
          errors.push(label + ': Non-increasing sequence for Vendor #' + vKey + ' (got ' + res.seqStr + ', previous ' + padSeq3(prev) + ')');
        } else if (strictContiguous && res.seq !== prev + 1) {
          errors.push(label + ': Non-contiguous sequence for Vendor #' + vKey + ' (got ' + res.seqStr + ', expected ' + padSeq3(prev + 1) + ')');
        }
        lastSeqByVendor[vKey] = Math.max(prev, res.seq);
      }
      return res;
    }

    if (input && !Array.isArray(input) && Array.isArray(input.days)) {
      const days = input.days;
      for (let i = days.length - 1; i >= 0; i--) {
        const day = days[i];
        if (!day || day.placeholder || !Array.isArray(day.vendors)) continue;
        daysChecked += 1;
        const dayLabel = day.dateStr || day.shortDate || ('day[' + i + ']');
        day.vendors.forEach((v, idx) => {
          if (!v || !v.vendorNo) {
            errors.push(dayLabel + ' vendor[' + idx + ']: Missing vendorNo');
            return;
          }
          const vLabel = dayLabel + ' V#' + v.vendorNo;
          if (v.invoiceNo) {
            invoiceCount += 1;
            checkDoc(v.invoiceNo, v.vendorNo, v.deptNo, vLabel + ' invoice', false, false);
          } else {
            errors.push(vLabel + ': Missing invoiceNo');
          }
          if (v.creditDoc) {
            creditCount += 1;
            if (!v.creditDoc.docNo) {
              errors.push(vLabel + ' creditDoc: Missing docNo');
            } else {
              checkDoc(v.creditDoc.docNo, v.vendorNo, v.deptNo, vLabel + ' creditDoc', false, false);
            }
          }
          if (Array.isArray(v.receipts)) {
            v.receipts.forEach((r, rIdx) => {
              if (!r) return;
              receiptCount += 1;
              const rLabel = vLabel + ' receipt[' + rIdx + ']';
              const expectedLinkedNo = r.type === 'credit'
                ? (v.creditDoc && v.creditDoc.docNo)
                : v.invoiceNo;
              checkDoc(r.invoiceNo, v.vendorNo, v.deptNo, rLabel, true, true);
              if (expectedLinkedNo && String(r.invoiceNo) !== String(expectedLinkedNo)) {
                errors.push(rLabel + ': Linked receipt invoiceNo "' + r.invoiceNo + '" does not match parent doc "' + expectedLinkedNo + '"');
              }
            });
          }
        });
      }
    } else if (Array.isArray(input)) {
      input.forEach((item, idx) => {
        if (!item) return;
        const vNo = item.vendorNo;
        const dNo = item.deptNo;
        const tag = item.id || item.receiptNumber || ('record[' + idx + ']');
        const mainInv = item.invoiceNo || item.docNo || item.docNum;
        if (item.type === 'credit' || item.isCredit) {
          creditCount += 1;
        } else {
          invoiceCount += 1;
        }
        checkDoc(mainInv, vNo, dNo, tag, Boolean(o.allowDuplicateDocNos), false);
        if (item.creditInvoiceNo) {
          creditCount += 1;
          checkDoc(item.creditInvoiceNo, vNo, dNo, tag + ' creditInvoiceNo', Boolean(o.allowDuplicateDocNos), false);
        }
        if (item.creditDoc && item.creditDoc.docNo) {
          creditCount += 1;
          checkDoc(item.creditDoc.docNo, vNo, dNo, tag + ' creditDoc', Boolean(o.allowDuplicateDocNos), false);
        }
      });
    } else {
      errors.push('Unsupported dataset passed to validateInvoiceDataset');
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      stats: {
        daysChecked: daysChecked,
        vendorsSeen: Object.keys(lastSeqByVendor).length,
        invoiceCount: invoiceCount,
        creditCount: creditCount,
        receiptCount: receiptCount,
        maxSeqByVendor: Object.assign({}, lastSeqByVendor)
      }
    };
  }

  global.DSDCatalog = {
    SHIFT_CONFIG: SHIFT_CONFIG,
    SCORING_CONFIG: SCORING_CONFIG,
    DEPARTMENTS: departments,
    RECALL_PRODUCTS: recallProducts,
    WAREHOUSE_CLAIM_PRODUCTS: warehouseClaimProducts,
    allVendorEntries: allVendorEntries,
    allProducts: allProducts,
    load: load,
    loadFallback: loadFallback,
    isLoaded: () => loaded,
    getDepartment: getDepartment,
    getVendor: getVendor,
    getVendorInDept: getVendorInDept,
    getVendorsByType: getVendorsByType,
    getProduct: getProduct,
    getProductDeptNo: getProductDeptNo,
    getUnitsPerCase: resolveUnitsPerCase,
    getTemperatureZone: getTemperatureZone,
    getBackstockRoom: getBackstockRoom,
    INVOICE_REGEX: INVOICE_REGEX,
    getVendorInvoicePreamble: getVendorInvoicePreamble,
    getVendorByInvoicePreamble: getVendorByInvoicePreamble,
    parseInvoiceNo: parseInvoiceNo,
    formatVendorInvoiceNo: formatVendorInvoiceNo,
    resetVendorInvoiceSequences: resetVendorInvoiceSequences,
    observeVendorInvoiceNo: observeVendorInvoiceNo,
    peekNextVendorInvoiceSeq: peekNextVendorInvoiceSeq,
    allocateNextVendorInvoiceNo: allocateNextVendorInvoiceNo,
    getDerivedCreditInvoiceNo: getDerivedCreditInvoiceNo,
    seedVendorInvoiceSequencesFromArchive: seedVendorInvoiceSequencesFromArchive,
    exportInvoiceSequences: exportInvoiceSequences,
    importInvoiceSequences: importInvoiceSequences,
    validateVendorInvoicePreambles: validateVendorInvoicePreambles,
    validateInvoiceNo: validateInvoiceNo,
    validateInvoiceDataset: validateInvoiceDataset,
    getLastPreambleValidation: () => lastPreambleValidation
  };
})(window);
