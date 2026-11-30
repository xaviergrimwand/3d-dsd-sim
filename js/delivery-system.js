(function (global) {
  'use strict';

  function getDeliveryTypeSvg(modeType) {
    if (modeType === 'sidedoor') {
      return '<svg width="18" height="18" viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" y1="19" x2="7" y2="3"/><path d="M7 3 Q7 0.5 10 0.5"/><line x1="8" y1="11" x2="17" y2="15"/><line x1="9" y1="19" x2="19" y2="19"/><rect x="12" y="13" width="7" height="6" fill="currentColor" stroke="none"/><rect x="13" y="8" width="6" height="5" fill="currentColor" stroke="none"/><circle cx="9" cy="21" r="2.2" fill="currentColor" stroke="none"/><circle cx="18" cy="21" r="2.2" fill="currentColor" stroke="none"/></svg>';
    }
    if (modeType === 'warehouse') {
      return '<svg width="22" height="15" viewBox="0 0 32 20" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="10" y="3" width="20" height="11"/><rect x="2" y="6" width="8" height="8"/><circle cx="5" cy="16" r="2.6" stroke="none"/><circle cx="25" cy="16" r="2.6" stroke="none"/></svg>';
    }
    return '<svg width="22" height="15" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="11" y="3" width="16" height="11"/><rect x="3" y="6" width="8" height="8" fill="currentColor" stroke="none"/><circle cx="6" cy="16" r="2.6" fill="currentColor" stroke="none"/><circle cx="23" cy="16" r="2.6" fill="currentColor" stroke="none"/></svg>';
  }
  global.getDeliveryTypeSvg = getDeliveryTypeSvg;

  function createNpcAvoidanceHelper(env) {
    const cfg = env || {};
    const ORIGIN_X = Number(cfg.ORIGIN_X);
    const ORIGIN_Z = Number(cfg.ORIGIN_Z);
    const COLS = Number(cfg.COLS) || 11;
    const ROWS = Number(cfg.ROWS) || 25;
    const TILE_SIZE = Number(cfg.TILE_SIZE) || 2.4;
    const doorZ = Number(cfg.doorZ) || 0;
    const maxWorldX = -ORIGIN_X - 0.30;
    const minWorldX = ORIGIN_X + 0.30;
    const minWorldZ = ORIGIN_Z + 0.30;
    const maxWorldZ = ORIGIN_Z + ROWS * TILE_SIZE - 0.30;

    function clamp(v, lo, hi) {
      return v < lo ? lo : (v > hi ? hi : v);
    }

    function circleHitsAABB(cx, cz, r, b) {
      const qx = clamp(cx, b.minX, b.maxX);
      const qz = clamp(cz, b.minZ, b.maxZ);
      const dx = cx - qx;
      const dz = cz - qz;
      return (dx * dx + dz * dz) < (r * r - 1e-8);
    }

    function circleHitsOBB(cx, cz, r, ox, oz, rotY, hw, hd) {
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const dx = cx - ox;
      const dz = cz - oz;
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const qx = clamp(lx, -hw, hw);
      const qz = clamp(lz, -hd, hd);
      const ex = lx - qx;
      const ez = lz - qz;
      return (ex * ex + ez * ez) < (r * r - 1e-8);
    }

    function collectObstacles(opts) {
      const o = opts || {};
      const excludePallet = o.excludePallet || null;
      const palletsArr = typeof cfg.getPallets === 'function' ? (cfg.getPallets() || []) : [];
      const overstockArr = typeof cfg.getOverstockPallets === 'function' ? (cfg.getOverstockPallets() || []) : [];
      const solidWalls = typeof cfg.getSolidWalls === 'function' ? (cfg.getSolidWalls() || []) : [];
      const deskKeepout = cfg.deskKeepout || null;
      const otherDrivers = Array.isArray(o.otherDrivers) ? o.otherDrivers : [];
      const playerPos = o.playerPos || null;

      const obbObstacles = [];
      for (let i = 0; i < palletsArr.length; i++) {
        const p = palletsArr[i];
        if (!p || p === excludePallet) continue;
        if (p.mesh && p.mesh.visible === false) continue;
        const px = p.position ? p.position.x : (Number(p.x) || 0);
        const pz = p.position ? p.position.z : (Number(p.z) || 0);
        const ry = p.mesh ? (Number(p.mesh.rotation.y) || 0) : (Number(p.rotY) || 0);
        obbObstacles.push({ x: px, z: pz, rotY: ry, hw: 0.60, hd: 0.50, kind: 'pallet', ref: p });
      }
      for (let i = 0; i < overstockArr.length; i++) {
        const op = overstockArr[i];
        if (!op || op === excludePallet) continue;
        if (op.group && op.group.visible === false) continue;
        const px = op.group ? op.group.position.x : (Number(op.x) || 0);
        const pz = op.group ? op.group.position.z : (Number(op.z) || 0);
        const ry = op.group ? (Number(op.group.rotation.y) || 0) : (Number(op.rotY) || 0);
        const hw = (Number(op.width) || 1.20) * 0.5;
        const hd = (Number(op.depth) || 1.00) * 0.5;
        obbObstacles.push({ x: px, z: pz, rotY: ry, hw, hd, kind: 'overstock', ref: op });
      }

      const circleActors = [];
      if (playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)) {
        circleActors.push({ x: playerPos.x, z: playerPos.z, r: 0.48, isPlayer: true });
      }
      for (let i = 0; i < otherDrivers.length; i++) {
        const od = otherDrivers[i];
        if (!od) continue;
        circleActors.push({ x: od.x, z: od.z, r: Number(od.r) || 0.45, isPlayer: false });
      }

      const staticBoxes = [];
      if (deskKeepout) staticBoxes.push(deskKeepout);
      for (let i = 0; i < solidWalls.length; i++) {
        const b = solidWalls[i];
        if (!b || b._isOverstockPallet) continue;
        staticBoxes.push(b);
      }

      return { obbObstacles, circleActors, staticBoxes };
    }

    function pointBlocked(px, pz, r, obstacles, opts) {
      const o = opts || {};
      const dockDoors = typeof cfg.getDockDoors === 'function' ? (cfg.getDockDoors() || []) : [];
      const allowEastExit = Boolean(o.allowEastExit);
      const allowWestSalesDoor = Boolean(o.allowWestSalesDoor && pz >= 8.10 && pz <= 11.10);
      const ignoreStatic = Boolean(o.ignoreStatic);

      if ((!allowWestSalesDoor && px - r < minWorldX) || (allowWestSalesDoor && px - r < ORIGIN_X - 0.85) || pz - r < minWorldZ || pz + r > maxWorldZ) {
        return { hit: true, hitPlayer: false };
      }
      if (!allowEastExit && px + r > maxWorldX) {
        return { hit: true, hitPlayer: false };
      }

      if (pz < doorZ - 0.10 && dockDoors.length > 0) {
        let insideAnyBay = false;
        for (let i = 0; i < dockDoors.length; i++) {
          const dd = dockDoors[i];
          if (px - r >= dd.worldX - TILE_SIZE + 0.12 && px + r <= dd.worldX + TILE_SIZE - 0.12) {
            insideAnyBay = true;
            break;
          }
        }
        if (!insideAnyBay) return { hit: true, hitPlayer: false };
      }

      const obs = obstacles || {};
      const actors = obs.circleActors || [];
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const sumR = r + a.r;
        const dx = px - a.x;
        const dz = pz - a.z;
        if (dx * dx + dz * dz < sumR * sumR) {
          return { hit: true, hitPlayer: Boolean(a.isPlayer) };
        }
      }

      const obbs = obs.obbObstacles || [];
      for (let i = 0; i < obbs.length; i++) {
        const ob = obbs[i];
        if (circleHitsOBB(px, pz, r, ob.x, ob.z, ob.rotY, ob.hw, ob.hd)) {
          return { hit: true, hitPlayer: false };
        }
      }

      if (!ignoreStatic) {
        const boxes = obs.staticBoxes || [];
        for (let i = 0; i < boxes.length; i++) {
          if (circleHitsAABB(px, pz, r, boxes[i])) {
            return { hit: true, hitPlayer: false };
          }
        }
      }

      return { hit: false, hitPlayer: false };
    }

    function rayCheck(curPos, rx, rz, maxSampleDist, rigRadius, frontOffset, frontRadius, obstacles, opts) {
      const samples = [0.35, 0.80, 1.35, maxSampleDist];
      let firstHitDist = Infinity;
      let hitPlayer = false;
      for (let i = 0; i < samples.length; i++) {
        const d = Math.min(maxSampleDist, samples[i]);
        if (d <= 0.01) continue;
        const tx = curPos.x + rx * d;
        const tz = curPos.z + rz * d;
        const bodyRes = pointBlocked(tx, tz, rigRadius, obstacles, opts);
        if (bodyRes.hit) {
          firstHitDist = Math.min(firstHitDist, d);
          if (bodyRes.hitPlayer) hitPlayer = true;
          break;
        }
        if (frontOffset > 0 && frontRadius > 0) {
          const fDist = d + frontOffset;
          const fx = curPos.x + rx * fDist;
          const fz = curPos.z + rz * fDist;
          const frontRes = pointBlocked(fx, fz, frontRadius, obstacles, opts);
          if (frontRes.hit) {
            firstHitDist = Math.min(firstHitDist, d);
            if (frontRes.hitPlayer) hitPlayer = true;
            break;
          }
        }
        if (d >= maxSampleDist - 1e-4) break;
      }
      return {
        clear: !Number.isFinite(firstHitDist),
        firstHitDist,
        hitPlayer
      };
    }

    function computeSteeringStep(opts) {
      const o = opts || {};
      const curPos = o.curPos;
      const targetWp = o.targetWp;
      const dx = targetWp.x - curPos.x;
      const dz = targetWp.z - curPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) {
        return { blocked: false, blockedByPlayer: false, nextDirX: 0, nextDirZ: 0, speedScale: 1, avoidBias: o.avoidBias || 1 };
      }

      const toX = dx / dist;
      const toZ = dz / dist;
      const rigRadius = Number(o.rigRadius) || 0.42;
      const frontOffset = Number(o.frontOffset) || 0;
      const frontRadius = Number(o.frontRadius) || 0;
      const lookAhead = Math.min(dist, Number(o.lookAhead) || 2.1);
      const bias = (o.avoidBias === -1) ? -1 : 1;
      const extended = Boolean(o.extendedScan);
      const obstacles = o.obstacles;
      const ptOpts = {
        allowEastExit: Boolean(o.allowEastExit),
        allowWestSalesDoor: Boolean(o.allowWestSalesDoor),
        ignoreStatic: Boolean(o.ignoreStatic)
      };

      const deg = Math.PI / 180;
      const angles = [
        0,
        bias * 20 * deg, -bias * 20 * deg,
        bias * 42 * deg, -bias * 42 * deg,
        bias * 66 * deg, -bias * 66 * deg,
        bias * 88 * deg, -bias * 88 * deg
      ];
      if (extended) {
        angles.push(
          bias * 112 * deg, -bias * 112 * deg,
          bias * 135 * deg, -bias * 135 * deg
        );
      }

      let best = null;
      let straightHitPlayer = false;
      let anyBlockedByPlayer = false;

      for (let i = 0; i < angles.length; i++) {
        const ang = angles[i];
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rx = toX * ca - toZ * sa;
        const rz = toX * sa + toZ * ca;
        const check = rayCheck(curPos, rx, rz, lookAhead, rigRadius, frontOffset, frontRadius, obstacles, ptOpts);
        if (i === 0 && check.hitPlayer) straightHitPlayer = true;
        if (check.hitPlayer) anyBlockedByPlayer = true;

        if (check.clear) {
          // Prefer straight path (i === 0), then minimal turn matching bias
          const penalty = Math.abs(ang) + ((ang !== 0 && Math.sign(ang) !== bias) ? 0.15 : 0);
          if (!best || penalty < best.penalty) {
            best = {
              blocked: false,
              blockedByPlayer: false,
              nextDirX: rx,
              nextDirZ: rz,
              speedScale: Math.abs(ang) > 0.65 ? 0.72 : (Math.abs(ang) > 0.25 ? 0.88 : 1.0),
              avoidBias: ang !== 0 ? (Math.sign(ang) || bias) : bias,
              penalty
            };
            if (i === 0) break;
          }
        }
      }

      if (best) return best;

      return {
        blocked: true,
        blockedByPlayer: straightHitPlayer || anyBlockedByPlayer,
        nextDirX: 0,
        nextDirZ: 0,
        speedScale: 0,
        avoidBias: bias
      };
    }

    function findClearStagingSpot(opts) {
      const o = opts || {};
      const pref = o.preferred || { x: 0, z: 6.0 };
      const obstacles = o.obstacles;
      const tileCheckFn = typeof o.isTileClear === 'function' ? o.isTileClear : null;
      const minX = o.minX !== undefined ? Number(o.minX) : (minWorldX + 0.75);
      const maxX = o.maxX !== undefined ? Number(o.maxX) : (maxWorldX - 1.35);
      const minZ = o.minZ !== undefined ? Number(o.minZ) : 2.6;
      const maxZ = o.maxZ !== undefined ? Number(o.maxZ) : 13.6;

      const offsets = [
        [0, 0],
        [1.35, 0], [-1.35, 0],
        [0, 1.50], [0, -1.50],
        [1.35, 1.50], [-1.35, 1.50],
        [1.35, -1.50], [-1.35, -1.50],
        [2.60, 0], [-2.60, 0],
        [0, 3.00], [1.35, 3.00], [-1.35, 3.00],
        [2.60, 1.50], [-2.60, 1.50],
        [2.60, -1.50], [-2.60, -1.50]
      ];
      const approachOffsetZ = (o.approachOffsetZ !== undefined && Number.isFinite(Number(o.approachOffsetZ)))
        ? Number(o.approachOffsetZ)
        : null;

      for (let i = 0; i < offsets.length; i++) {
        const cx = pref.x + offsets[i][0];
        const cz = pref.z + offsets[i][1];
        if (cx < minX || cx > maxX || cz < minZ || cz > maxZ) continue;
        if (tileCheckFn && !tileCheckFn(cx, cz)) continue;
        // Require generous pallet+walk clearance (r = 0.78m) against grounded pallets, actors & walls
        const res = pointBlocked(cx, cz, 0.78, obstacles, { ignoreStatic: false });
        if (res.hit) continue;
        if (approachOffsetZ !== null) {
          const appRes = pointBlocked(cx, cz + approachOffsetZ, 0.52, obstacles, { ignoreStatic: false });
          if (appRes.hit && !appRes.hitPlayer) continue;
        }
        return { x: cx, z: cz };
      }
      return { x: pref.x, z: pref.z };
    }

    return {
      collectObstacles,
      pointBlocked,
      computeSteeringStep,
      findClearStagingSpot
    };
  }

  global.createNpcAvoidanceHelper = createNpcAvoidanceHelper;

  function createController(ctx) {
    const SoundSystem = global.SoundSystem;
    const { ORIGIN_X, ORIGIN_Z, COLS, ROWS, TILE_SIZE, gridToWorld, worldToGrid, getTileType } = global.WarehouseWorld;
    const { scene, world, models, dom, uiState, hooks } = ctx;
    const { dockDoors, sideRollupDoor, salesFloorDoorAnchor, doorZ, doorWidth, SIDE_DOOR_DURATION, interactibles } = world;
    const {
      pallets,
      createPallet3D,
      removePallet3D,
      createElectricJackWorld,
      createManualHandJack3D,
      resolveMerchandiserIdentity,
      syncDeliveryBoxesVisuals,
      bindDeliveryBoxesToBayPallets,
      createHandCart3D,
      createCreditTote3D,
      createHumanoidDriver3D
    } = models;

    const SF_DOOR = salesFloorDoorAnchor || {
      x: Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2,
      z: 9.60,
      approachX: (Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2) + 2.40,
      stopX: (Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2) + 1.75,
      palletStopX: (Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2) + 2.25,
      jackStopX: (Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2) + 1.55,
      reenterX: (Number.isFinite(ORIGIN_X) ? ORIGIN_X : -13.2) + 2.15
    };
    const FLOOR_STOCK_DELAY_SD = 4.5;
    const FLOOR_STOCK_DELAY_MERCH = 5.0;
    const MERCH_JACK_DIST = 0.80;
    const MERCH_PALLET_DIST = 1.50;
    const MERCH_ALIGN_DIST = 2.15;
    const RACK_DROP_TARGETS = {
      dry_steel: { rackId: 'dry_steel', label: 'Dry Steel', isColdRoom: false, approachX: -2.40, approachZ: 11.40, faceYaw: 0 },
      claims_steel: { rackId: 'claims_steel', label: 'Claims Steel', isColdRoom: false, approachX: 8.60, approachZ: 11.40, faceYaw: 0 },
      cooler_steel: { rackId: 'cooler_steel', label: 'Cooler Steel', isColdRoom: true, doorX: 2.40, outsideZ: 15.2, insideZ: 20.4, dropX: 3.35, dropZ: 21.8, faceYaw: Math.PI / 2 },
      freezer_steel: { rackId: 'freezer_steel', label: 'Freezer Steel', isColdRoom: true, doorX: -7.20, outsideZ: 15.2, insideZ: 20.4, dropX: -7.85, dropZ: 21.8, faceYaw: -Math.PI / 2 }
    };
    const {
      container,
      deliveryHudTitle,
      invoiceModal,
      closeInvoiceBtn,
      btnSignInvoice,
      btnInvTemp,
      btnInvShort,
      btnInvOver,
      btnInvRefuse,
      invCarrierTitle,
      invSubtitle,
      invVendorNum,
      invDeptNum,
      invDocLbl,
      invDocNum,
      invReceiptNum,
      invCreditReceiptPill,
      invCreditReceiptNum,
      invDocTabs,
      invDeliveryDate,
      invSealStatus,
      invCargoTemp,
      invItemsBody,
      invTotalUnits,
      invTotalCost,
      invDriverSig,
      invReceiverSig
    } = dom;

    // DELIVERY MANIFEST DATA & HELPER FUNCTIONS
    // ==========================================
    const DELIVERY_MANIFEST = [
      {
        id: 'delivery_sidedoor',
        type: 'sidedoor',
        driverName: 'Dave Miller',
        carrier: 'RIDGELINE CHIP CO.',
        subtitle: 'DIRECT STORE DELIVERY (SIDE DOOR HAND CART)',
        etaHour: 6,
        etaMinute: 15,
        etaText: '6:15 AM',
        vendorNo: '154',
        deptNo: '15',
        invoiceNo: '482005',
        docNum: '482005',
        seal: 'VERIFIED INTACT',
        tempZone: 'D',
        temp: 'Ambient (68°F)',
        expectedTemp: '60°-72°F',
        totalCases: 9,
        receiptCreated: false,
        casesScanned: 0,
        tempChecked: true, // Ambient items pass ambient check
        isFinalized: false,
        completed: false,
        refused: false,
        dialogueGreeting: "Hey there! Dave from Ridgeline Chip Co. Got 9 cases of chips and a small 2-item stale return credit. Here's Invoice #482005 and Credit #482006.",
        invoiceItems: [
          { code: '1531', name: 'Original Ridgeline Chips 9oz', qty: 3, physicalQty: 2, price: 3.99, type: 'ambient' },
          { code: '1532', name: 'Smoky BBQ Chips 9oz', qty: 4, physicalQty: 5, price: 3.99, type: 'ambient' },
          { code: '1533', name: 'Sour Cream & Onion Chips 9oz', qty: 2, physicalQty: 2, price: 3.99, type: 'ambient' }
        ],
        creditInvoiceNo: '482006',
        creditItems: [
          { code: '1531', name: 'Original Ridgeline Chips 9oz', qty: 1, price: 3.99, type: 'ambient' },
          { code: '1533', name: 'Sour Cream & Onion Chips 9oz', qty: 1, price: 3.99, type: 'ambient' }
        ]
      },
      {
        id: 'delivery_warehouse',
        type: 'warehouse',
        driverName: 'Marcus Vance',
        carrier: 'DAIRY DISTRIBUTORS / KGS FREIGHT',
        subtitle: 'REFRIGERATED COLD-CHAIN DELIVERY',
        etaHour: 7,
        etaMinute: 30,
        etaText: '7:30 AM',
        vendorNo: '201',
        deptNo: '20',
        invoiceNo: '884006',
        docNum: '884006',
        seal: 'KGS-SEAL-9921 [INTACT]',
        tempZone: 'C',
        temp: 'Chilled (36°F)',
        expectedTemp: '33°F to 38°F',
        totalCases: 8,
        receiptCreated: false,
        casesScanned: 0,
        tempChecked: false,
        isFinalized: false,
        completed: false,
        refused: false,
        dockBay: 4,
        dialogueGreeting: "Morning! Marcus with Trailer #804 at Bay 4 — refrigerated dairy skids inside. Grab the electric walkie to stage them, log temp & receipt on your scanner, and I'll sign off.",
        invoiceItems: [
          { code: '2001', name: 'Whole Milk Gallon', qty: 4, physicalQty: 4, price: 4.29, type: 'refrigerated' },
          { code: '2002', name: '2% Milk Gallon', qty: 4, physicalQty: 4, price: 4.19, type: 'refrigerated' }
        ],
        creditItems: []
      },
      {
        id: 'delivery_vendor_truck',
        type: 'vendor_truck',
        driverName: 'Ray Kowalski',
        carrier: 'BEVERAGE WHOLESALERS',
        subtitle: 'FULL TRUCKLOAD COMMERCIAL VENDOR',
        etaHour: 9,
        etaMinute: 15,
        etaText: '9:15 AM',
        vendorNo: '151',
        deptNo: '15',
        invoiceNo: '551004',
        docNum: '551004',
        seal: 'BW-8832 [VERIFIED]',
        tempZone: 'D',
        temp: 'Ambient (68°F)',
        expectedTemp: '60°-72°F',
        totalCases: 8,
        receiptCreated: false,
        casesScanned: 0,
        tempChecked: true,
        isFinalized: false,
        completed: false,
        refused: false,
        dockBay: 1,
        dialogueGreeting: "How's it going! Ray from Beverage Wholesalers at Bay 1. I'll unload the pallets onto the dock floor with your walkie, then check in Invoice #551004.",
        invoiceItems: [
          { code: '1501', name: 'Cola 12-Pack', qty: 3, physicalQty: 3, price: 5.99, type: 'ambient' },
          { code: '1502', name: 'Lemon-Lime Soda 12pk', qty: 3, physicalQty: 3, price: 5.99, type: 'ambient' },
          { code: '1503', name: 'Root Beer 12-Pack', qty: 2, physicalQty: 2, price: 5.49, type: 'ambient' }
        ],
        creditItems: []
      }
    ];

    // Off-lane waiting points keyed by dock bay; Bays 3 and 4 stay clear of the jack/charger between them.
    const WAREHOUSE_DRIVER_STANDS = {
      1: { x: -8.2, z: 2.6 }, // East side of Dock 1
      2: { x: -1.0, z: 2.6 }, // East side of Dock 2
      3: { x: 1.0, z: 2.8 },  // West side of Dock 3, away from the charger
      4: { x: 12.0, z: 2.8 }  // East side of Dock 4, away from the charger
    };

    // Vendor truck stand points positioned right beside each bay's dry offload row (row 12 / z = 6.0)
    const VENDOR_DRIVER_STANDS = {
      1: { x: -10.32, z: 4.55 },
      2: { x: -3.84, z: 4.55 },
      3: { x: 3.36, z: 4.55 },
      4: { x: 8.16, z: 4.55 }
    };

    function getVendorPostStand(bayId, session) {
      const d = session && session.delivery ? session.delivery : null;
      const dId = d ? d.id : null;
      const offloaded = dId
        ? pallets.filter((p) => p && p.data && p.data.deliveryId === dId && p.position && p.position.z >= 0)
        : [];
      if (offloaded.length > 0) {
        let sumX = 0;
        let minZ = Infinity;
        offloaded.forEach((p) => {
          sumX += p.position.x;
          if (p.position.z < minZ) minZ = p.position.z;
        });
        const avgX = Math.max(-9.8, Math.min(9.8, sumX / offloaded.length));
        const safeZ = Math.max(2.5, Math.min(12.5, minZ - 1.35));
        return { x: avgX, z: safeZ };
      }
      return VENDOR_DRIVER_STANDS[bayId] || VENDOR_DRIVER_STANDS[3];
    }

    // Computer desk keepout bounds (desk is x: 11.565..12.915, z: 3.938..6.238) + shoulder & 0.40m NPC radius clearance
    const DESK_KEEPOUT = { minX: 10.95, maxX: 13.40, minZ: 3.35, maxZ: 6.85, laneX: 10.20, northZ: 2.85, southZ: 7.40 };

    const npcAvoidance = createNpcAvoidanceHelper({
      ORIGIN_X,
      ORIGIN_Z,
      COLS,
      ROWS,
      TILE_SIZE,
      doorZ,
      getPallets: () => pallets,
      getOverstockPallets: () => (world && Array.isArray(world.overstockPallets) ? world.overstockPallets : []),
      getSolidWalls: () => (world && Array.isArray(world.solidWalls) ? world.solidWalls : []),
      getDockDoors: () => dockDoors,
      deskKeepout: DESK_KEEPOUT
    });

    function isStagingTileClearForPallet(x, z) {
      if (typeof worldToGrid !== 'function' || typeof getTileType !== 'function') return true;
      const g = worldToGrid(x, z);
      const t = getTileType(g.col, g.row);
      return t === 'D' || t === 'F' || t === 'C';
    }

    function collectSessionObstacles(session, excludeTargetPallet) {
      const playerObj = (hooks && typeof hooks.getPlayer === 'function') ? hooks.getPlayer() : null;
      const playerExcluded = (playerObj && playerObj.hitchedPallet) ? playerObj.hitchedPallet : null;
      const otherDrivers = [];
      const selfSessions = DeliverySystem && Array.isArray(DeliverySystem.sessions) ? DeliverySystem.sessions : [];
      for (let i = 0; i < selfSessions.length; i++) {
        const s = selfSessions[i];
        if (!s || s === session || s._hiddenInSalesFloor || !s.driver || !s.driver.mesh || s.driver.mesh.visible === false) continue;
        if (session.state === 'LEAVING' && s.state === 'OUTSIDE_WAITING') continue;
        otherDrivers.push({ x: s.driver.mesh.position.x, z: s.driver.mesh.position.z, r: 0.48 });
      }
      const merchSessions = DeliverySystem && Array.isArray(DeliverySystem.merchandiserSessions) ? DeliverySystem.merchandiserSessions : [];
      for (let i = 0; i < merchSessions.length; i++) {
        const ms = merchSessions[i];
        if (!ms || ms === session || ms._hiddenInSalesFloor || !ms.actor || !ms.actor.mesh || ms.actor.mesh.visible === false) continue;
        otherDrivers.push({ x: ms.actor.mesh.position.x, z: ms.actor.mesh.position.z, r: 0.48 });
      }
      const activeHitched = excludeTargetPallet || session.vendorHitchedPallet || session.hitchedPallet || playerExcluded;
      const obstacles = npcAvoidance.collectObstacles({
        excludePallet: activeHitched,
        otherDrivers,
        playerPos: (playerObj && playerObj.position && playerObj.position.x <= (-ORIGIN_X - 0.1)) ? playerObj.position : null
      });
      // If player is hauling a pallet on the jack, include the player-carried pallet as a moving obstacle too
      if (playerObj && playerObj.hasElectricJack && playerObj.hitchedPallet) {
        const hp = playerObj.hitchedPallet;
        const px = hp.position ? hp.position.x : (Number(hp.x) || 0);
        const pz = hp.position ? hp.position.z : (Number(hp.z) || 0);
        const ry = hp.mesh ? (Number(hp.mesh.rotation.y) || 0) : (Number(hp.rotY) || 0);
        obstacles.obbObstacles.push({ x: px, z: pz, rotY: ry, hw: 0.60, hd: 0.50, kind: 'player_hitched', ref: hp });
      }
      return obstacles;
    }

    function findClearBackroomStagingSpot(bayId, dropIdx, session) {
      const base = DeliverySystem.getBackroomStagingSpot(bayId, dropIdx);
      const obstacles = collectSessionObstacles(session, null);
      return npcAvoidance.findClearStagingSpot({
        preferred: base,
        bayId,
        obstacles,
        isTileClear: isStagingTileClearForPallet,
        minZ: 2.8,
        maxZ: 14.0,
        approachOffsetZ: -1.88
      });
    }

    function segmentHitsRect(a, b, r) {
      let t0 = 0;
      let t1 = 1;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const checks = [
        [-dx, a.x - r.minX],
        [dx, r.maxX - a.x],
        [-dz, a.z - r.minZ],
        [dz, r.maxZ - a.z]
      ];
      for (let i = 0; i < checks.length; i++) {
        const p = checks[i][0];
        const q = checks[i][1];
        if (Math.abs(p) < 1e-6) {
          if (q < 0) return false;
        } else {
          const t = q / p;
          if (p < 0) {
            if (t > t1) return false;
            if (t > t0) t0 = t;
          } else {
            if (t < t0) return false;
            if (t < t1) t1 = t;
          }
        }
      }
      return t0 <= t1;
    }

    function buildDeskSafeWaypoints(startPos, rawTargets) {
      const out = [];
      let prev = startPos ? { x: Number(startPos.x) || 0, z: Number(startPos.z) || 0 } : null;
      (rawTargets || []).forEach((pt) => {
        if (!pt) return;
        const target = pt instanceof THREE.Vector3 ? pt : new THREE.Vector3(pt.x, 0, pt.z);
        if (prev && segmentHitsRect(prev, target, DESK_KEEPOUT)) {
          if (prev.z > target.z) {
            if (prev.z > DESK_KEEPOUT.southZ) out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, DESK_KEEPOUT.southZ));
            if (target.z < DESK_KEEPOUT.northZ) out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, DESK_KEEPOUT.northZ));
            else out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, target.z));
          } else {
            if (prev.z < DESK_KEEPOUT.northZ) out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, DESK_KEEPOUT.northZ));
            if (target.z > DESK_KEEPOUT.southZ) out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, DESK_KEEPOUT.southZ));
            else out.push(new THREE.Vector3(DESK_KEEPOUT.laneX, 0, target.z));
          }
        }
        out.push(target);
        prev = { x: target.x, z: target.z };
      });
      return out;
    }

    function makeDoorAlignWp(x, z) {
      const wp = new THREE.Vector3(x, 0, z);
      wp.isDoorAlign = true;
      return wp;
    }

    function isNearColdDoorwayCorridor(pos) {
      if (!pos) return false;
      const px = Number(pos.x) || 0;
      const pz = Number(pos.z) || 0;
      return pz >= 14.9 && pz <= 20.7 && (Math.abs(px - 2.40) <= 1.35 || Math.abs(px - (-7.20)) <= 1.35);
    }

    function appendColdRoomExitWaypoints(curPos, outList) {
      if (!curPos || Number(curPos.z) <= 17.8) return curPos;
      const doorX = Number(curPos.x) < -1.0 ? -7.20 : 2.40;
      const p1 = makeDoorAlignWp(doorX, 20.4);
      const p2 = makeDoorAlignWp(doorX, 15.2);
      outList.push(p1, p2);
      return p2;
    }

    function buildWaypointsToRack(curPos, rackId) {
      const target = RACK_DROP_TARGETS[rackId] || RACK_DROP_TARGETS.dry_steel;
      const raw = [];
      let start = curPos ? { x: Number(curPos.x) || 0, z: Number(curPos.z) || 0 } : { x: 0, z: 9.6 };
      if (start.z > 17.8) {
        const sameColdDoor = target.isColdRoom && ((target.doorX < 0 && start.x < -1.0) || (target.doorX > 0 && start.x >= -1.0));
        if (!sameColdDoor) {
          const exitPt = appendColdRoomExitWaypoints(start, raw);
          start = { x: exitPt.x, z: exitPt.z };
        }
      }
      if (target.isColdRoom) {
        if (start.z <= 17.8) {
          const dockSafe = buildDeskSafeWaypoints(start, [makeDoorAlignWp(target.doorX, target.outsideZ)]);
          dockSafe.forEach((wp) => raw.push(wp));
          raw.push(makeDoorAlignWp(target.doorX, target.insideZ));
        }
        raw.push(new THREE.Vector3(target.dropX, 0, target.dropZ));
        return raw;
      }
      return raw.concat(buildDeskSafeWaypoints(start, [new THREE.Vector3(target.approachX, 0, target.approachZ)]));
    }

    function buildWaypointsFromActorToDest(curPos, destVec) {
      const prefix = [];
      let start = curPos ? { x: Number(curPos.x) || 0, z: Number(curPos.z) || 0 } : { x: 0, z: 9.6 };
      if (start.z > 17.8) {
        const exitPt = appendColdRoomExitWaypoints(start, prefix);
        start = { x: exitPt.x, z: exitPt.z };
      }
      return prefix.concat(buildDeskSafeWaypoints(start, [destVec]));
    }

    function rotateYawTowards(curYaw, targetYaw, maxDelta) {
      let diff = targetYaw - curYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= maxDelta) return targetYaw;
      return curYaw + Math.sign(diff) * maxDelta;
    }

    function pickPalletApproachPose(pal, actorPos, obstacles) {
      const px = pal && pal.position ? Number(pal.position.x) : 0;
      const pz = pal && pal.position ? Number(pal.position.z) : 0;
      const dirs = [
        { dx: 0, dz: -1 },
        { dx: -1, dz: 0 },
        { dx: 1, dz: 0 },
        { dx: 0, dz: 1 }
      ];
      let best = null;
      dirs.forEach((d) => {
        const alignX = px + d.dx * MERCH_ALIGN_DIST;
        const alignZ = pz + d.dz * MERCH_ALIGN_DIST;
        const hitchX = px + d.dx * MERCH_PALLET_DIST;
        const hitchZ = pz + d.dz * MERCH_PALLET_DIST;
        const alignHit = npcAvoidance.pointBlocked(alignX, alignZ, 0.48, obstacles, { ignoreStatic: false });
        if (alignHit.hit && !alignHit.hitPlayer) return;
        const hitchHit = npcAvoidance.pointBlocked(hitchX, hitchZ, 0.44, obstacles, { ignoreStatic: false });
        if (hitchHit.hit && !hitchHit.hitPlayer) return;
        const dist = actorPos ? Math.hypot(alignX - actorPos.x, alignZ - actorPos.z) : 0;
        if (!best || dist < best.dist) {
          best = {
            dx: d.dx,
            dz: d.dz,
            align: { x: alignX, z: alignZ },
            hitch: { x: hitchX, z: hitchZ },
            yaw: Math.atan2(-d.dx, -d.dz),
            dist
          };
        }
      });
      if (best) return best;
      return {
        dx: 0,
        dz: -1,
        align: { x: px, z: Math.max(1.8, pz - MERCH_ALIGN_DIST) },
        hitch: { x: px, z: Math.max(1.8, pz - MERCH_PALLET_DIST) },
        yaw: 0,
        dist: 0
      };
    }

    function setInteractibleAttached(interactibleObj, attach) {
      if (!interactibleObj) return;
      const idx = interactibles.indexOf(interactibleObj);
      if (attach && idx === -1) interactibles.push(interactibleObj);
      if (!attach && idx !== -1) interactibles.splice(idx, 1);
    }

    function getFallbackMerchandiserIdentity(seedKey) {
      if (typeof resolveMerchandiserIdentity === 'function') {
        return resolveMerchandiserIdentity(seedKey);
      }
      const pool = ['Andre Jenkins', 'Brianna Walsh', 'Owen Callahan', 'Camila Ortiz'];
      const idx = Math.abs(String(seedKey || '').split('').reduce((a, ch) => a + ch.charCodeAt(0), 0)) % pool.length;
      const name = pool[idx];
      return { name: name, gender: (name.startsWith('Brianna') || name.startsWith('Camila')) ? 'f' : 'm' };
    }

    function convertPlanToStops(plan) {
      if (!plan || !plan.specsByRack) return [];
      const order = ['dry_steel', 'claims_steel', 'cooler_steel', 'freezer_steel'];
      const stops = [];
      order.forEach((rk) => {
        const list = plan.specsByRack[rk];
        if (Array.isArray(list) && list.length > 0) {
          stops.push({ rackId: rk, cases: list.slice() });
        }
      });
      Object.keys(plan.specsByRack).forEach((rk) => {
        if (order.indexOf(rk) === -1 && Array.isArray(plan.specsByRack[rk]) && plan.specsByRack[rk].length > 0) {
          stops.push({ rackId: rk, cases: plan.specsByRack[rk].slice() });
        }
      });
      return stops;
    }

    function isOverageBox(b) {
      return Boolean(b && (b.overageFlagged || b.flaggedOverage));
    }

    function collectKeptOverageBoxSpecs(delivery) {
      const list = (delivery && Array.isArray(delivery.physicalBoxes)) ? delivery.physicalBoxes : [];
      const out = [];
      list.forEach((b, idx) => {
        if (!isOverageBox(b)) return;
        out.push({
          boxId: b.boxId || `${delivery.id || 'sd'}_ovkeep_${idx}`,
          code: b.code,
          name: b.name,
          deptNo: b.deptNo || (delivery ? delivery.deptNo : ''),
          vendorNo: b.vendorNo || (delivery ? delivery.vendorNo : ''),
          vendorName: b.vendorName || (delivery ? (delivery.carrier || delivery.vendorName || '') : ''),
          type: b.type || 'ambient',
          size: b.size,
          unitsPerCase: b.unitsPerCase,
          notScannable: Boolean(b.notScannable),
          scanned: false,
          overageFlagged: false,
          isOverageKeep: true
        });
      });
      return out;
    }

    function stripOverageBoxesFromTruckPallets(delivery) {
      if (!delivery) return 0;
      let removedCount = 0;
      const overageIds = new Set();
      (Array.isArray(delivery.physicalBoxes) ? delivery.physicalBoxes : []).forEach((b) => {
        if (isOverageBox(b) && b.boxId) overageIds.add(b.boxId);
      });
      const isBoxOver = (b) => isOverageBox(b) || Boolean(b && b.boxId && overageIds.has(b.boxId));
      const targetPallets = pallets.filter((p) =>
        p && p.data && !p.data.isOverstockPallet &&
        (p.data.deliveryId ? p.data.deliveryId === delivery.id : (delivery.dockBay && p.data.truck === delivery.dockBay))
      );
      targetPallets.forEach((p) => {
        const boxes = Array.isArray(p.data.physicalBoxes) ? p.data.physicalBoxes : [];
        const kept = boxes.filter((b) => !isBoxOver(b));
        const delta = boxes.length - kept.length;
        if (delta > 0) {
          removedCount += delta;
          if (kept.length === 0) {
            removePallet3D(p);
          } else if (typeof p.rebuildCargo === 'function') {
            p.rebuildCargo(kept);
          } else {
            p.data.physicalBoxes = kept;
          }
        }
      });
      if (Array.isArray(delivery.physicalBoxes)) {
        const before = delivery.physicalBoxes.length;
        delivery.physicalBoxes = delivery.physicalBoxes.filter((b) => !isBoxOver(b));
        if (removedCount === 0) {
          removedCount = Math.max(0, before - delivery.physicalBoxes.length);
        }
      }
      return removedCount;
    }

    function flattenStopCases(stops, fromIdx) {
      const out = [];
      for (let i = Math.max(0, Number(fromIdx) || 0); i < (stops ? stops.length : 0); i++) {
        if (stops[i] && Array.isArray(stops[i].cases)) {
          out.push(...stops[i].cases);
        }
      }
      return out;
    }

    function countNonOveragePalletCases(pal) {
      if (!pal || !pal.data || !Array.isArray(pal.data.physicalBoxes)) return 0;
      let n = 0;
      for (let i = 0; i < pal.data.physicalBoxes.length; i++) {
        if (!isOverageBox(pal.data.physicalBoxes[i])) n++;
      }
      return n;
    }

    function getRackDisplayLabel(rackId) {
      if (rackId && RACK_DROP_TARGETS[rackId] && RACK_DROP_TARGETS[rackId].label) {
        return RACK_DROP_TARGETS[rackId].label;
      }
      if (rackId === 'cooler_steel') return 'Cooler Steel';
      if (rackId === 'freezer_steel') return 'Freezer Steel';
      if (rackId === 'claims_steel') return 'Claims Steel';
      return 'Dry Steel';
    }

    function buildMerchandiserInfotipState(ms) {
      if (!ms || !ms.delivery) return null;
      const d = ms.delivery;
      const st = String(ms.state || 'MERCH_WALK_TO_PALLET');
      const isReturningOverstock = (st === 'MERCH_RETURN_TO_BIN' || st === 'MERCH_DROPPING_AT_BIN');
      const activePal = ms.hitchedPallet || ms.targetPallet || null;
      const queuedPallets = pallets.filter((p) =>
        p && p.data && !p.data.isOverstockPallet && !p.isHitched && p !== activePal &&
        (p.data.deliveryId ? p.data.deliveryId === d.id : (d.dockBay && p.data.truck === d.dockBay))
      );
      let queuedCases = 0;
      for (let i = 0; i < queuedPallets.length; i++) {
        queuedCases += countNonOveragePalletCases(queuedPallets[i]);
      }
      const activeCases = (!isReturningOverstock && activePal && !activePal.data?.isOverstockPallet && !activePal.data?.isTransitOverstock)
        ? countNonOveragePalletCases(activePal)
        : 0;
      const casesToStock = activeCases + queuedCases;
      const palletsRemaining = (activeCases > 0 ? 1 : 0) + queuedPallets.length;

      const stops = Array.isArray(ms._overstockStops) ? ms._overstockStops : [];
      const stopIdx = Math.max(0, Number(ms._overstockStopIdx) || 0);
      const curStop = stops[stopIdx] || null;
      const carryingOverstockCount = isReturningOverstock ? flattenStopCases(stops, stopIdx).length : 0;
      const currentStopCases = (isReturningOverstock && curStop && Array.isArray(curStop.cases)) ? curStop.cases.length : 0;
      const targetRackId = (isReturningOverstock && curStop) ? curStop.rackId : null;
      const targetRackLabel = targetRackId ? getRackDisplayLabel(targetRackId) : null;

      return {
        name: ms.name || 'Merchandiser',
        carrier: d.carrier || d.vendor || 'DSD Vendor',
        vendorNo: d.vendorNo || '',
        dockBay: d.dockBay || 0,
        state: st,
        isReturningOverstock,
        casesToStock,
        activeCases,
        queuedCases,
        palletsRemaining,
        carryingOverstockCount,
        currentStopCases,
        targetRackId,
        targetRackLabel,
        totalOverstockDropped: Number(ms._totalOverstockDropped) || 0
      };
    }

    uiState.currentInvoiceTab = 'invoice';
    let currentOpenedInvoiceDelivery = null;

    const invPaperSheetEl = document.querySelector('#invoice-modal .inv-paper-sheet');

    function renderInvoiceDocument(delivery, docTab) {
      if (window.DSDReceipts) window.DSDReceipts.enrichDelivery(delivery);
      const creditCount = (delivery.creditItems && delivery.creditItems.length) || 0;
      const hasCreditDoc = creditCount > 0;
      const activeTab = (docTab === 'credit' && hasCreditDoc) ? 'credit' : 'invoice';
      uiState.currentInvoiceTab = activeTab;
      if (invPaperSheetEl) {
        invPaperSheetEl.classList.toggle('credit-paper', activeTab === 'credit');
      }
      invCargoTemp.textContent = delivery.observedTemp || delivery.temp;
      const list = activeTab === 'credit' ? (delivery.creditItems || []) : (delivery.invoiceItems || []);

      if (invVendorNum) invVendorNum.textContent = `${delivery.vendorNo || '—'}`;
      if (invDeptNum) invDeptNum.textContent = `${delivery.deptNo || '—'}`;
      if (invDocLbl) invDocLbl.textContent = activeTab === 'credit' ? 'CREDIT MEMO #' : 'INVOICE #';
      if (activeTab === 'credit') {
        const fallbackCredit = (window.DSDCatalog && typeof window.DSDCatalog.getDerivedCreditInvoiceNo === 'function')
          ? (window.DSDCatalog.getDerivedCreditInvoiceNo(delivery.invoiceNo || delivery.docNum, delivery.vendorNo, delivery.deptNo) || 'N/A')
          : 'N/A';
        invDocNum.textContent = creditCount > 0 ? `${delivery.creditInvoiceNo || fallbackCredit}` : 'N/A (NO CREDIT)';
      } else {
        invDocNum.textContent = `${delivery.invoiceNo || delivery.docNum}`;
      }
      if (invReceiptNum) {
        const rNo = delivery.lastReceiptNumber || (delivery.docStates && delivery.docStates.invoiceCreated ? delivery.receiptNumber : '');
        invReceiptNum.textContent = rNo ? `#${rNo}` : 'Pending...';
        invReceiptNum.style.color = rNo ? '#4ade80' : '#fbbf24';
      }
      const hasCredit = creditCount > 0 || Boolean(delivery.docStates && delivery.docStates.creditRequired);
      if (invCreditReceiptPill) {
        invCreditReceiptPill.style.display = hasCredit ? '' : 'none';
      }
      if (invCreditReceiptNum) {
        const cNo = delivery.lastCreditReceiptNumber || '';
        invCreditReceiptNum.textContent = cNo ? `#${cNo}` : 'Pending...';
        invCreditReceiptNum.style.color = cNo ? '#4ade80' : '#fbbf24';
      }

      if (invDocTabs) {
        invDocTabs.style.display = 'flex';
        const creditStateClass = hasCreditDoc ? 'has-credit' : 'empty-credit';
        invDocTabs.innerHTML = `
      <button type="button" class="inv-doc-tab ${activeTab === 'invoice' ? 'active' : ''}" data-inv-tab="invoice">INVOICE</button>
      <button type="button" class="inv-doc-tab ${creditStateClass} ${activeTab === 'credit' ? 'active' : ''}" data-inv-tab="credit" ${hasCreditDoc ? '' : 'disabled title="No Credit Memo on this delivery"'}>CREDIT MEMO</button>
    `;
        invDocTabs.querySelectorAll('[data-inv-tab]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            SoundSystem.playPaperRustle();
            renderInvoiceDocument(delivery, btn.getAttribute('data-inv-tab'));
          });
        });
      }

      invItemsBody.innerHTML = '';
      let billedTotalUnits = 0;
      let billedTotalCost = 0;
      let totalUnits = 0;
      let totalCost = 0;
      let hasAnyShort = false;
      const fmtMoney = (amt) => (amt < 0 ? `-$${Math.abs(amt).toFixed(2)}` : `$${amt.toFixed(2)}`);
      if (list.length === 0) {
        const emptyTr = document.createElement('tr');
        emptyTr.innerHTML = `<td colspan="6" style="text-align:center; color:#64748b; font-style:italic; padding:10px 6px;">No credit memo items on this delivery</td>`;
        invItemsBody.appendChild(emptyTr);
      } else {
        list.forEach(item => {
          const tr = document.createElement('tr');
          const pluBadge = item.notScannable ? ' <span style="background:#f59e0b; color:#000; font-size:8.5px; padding:0 3px; border-radius:2px; font-weight:800;">PLU</span>' : '';
          const shortStamp = item.shortageStamped ? '<span class="inv-short-stamp">SHORT</span>' : '';
          const unitCost = Number(item.price || 0);
          const packVal = activeTab === 'credit'
            ? 1
            : (delivery.type === 'warehouse'
              ? 1
              : (Number(item.unitsPerCase) || (window.DSDCatalog && typeof window.DSDCatalog.getUnitsPerCase === 'function' ? window.DSDCatalog.getUnitsPerCase(window.DSDCatalog.getProduct(item.code) || item) : 8)));
          const actualQty = Number(item.qty || 0);
          const origQty = item.billedQty !== undefined ? Number(item.billedQty) : actualQty;
          const isRowShort = activeTab === 'invoice' && Boolean(item.shortageStamped) && origQty !== actualQty;
          if (isRowShort) hasAnyShort = true;

          const signedBilled = activeTab === 'credit' ? -Math.abs(origQty) : origQty;
          const signedCount = activeTab === 'credit' ? -Math.abs(actualQty) : actualQty;
          const billedExt = signedBilled * unitCost;
          const lineCost = signedCount * unitCost;
          billedTotalUnits += signedBilled;
          billedTotalCost += billedExt;
          totalUnits += signedCount;
          totalCost += lineCost;

          const unitsCellHtml = isRowShort
            ? `<span class="arch-num-anchor"><span class="arch-short-billed">${signedBilled}</span><span class="arch-short-hand">${signedCount}</span></span>`
            : `${signedCount}`;
          const costCellHtml = isRowShort
            ? `<span class="arch-num-anchor"><span class="arch-short-billed">${fmtMoney(billedExt)}</span><span class="arch-short-hand">${fmtMoney(lineCost)}</span></span>`
            : fmtMoney(lineCost);

          if (activeTab === 'invoice' && uiState.shortageMode) {
            tr.classList.add('inv-short-pickable');
            tr.title = item.shortageStamped
              ? 'Click row to remove SHORT stamp'
              : 'Click row to open Shortage quantity popup';
          }

          tr.innerHTML = `
        <td style="font-weight: 700; color: #0f172a; font-family: monospace;">${item.code}${pluBadge}</td>
        <td class="num" style="color: #475569; font-weight: 700;">${packVal}</td>
        <td><span class="inv-desc-wrap">${shortStamp}${item.name}</span></td>
        <td class="num" style="font-weight: 700;">${unitsCellHtml}</td>
        <td class="num">$${unitCost.toFixed(2)}</td>
        <td class="num" style="font-weight: 800;">${costCellHtml}</td>
      `;

          if (activeTab === 'invoice' && uiState.shortageMode) {
            tr.addEventListener('click', () => {
              if (item.shortageStamped) {
                if (window.DSDReceipts && typeof window.DSDReceipts.clearInvoiceShortageFlag === 'function') {
                  window.DSDReceipts.clearInvoiceShortageFlag(delivery, item.code);
                }
                SoundSystem.playButtonClick();
                renderInvoiceDocument(delivery, 'invoice');
              } else {
                openShortageQtyModal(delivery, item);
              }
            });
          }
          invItemsBody.appendChild(tr);
        });
      }

      const invShortStampEl = document.getElementById('inv-sheet-short-stamp');
      if (invShortStampEl) {
        invShortStampEl.style.display = hasAnyShort ? 'block' : 'none';
      }

      if (invTotalUnits) {
        if (hasAnyShort && billedTotalUnits !== totalUnits) {
          invTotalUnits.innerHTML = `<span class="arch-num-anchor"><span class="arch-short-billed">${billedTotalUnits}</span><span class="arch-short-hand">${totalUnits}</span></span>`;
        } else {
          invTotalUnits.textContent = `${totalUnits}`;
        }
      }
      if (invTotalCost) {
        if (hasAnyShort && Math.abs(billedTotalCost - totalCost) > 0.001) {
          invTotalCost.innerHTML = `<span class="arch-num-anchor"><span class="arch-short-billed">${fmtMoney(billedTotalCost)}</span><span class="arch-short-hand">${fmtMoney(totalCost)}</span></span>`;
          invTotalCost.style.color = '#0f172a';
        } else {
          invTotalCost.textContent = fmtMoney(totalCost);
          invTotalCost.style.color = totalCost < 0 ? '#991b1b' : '#0f172a';
        }
      }

      const isChilledOrFrozen = Boolean(
        delivery &&
        (
          delivery.tempZone === 'C' ||
          delivery.tempZone === 'F' ||
          (delivery.invoiceItems || []).some((it) => it.type === 'refrigerated' || it.type === 'frozen')
        )
      );
      if (invCargoTemp) {
        invCargoTemp.style.color = !isChilledOrFrozen
          ? '#cbd5e1'
          : (delivery.tempChecked ? (delivery.outOfTemp ? '#f87171' : '#4ade80') : '#f8fafc');
      }
      if (btnInvTemp) {
        btnInvTemp.disabled = !isChilledOrFrozen;
        btnInvTemp.title = isChilledOrFrozen
          ? 'Run Cargo Temperature Audit'
          : 'Not required for non-chilled/frozen deliveries';
        btnInvTemp.classList.toggle('checked', isChilledOrFrozen && Boolean(delivery.tempChecked && !delivery.outOfTemp));
        btnInvTemp.classList.toggle('temp-fail', isChilledOrFrozen && Boolean(delivery.tempChecked && delivery.outOfTemp));
      }
      const invItemsList = (delivery && delivery.invoiceItems) || [];
      const stampedShortCount = invItemsList.filter((it) => Boolean(it.shortageStamped)).length;
      const flaggedOverBoxCount = ((delivery && delivery.physicalBoxes) || []).filter((b) => Boolean(b.overageFlagged)).length;
      if (btnInvShort) {
        btnInvShort.classList.toggle('active-mode', activeTab === 'invoice' && Boolean(uiState.shortageMode));
        btnInvShort.classList.toggle('resolved', !uiState.shortageMode && stampedShortCount > 0);
        btnInvShort.textContent = (activeTab === 'invoice' && uiState.shortageMode)
          ? 'STAMP SHORTAGE (ON)'
          : (stampedShortCount > 0 ? `SHORTAGE (${stampedShortCount})` : 'SHORTAGE');
      }
      if (btnInvOver) {
        const isOverOn = Boolean(uiState.overageDeliveryId && delivery && uiState.overageDeliveryId === delivery.id);
        btnInvOver.classList.toggle('active-mode', isOverOn);
        btnInvOver.classList.toggle('resolved', !isOverOn && flaggedOverBoxCount > 0);
        btnInvOver.textContent = flaggedOverBoxCount > 0 ? `OVERAGE (${flaggedOverBoxCount})` : 'OVERAGE';
      }
      if (btnToggleScannerFromInv) {
        btnToggleScannerFromInv.classList.toggle('scanner-active', Boolean(uiState.scannerModalOpen));
      }
    }

    function openInvoice(delivery) {
      if (delivery && delivery.type === 'warehouse') {
        openWarehouseBol(delivery);
        return;
      }
      if (hooks.getPlayer().hasElectricJack) {
        hooks.showAlert('[[ico:claim]] Hands occupied! Drop or park the Electric Jack before reviewing invoice paperwork.');
        return;
      }
      if (window.DSDReceipts) window.DSDReceipts.enrichDelivery(delivery);
      currentOpenedInvoiceDelivery = delivery;
      delivery._receivingStarted = true;
      if (typeof DeliverySystem !== 'undefined' && DeliverySystem && typeof DeliverySystem.focusDelivery === 'function') {
        DeliverySystem.focusDelivery(delivery.id);
      }
      uiState.invoiceModalOpen = true;
      uiState.shortageMode = false;
      closeShortageQtyModal();
      uiState.overageDeliveryId = null;
      const pillEl = document.getElementById('overage-mode-pill');
      if (pillEl) pillEl.style.display = 'none';
      if (document.exitPointerLock) document.exitPointerLock();

      invCarrierTitle.textContent = delivery.carrier;
      invSubtitle.textContent = delivery.subtitle;
      if (invDeliveryDate) {
        let dateText = delivery.deliveryDate || '';
        const isTutMode = Boolean(
          (window.ShiftClock && typeof window.ShiftClock.isTutorialMode === 'function' && window.ShiftClock.isTutorialMode()) ||
          (window.DSDGame && typeof window.DSDGame.isTutorialMode === 'function' && window.DSDGame.isTutorialMode())
        );
        if (isTutMode) {
          dateText = 'TUTORIAL';
        } else if (!dateText && window.ShiftClock && typeof window.ShiftClock.getTimeSnapshot === 'function') {
          const snap = window.ShiftClock.getTimeSnapshot();
          const monIdx = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(String(snap.monthName || 'FEB').toUpperCase());
          const mm = String((monIdx >= 0 ? monIdx : 1) + 1).padStart(2, '0');
          const dd = String(snap.dayOfMonth || '01').padStart(2, '0');
          const yy = String(snap.year || 1996).slice(-2);
          dateText = `${mm}/${dd}/${yy}`;
        }
        invDeliveryDate.textContent = dateText || '02/01/96';
      }
      if (invSealStatus) invSealStatus.textContent = delivery.seal || 'VERIFIED';
      invCargoTemp.textContent = delivery.observedTemp || delivery.temp;
      invDriverSig.textContent = `${delivery.driverName}`;
      if (invReceiverSig) {
        invReceiverSig.textContent = 'Awaiting Sign-Off';
        invReceiverSig.style.color = '#64748b';
      }

      renderInvoiceDocument(delivery, delivery.preferredInvoiceTab || 'invoice');
      syncDeliveryBoxesVisuals(delivery);

      invoiceModal.classList.add('active');
      container.classList.add('invoice-open');
      hooks.updateLockHintDisplay();
      SoundSystem.playPaperRustle();
    }

    function closeInvoice(preserveOverage) {
      uiState.invoiceModalOpen = false;
      uiState.shortageMode = false;
      closeShortageQtyModal();
      if (!preserveOverage) {
        uiState.overageDeliveryId = null;
        const pillEl = document.getElementById('overage-mode-pill');
        if (pillEl) pillEl.style.display = 'none';
        if (currentOpenedInvoiceDelivery) syncDeliveryBoxesVisuals(currentOpenedInvoiceDelivery);
      }
      invoiceModal.classList.remove('active');
      container.classList.remove('invoice-open');
      hooks.updateLockHintDisplay();
      SoundSystem.playButtonClick();
    }

    let currentOpenedBolDelivery = null;
    let bolSigningInFlight = false;
    const bolModal = document.getElementById('bol-modal');
    const closeBolBtn = document.getElementById('close-bol-btn');
    const btnSignBol = document.getElementById('btn-sign-bol');

    function formatDocDateShort(delivery) {
      if (delivery && delivery.deliveryDate) return delivery.deliveryDate;
      if (window.ShiftClock && typeof window.ShiftClock.getTimeSnapshot === 'function') {
        const snap = window.ShiftClock.getTimeSnapshot();
        const monIdx = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
          .indexOf(String(snap.monthName || 'FEB').toUpperCase());
        const mm = String((monIdx >= 0 ? monIdx : 1) + 1).padStart(2, '0');
        const dd = String(snap.dayOfMonth || '01').padStart(2, '0');
        const yy = String(snap.year || 1996).slice(-2);
        return `${mm}/${dd}/${yy}`;
      }
      return '02/01/96';
    }

    function openWarehouseBol(delivery) {
      if (!delivery) return;
      if (hooks.getPlayer().hasElectricJack) {
        hooks.showAlert('[[ico:claim]] Hands occupied! Drop or park the Electric Jack before signing the Bill of Lading.');
        return;
      }
      currentOpenedBolDelivery = delivery;
      bolSigningInFlight = false;
      if (typeof DeliverySystem !== 'undefined' && DeliverySystem && typeof DeliverySystem.focusDelivery === 'function') {
        DeliverySystem.focusDelivery(delivery.id);
      }
      uiState.bolModalOpen = true;
      if (document.exitPointerLock) document.exitPointerLock();

      const subtitleEl = document.getElementById('bol-subtitle');
      const carrierEl = document.getElementById('bol-carrier-title');
      const deptEl = document.getElementById('bol-dept-num');
      const vendorEl = document.getElementById('bol-vendor-num');
      const docEl = document.getElementById('bol-doc-num');
      const baySealEl = document.getElementById('bol-bay-seal');
      const dateEl = document.getElementById('bol-delivery-date');
      const palletCntEl = document.getElementById('bol-pallet-count');
      const zoneStripEl = document.getElementById('bol-zone-breakdown');
      const itemsBodyEl = document.getElementById('bol-items-body');
      const totalCasesEl = document.getElementById('bol-total-cases');
      const totalCostEl = document.getElementById('bol-total-cost');
      const driverSigEl = document.getElementById('bol-driver-sig');
      const receiverSigEl = document.getElementById('bol-receiver-sig');

      if (subtitleEl) subtitleEl.textContent = `${delivery.carrier || 'APEX LOGISTICS'} · DEPT ${delivery.deptNo || '01'} · BAY ${delivery.dockBay || '4'}`;
      if (carrierEl) carrierEl.textContent = delivery.carrier || 'APEX LOGISTICS';
      if (deptEl) deptEl.textContent = delivery.deptNo || '01';
      if (vendorEl) vendorEl.textContent = delivery.vendorNo || '011';
      if (docEl) docEl.textContent = delivery.invoiceNo || delivery.docNum || '110004';
      if (baySealEl) baySealEl.textContent = `BAY ${delivery.dockBay || '4'} · ${delivery.seal || 'VERIFIED'}`;
      if (dateEl) dateEl.textContent = formatDocDateShort(delivery);

      const specs = Array.isArray(delivery.palletSpecs) ? delivery.palletSpecs : [];
      const totalPallets = delivery.totalPallets || specs.length || 0;
      const stagedCount = delivery.stagedCount !== undefined ? delivery.stagedCount : totalPallets;
      if (palletCntEl) palletCntEl.textContent = `${stagedCount} / ${totalPallets} ZONES OK ✓`;

      const counts = { F: 0, C: 0, D: 0 };
      specs.forEach((sp) => {
        const z = sp && sp.targetZone ? sp.targetZone : 'D';
        counts[z] = (counts[z] || 0) + 1;
      });
      if (zoneStripEl) {
        const ico = (k) => (window.SvgIcons && typeof window.SvgIcons.render === 'function') ? window.SvgIcons.render(k) : '';
        const badges = [];
        if (counts.F > 0) badges.push(`<span class="bol-zone-badge zone-f">${ico('snowflake')} FROZEN (F): ${counts.F} PALLETS ✓</span>`);
        if (counts.C > 0) badges.push(`<span class="bol-zone-badge zone-c">${ico('thermometer')} CHILLED (C): ${counts.C} PALLETS ✓</span>`);
        if (counts.D > 0) badges.push(`<span class="bol-zone-badge zone-d">${ico('box')} DRY (D): ${counts.D} PALLETS ✓</span>`);
        if (!badges.length) badges.push(`<span class="bol-zone-badge zone-d">${ico('box')} DEPT 01 PALLETS VERIFIED ✓</span>`);
        zoneStripEl.innerHTML = badges.join('');
      }

      let totalCases = 0;
      let totalCost = 0;
      if (itemsBodyEl) {
        itemsBodyEl.innerHTML = '';
        (delivery.invoiceItems || []).forEach((it) => {
          const q = Number(it.qty) || 0;
          const p = Number(it.price) || 0;
          const ext = q * p;
          totalCases += q;
          totalCost += ext;
          const tr = document.createElement('tr');
          tr.innerHTML = `
        <td style="font-weight:700; color:#0f172a; font-family:monospace;">${it.code || ''}</td>
        <td>${it.name || 'Freight Item'}</td>
        <td class="num" style="font-weight:700;">${q}</td>
        <td class="num">$${p.toFixed(2)}</td>
        <td class="num" style="font-weight:800;">$${ext.toFixed(2)}</td>
      `;
          itemsBodyEl.appendChild(tr);
        });
      }
      if (totalCasesEl) totalCasesEl.textContent = String(totalCases);
      if (totalCostEl) totalCostEl.textContent = `$${totalCost.toFixed(2)}`;
      if (driverSigEl) driverSigEl.textContent = delivery.driverName || 'Driver Signed';
      if (receiverSigEl) {
        receiverSigEl.textContent = 'Awaiting BOL Sign-Off';
        receiverSigEl.style.color = '#64748b';
      }
      if (btnSignBol) {
        btnSignBol.disabled = false;
        btnSignBol.classList.remove('signed');
      }

      if (bolModal) bolModal.classList.add('active');
      hooks.updateLockHintDisplay();
      SoundSystem.playPaperRustle();
    }

    function closeWarehouseBol() {
      uiState.bolModalOpen = false;
      bolSigningInFlight = false;
      if (bolModal) bolModal.classList.remove('active');
      hooks.updateLockHintDisplay();
      SoundSystem.playButtonClick();
    }

    if (closeBolBtn) {
      closeBolBtn.addEventListener('click', closeWarehouseBol);
    }
    if (btnSignBol) {
      btnSignBol.addEventListener('click', () => {
        if (bolSigningInFlight) return;
        const d = currentOpenedBolDelivery || DeliverySystem.activeDelivery;
        if (!d) return;
        bolSigningInFlight = true;
        btnSignBol.disabled = true;
        SoundSystem.playPenSign();
        const receiverSigEl = document.getElementById('bol-receiver-sig');
        if (receiverSigEl) {
          receiverSigEl.textContent = 'Receiver Signed ✓';
          receiverSigEl.style.color = '#15803d';
        }
        btnSignBol.classList.add('signed');
        setTimeout(() => {
          closeWarehouseBol();
          btnSignBol.classList.remove('signed');
          DeliverySystem.handleInvoiceSigned(d);
        }, 550);
      });
    }

    let activeShortageTarget = null;

    function resolveShortageCaseStep(delivery, item) {
      if (delivery && delivery.type === 'warehouse') return 1;
      const explicit = Number(item && item.unitsPerCase);
      if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
      if (window.DSDCatalog && typeof window.DSDCatalog.getUnitsPerCase === 'function') {
        const prod = typeof window.DSDCatalog.getProduct === 'function' ? window.DSDCatalog.getProduct(item && item.code) : null;
        return Math.max(1, window.DSDCatalog.getUnitsPerCase(prod || item));
      }
      return 8;
    }

    function stepShortageModalQty(dir) {
      if (!activeShortageTarget) return;
      const inputEl = document.getElementById('sqm-qty-input');
      const errEl = document.getElementById('sqm-error');
      if (!inputEl) return;
      const stepSize = Math.max(1, Number(activeShortageTarget.stepSize) || 1);
      const maxQty = Math.max(0, Number(activeShortageTarget.billedQty) || 0);
      const parsed = parseInt(inputEl.value, 10);
      const cur = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
      let next;
      if (dir < 0) {
        if (cur <= 0) {
          next = 0;
        } else if (cur % stepSize === 0) {
          next = Math.max(0, cur - stepSize);
        } else {
          next = Math.max(0, Math.floor(cur / stepSize) * stepSize);
        }
      } else {
        if (cur % stepSize === 0) {
          next = Math.min(maxQty, cur + stepSize);
        } else {
          next = Math.min(maxQty, Math.ceil(cur / stepSize) * stepSize);
        }
      }
      inputEl.value = String(next);
      if (errEl) errEl.textContent = '';
    }

    function openShortageQtyModal(delivery, item) {
      if (!delivery || !item) return;
      const modal = document.getElementById('shortage-qty-modal');
      const codeEl = document.getElementById('sqm-item-code');
      const billedEl = document.getElementById('sqm-billed-qty');
      const nameEl = document.getElementById('sqm-item-name');
      const inputEl = document.getElementById('sqm-qty-input');
      const errEl = document.getElementById('sqm-error');
      if (!modal || !inputEl) return;

      const stepSize = resolveShortageCaseStep(delivery, item);
      const billedQty = item.billedQty !== undefined ? Number(item.billedQty) : Number(item.qty || 0);
      activeShortageTarget = {
        delivery: delivery,
        code: String(item.code),
        stepSize: stepSize,
        billedQty: billedQty
      };
      if (codeEl) codeEl.textContent = 'ITEM #' + String(item.code || '');
      if (billedEl) billedEl.textContent = 'BILLED: ' + billedQty + 'u (' + stepSize + '/cs)';
      if (nameEl) nameEl.textContent = String(item.name || 'Item');
      if (errEl) errEl.textContent = '';
      inputEl.min = '0';
      inputEl.max = String(Math.max(0, billedQty));
      inputEl.step = String(stepSize);
      inputEl.value = String(Number(item.qty || 0));

      uiState.shortageModalOpen = true;
      modal.classList.add('active');
      SoundSystem.playButtonClick();
      setTimeout(() => {
        inputEl.focus();
        inputEl.select();
      }, 0);
    }

    function closeShortageQtyModal() {
      const modal = document.getElementById('shortage-qty-modal');
      if (modal) modal.classList.remove('active');
      const errEl = document.getElementById('sqm-error');
      if (errEl) errEl.textContent = '';
      uiState.shortageModalOpen = false;
      activeShortageTarget = null;
    }

    function submitShortageQtyModal() {
      if (!activeShortageTarget) {
        closeShortageQtyModal();
        return;
      }
      const inputEl = document.getElementById('sqm-qty-input');
      const errEl = document.getElementById('sqm-error');
      const rawStr = String(inputEl ? inputEl.value : '').trim();
      const stepSize = Math.max(1, Number(activeShortageTarget.stepSize) || 1);
      const maxQty = Math.max(0, Number(activeShortageTarget.billedQty) || 0);

      if (!/^\d+$/.test(rawStr)) {
        SoundSystem.playErrorBuzzer();
        if (errEl) errEl.textContent = `Enter a whole-number multiple of ${stepSize} (0 to ${maxQty})`;
        return;
      }
      const val = parseInt(rawStr, 10);
      if (isNaN(val) || val < 0 || val > maxQty || (val % stepSize !== 0)) {
        SoundSystem.playErrorBuzzer();
        if (errEl) {
          errEl.textContent = val > maxQty
            ? `Cannot exceed billed qty (${maxQty})`
            : `Must be a multiple of case size (${stepSize})`;
        }
        return;
      }
      const targetDeliv = activeShortageTarget.delivery;
      const targetCode = activeShortageTarget.code;
      if (window.DSDReceipts && typeof window.DSDReceipts.stampInvoiceShortageQty === 'function') {
        const res = window.DSDReceipts.stampInvoiceShortageQty(targetDeliv, targetCode, val);
        if (res && !res.ok) {
          SoundSystem.playErrorBuzzer();
          if (errEl) errEl.textContent = res.error || 'Invalid shortage quantity';
          return;
        }
      }
      closeShortageQtyModal();
      SoundSystem.playPenSign();
      renderInvoiceDocument(targetDeliv, 'invoice');
    }

    const sqmCloseBtn = document.getElementById('sqm-close-btn');
    if (sqmCloseBtn) {
      sqmCloseBtn.addEventListener('click', () => {
        SoundSystem.playButtonClick();
        closeShortageQtyModal();
      });
    }
    const sqmMinusBtn = document.getElementById('sqm-minus-btn');
    if (sqmMinusBtn) {
      sqmMinusBtn.addEventListener('click', () => {
        stepShortageModalQty(-1);
        SoundSystem.playButtonClick();
      });
    }
    const sqmPlusBtn = document.getElementById('sqm-plus-btn');
    if (sqmPlusBtn) {
      sqmPlusBtn.addEventListener('click', () => {
        stepShortageModalQty(1);
        SoundSystem.playButtonClick();
      });
    }
    const sqmZeroBtn = document.getElementById('sqm-zero-btn');
    if (sqmZeroBtn) {
      sqmZeroBtn.addEventListener('click', () => {
        const inputEl = document.getElementById('sqm-qty-input');
        const errEl = document.getElementById('sqm-error');
        if (inputEl) inputEl.value = '0';
        if (errEl) errEl.textContent = '';
        SoundSystem.playButtonClick();
      });
    }
    const sqmApplyBtn = document.getElementById('sqm-apply-btn');
    if (sqmApplyBtn) {
      sqmApplyBtn.addEventListener('click', submitShortageQtyModal);
    }
    const sqmQtyInput = document.getElementById('sqm-qty-input');
    if (sqmQtyInput) {
      sqmQtyInput.addEventListener('input', () => {
        const errEl = document.getElementById('sqm-error');
        if (errEl) errEl.textContent = '';
      });
      sqmQtyInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          ev.stopPropagation();
          stepShortageModalQty(1);
          SoundSystem.playButtonClick();
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          ev.stopPropagation();
          stepShortageModalQty(-1);
          SoundSystem.playButtonClick();
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          submitShortageQtyModal();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          SoundSystem.playButtonClick();
          closeShortageQtyModal();
        }
      });
    }

    function enterOverageFlagMode(d) {
      if (!d) return;
      uiState.shortageMode = false;
      closeShortageQtyModal();
      uiState.overageDeliveryId = d.id;
      closeInvoice(true);
      const pillEl = document.getElementById('overage-mode-pill');
      const txtEl = document.getElementById('overage-mode-text');
      if (txtEl) {
        const msg = `[[ico:flag]] OVERAGE MODE (${d.carrier}) — Aim & click excess case(s) on Cart/Pallet`;
        txtEl.innerHTML = (window.SvgIcons && typeof window.SvgIcons.formatHtml === 'function')
          ? window.SvgIcons.formatHtml(msg)
          : msg;
      }
      if (pillEl) pillEl.style.display = 'flex';
      syncDeliveryBoxesVisuals(d);
      hooks.updateLockHintDisplay();
      hooks.showNotification(`[[ico:flag]] Overage Mode active: click any excess case on ${d.carrier}'s cart/pallet to flag it.`);
    }

    function exitOverageFlagMode(reopenClipboard) {
      const prevId = uiState.overageDeliveryId;
      uiState.overageDeliveryId = null;
      const pillEl = document.getElementById('overage-mode-pill');
      if (pillEl) pillEl.style.display = 'none';
      if (prevId) {
        const sPrev = DeliverySystem.getSessionForDelivery(prevId);
        if (sPrev && sPrev.delivery) syncDeliveryBoxesVisuals(sPrev.delivery);
      }
      hooks.updateLockHintDisplay();
      SoundSystem.playButtonClick();
      if (reopenClipboard && prevId) {
        const s = DeliverySystem.getSessionForDelivery(prevId);
        const targetDeliv = (s && s.delivery) || DeliverySystem.activeDelivery;
        if (targetDeliv) openInvoice(targetDeliv);
      }
    }

    const btnOverageDone = document.getElementById('btn-overage-done');
    if (btnOverageDone) {
      btnOverageDone.addEventListener('click', () => {
        exitOverageFlagMode(true);
      });
    }

    const btnToggleScannerFromInv = document.getElementById('btn-toggle-scanner-from-inv');
    if (btnToggleScannerFromInv) {
      btnToggleScannerFromInv.addEventListener('click', () => {
        hooks.toggleScanner();
      });
    }

    closeInvoiceBtn.addEventListener('click', () => closeInvoice(false));
    if (btnInvTemp) {
      btnInvTemp.addEventListener('click', () => {
        const d = currentOpenedInvoiceDelivery || DeliverySystem.activeDelivery;
        if (!d) return;
        const isColdChain = d.tempZone === 'C' || d.tempZone === 'F' ||
          (d.invoiceItems || []).some((it) => it.type === 'refrigerated' || it.type === 'frozen');
        if (!isColdChain) return;
        if (window.DSDReceipts && typeof window.DSDReceipts.runTempProbeForDelivery === 'function') {
          window.DSDReceipts.runTempProbeForDelivery(d);
        } else {
          d.tempChecked = true;
          SoundSystem.playSuccessChime();
        }
        invCargoTemp.textContent = d.observedTemp || d.temp;
        renderInvoiceDocument(d, uiState.currentInvoiceTab);
      });
    }
    if (btnInvShort) {
      btnInvShort.addEventListener('click', () => {
        const d = currentOpenedInvoiceDelivery || DeliverySystem.activeDelivery;
        if (!d) return;
        if (uiState.currentInvoiceTab === 'credit') {
          uiState.currentInvoiceTab = 'invoice';
          uiState.shortageMode = true;
        } else {
          uiState.shortageMode = !uiState.shortageMode;
        }
        closeShortageQtyModal();
        SoundSystem.playButtonClick();
        if (uiState.shortageMode) {
          hooks.showNotification('[[ico:document]] Shortage Mode: click any invoice row to enter actual received quantity.');
        }
        renderInvoiceDocument(d, 'invoice');
      });
    }
    if (btnInvOver) {
      btnInvOver.addEventListener('click', () => {
        const d = currentOpenedInvoiceDelivery || DeliverySystem.activeDelivery;
        if (!d) return;
        if (uiState.overageDeliveryId === d.id) {
          exitOverageFlagMode(false);
        } else {
          enterOverageFlagMode(d);
        }
      });
    }
    if (btnInvRefuse) {
      btnInvRefuse.addEventListener('click', () => {
        const d = currentOpenedInvoiceDelivery || DeliverySystem.activeDelivery;
        if (!d) return;
        closeInvoice();
        if (window.DSDReceipts && typeof window.DSDReceipts.refuseDelivery === 'function') {
          window.DSDReceipts.refuseDelivery(d);
        } else {
          DeliverySystem.handleDeliveryRefused(d);
        }
      });
    }
    function showInvoiceAlertPopup(title, message) {
      if (typeof hooks.showPopupModal === 'function') {
        hooks.showPopupModal({ title, message, tone: 'warn' });
      } else if (typeof hooks.showAlert === 'function') {
        hooks.showAlert(`${title}\n\n${message}`);
      }
    }

    btnSignInvoice.addEventListener('click', () => {
      const d = currentOpenedInvoiceDelivery || DeliverySystem.activeDelivery;
      if (d) {
        if (!d.receiptCreated) {
          SoundSystem.playErrorBuzzer();
          const hasCred = Boolean(d.docStates && d.docStates.creditRequired);
          const invDone = Boolean(d.docStates && d.docStates.invoiceCreated);
          const credDone = Boolean(d.docStates && d.docStates.creditCreated);
          if (hasCred && invDone && !credDone) {
            showInvoiceAlertPopup(
              '[[ico:claim]] CREDIT MEMO STILL PENDING!',
              `Main Invoice #${d.invoiceNo} is receipted, but you still need to check in Credit Memo #${d.creditInvoiceNo} on the Handheld Scanner (using [NEG] mode) and select [DONE] before signing.`
            );
          } else if (hasCred && credDone && !invDone) {
            showInvoiceAlertPopup(
              '[[ico:claim]] MAIN INVOICE STILL PENDING!',
              `Credit Memo #${d.creditInvoiceNo} is receipted, but you still need to check in Main Invoice #${d.invoiceNo} on the Handheld Scanner and select [DONE] before signing.`
            );
          } else {
            showInvoiceAlertPopup(
              '[[ico:claim]] DSD CHECK-IN INCOMPLETE!',
              `Standard Receiving Protocol requires opening your Handheld Scanner to create a digital receipt (Vendor #${d.vendorNo}, Dept #${d.deptNo}, Invoice #${d.invoiceNo || d.docNum}) and selecting [DONE] before signing.`
            );
          }
          return;
        }
        const nonOverageBoxes = (d.physicalBoxes || []).filter((b) => !b.overageFlagged);
        const scannedNonOver = nonOverageBoxes.filter((b) => b.scanned).length;
        if (scannedNonOver < nonOverageBoxes.length) {
          SoundSystem.playErrorBuzzer();
          showInvoiceAlertPopup(
            '[[ico:claim]] CARGO NOT FULLY SCANNED!',
            `Only ${scannedNonOver} of ${nonOverageBoxes.length} unflagged cases verified. Aim your scanner at the shipment and select [SCAN] (or key PLU + Qty) — or flag any excess cases under [OVERAGE].`
          );
          return;
        }
      }

      SoundSystem.playPenSign();
      if (invReceiverSig) {
        invReceiverSig.textContent = 'Receiver Signed';
        invReceiverSig.style.color = '#15803d';
      }
      btnSignInvoice.classList.add('signed');

      setTimeout(() => {
        closeInvoice();
        btnSignInvoice.classList.remove('signed');
        DeliverySystem.handleInvoiceSigned(d);
      }, 900);
    });

    function openSideDoor() {
      if (!sideRollupDoor.isOpen) {
        sideRollupDoor.isOpen = true;
        const remainingTravel = (1.0 - sideRollupDoor.currentProgress);
        const motorTime = Math.max(0.4, remainingTravel * SIDE_DOOR_DURATION);
        SoundSystem.playDoorMotor(motorTime);
      }
    }

    function closeSideDoor() {
      if (sideRollupDoor.isOpen) {
        sideRollupDoor.isOpen = false;
        const remainingTravel = sideRollupDoor.currentProgress;
        const motorTime = Math.max(0.4, remainingTravel * SIDE_DOOR_DURATION);
        SoundSystem.playDoorMotor(motorTime);
      }
    }


    // ==========================================
    // AUTONOMOUS VENDOR DELIVERY SYSTEM & STATE MACHINE
    // ==========================================
    // Uses global.getDeliveryTypeSvg (drawCartSymbol / drawFilledTruckSymbol / drawOpenTruckSymbol)

    const pendingDeliveriesPanel = document.getElementById('pending-deliveries-panel');
    const pendingDeliveriesList = document.getElementById('pending-deliveries-list');
    const pendingToggleBtn = document.getElementById('pending-toggle-btn');

    const pdRenderCache = {
      titleText: null,
      summaryText: null,
      summaryTone: null,
      summaryType: null,
      summaryDoor: null,
      alertActive: null,
      listHtml: null
    };

    function togglePendingDeliveriesPanel(forceCollapsed) {
      if (!pendingDeliveriesPanel || !pendingToggleBtn) return;
      const collapsed = (typeof forceCollapsed === 'boolean')
        ? forceCollapsed
        : !pendingDeliveriesPanel.classList.contains('collapsed');
      pendingDeliveriesPanel.classList.toggle('collapsed', collapsed);
      pendingToggleBtn.textContent = collapsed ? '▼' : '▲';
      if (!collapsed) {
        renderPendingDeliveriesPanel();
      }
      if (typeof forceCollapsed !== 'boolean') {
        SoundSystem.playButtonClick();
      }
    }

    if (pendingToggleBtn && pendingDeliveriesPanel) {
      pendingToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePendingDeliveriesPanel();
      });
      const pdHeader = pendingDeliveriesPanel.querySelector('.pd-header');
      if (pdHeader) {
        pdHeader.addEventListener('click', (e) => {
          if (e.target && e.target.closest && e.target.closest('#pending-toggle-btn')) return;
          togglePendingDeliveriesPanel();
        });
      }
    }

    function getDeliveryStageLabel(d, session) {
      const st = session ? session.state : '';
      if (st === 'SD_WALK_TO_SALES_FLOOR' || st === 'SD_STOCKING_SALES_FLOOR' || st === 'SD_WALK_TO_BIN_DROP' || st === 'SD_DROPPING_AT_BIN') {
        return 'STOCKING';
      }
      if (st === 'WALKING_TO_EXIT' || st === 'WAITING_EXIT' || st === 'LEAVING') {
        return 'WAIT TO LEAVE';
      }
      if (st === 'OUTSIDE_WAITING') {
        return 'AT DOOR';
      }
      if (d && d.type === 'warehouse') {
        if (st === 'ENTERING' || st === 'WAITING_CHECKIN') return 'CHECK IN';
        if (st === 'WAITING_SIGN') return 'SIGN BOL';
        return 'UNLOADING';
      }
      if (st === 'ENTERING' || st === 'WAITING_CHECKIN') {
        const receivingStarted = Boolean(
          d && (d._receivingStarted || d.casesScanned > 0 || d.tempChecked || d.receiptCreated)
        );
        return receivingStarted ? 'RECEIVING' : 'CHECK IN';
      }
      return 'RECEIVING';
    }

    function resolveDeliveryDoorTag(d, session, isActive) {
      if (session && session.doorKey) {
        return session.doorKey;
      }
      if (d && isActive) {
        if (d.type === 'sidedoor') return 'SD';
        if (d.dockBay) return 'D' + d.dockBay;
      }
      return '-';
    }

    function renderPendingDeliveriesPanel() {
      if (!pendingDeliveriesList) return;
      const snap = window.ShiftClock ? window.ShiftClock.getTimeSnapshot() : { hour: 6, minute: 0 };
      const nowMins = snap.hour * 60 + snap.minute;
      const activeDel = (typeof DeliverySystem !== 'undefined' && DeliverySystem) ? DeliverySystem.activeDelivery : null;
      const activeSt = (typeof DeliverySystem !== 'undefined' && DeliverySystem) ? DeliverySystem.state : 'IDLE';

      const sourceRows = (window.WarehouseTrucks && typeof window.WarehouseTrucks.getScheduleRows === 'function')
        ? window.WarehouseTrucks.getScheduleRows()
        : DELIVERY_MANIFEST;
      const titleTxtEl = pendingDeliveriesPanel ? pendingDeliveriesPanel.querySelector('.pd-title-txt') : null;
      const barSummaryEl = pendingDeliveriesPanel ? pendingDeliveriesPanel.querySelector('.pd-bar-summary') : null;
      const alertDotEl = pendingDeliveriesPanel ? pendingDeliveriesPanel.querySelector('.pd-alert-dot') : null;

      const allOpen = sourceRows.filter((d) => !d.completed && !d.refused);
      if (titleTxtEl) {
        const nextTitle = `PENDING DELIVERIES (${allOpen.length})`;
        if (pdRenderCache.titleText !== nextTitle) {
          pdRenderCache.titleText = nextTitle;
          titleTxtEl.textContent = nextTitle;
        }
      }

      const visible = allOpen
        .slice()
        .sort((a, b) => ((a.etaHour * 60 + a.etaMinute) - (b.etaHour * 60 + b.etaMinute)))
        .slice(0, 4);

      if (barSummaryEl || alertDotEl) {
        let lateCount = 0;
        let firstLate = null;
        let firstInsideActive = null;
        let firstAtDoor = null;
        let focusedActive = null;
        const focusedId = (typeof DeliverySystem !== 'undefined' && DeliverySystem) ? DeliverySystem.focusedDeliveryId : null;
        const getSess = (typeof DeliverySystem !== 'undefined' && DeliverySystem && typeof DeliverySystem.getSessionForDelivery === 'function')
          ? (id) => DeliverySystem.getSessionForDelivery(id)
          : () => null;

        allOpen.forEach((d) => {
          const etaMins = (d.etaHour || 6) * 60 + (d.etaMinute || 0);
          const session = getSess(d.id);
          const isWhActive = Boolean(d.type === 'warehouse' && (d.status === 'ARRIVED' || d.status === 'UNLOADING'));
          const isSessionActive = Boolean(session && session.state !== 'FINISHED');
          const isWaitingOutside = Boolean(session && session.state === 'OUTSIDE_WAITING');
          const isLate = (isWaitingOutside && nowMins > etaMins + 15) || (!isWhActive && !isSessionActive && nowMins > etaMins + 15);
          if (isLate) {
            lateCount++;
            if (!firstLate) firstLate = d;
          } else if (isWhActive || isSessionActive) {
            const item = { d: d, session: session };
            if (focusedId && d.id === focusedId && !isWaitingOutside) {
              focusedActive = item;
            }
            if (isWaitingOutside) {
              if (!firstAtDoor) firstAtDoor = item;
            } else if (!firstInsideActive) {
              firstInsideActive = item;
            }
          }
        });

        let exitSession = null;
        if (typeof DeliverySystem !== 'undefined' && DeliverySystem && Array.isArray(DeliverySystem.sessions)) {
          exitSession = DeliverySystem.sessions.find((s) =>
            s && s.delivery && (s.state === 'WAITING_EXIT' || s.state === 'WALKING_TO_EXIT' || s.state === 'LEAVING')
          ) || null;
        }
        const activeTop = focusedActive || firstInsideActive ||
          (exitSession ? { d: exitSession.delivery, session: exitSession } : null) ||
          firstAtDoor;

        if (barSummaryEl) {
          let summaryText = 'No pending deliveries';
          let summaryDelivery = null;
          let summaryTone = '';
          if (lateCount > 0 && firstLate) {
            summaryText = `${lateCount} LATE · ${firstLate.carrier || 'TRUCK'}`;
            summaryDelivery = firstLate;
            summaryTone = 'is-urgent';
          } else if (activeTop && activeTop.d) {
            const stageLabel = getDeliveryStageLabel(activeTop.d, activeTop.session);
            summaryText = `${stageLabel} · ${activeTop.d.carrier || 'DELIVERY'}`;
            summaryDelivery = activeTop.d;
            summaryTone = 'is-arrived';
          } else if (visible.length > 0) {
            const nxt = visible[0];
            const nxtEtaMins = ((nxt.etaHour || 6) * 60) + (nxt.etaMinute || 0);
            summaryText = `NEXT ${nxt.etaText || '6:00 AM'} · ${nxt.carrier || 'DELIVERY'}`;
            summaryDelivery = nxt;
            if ((nxtEtaMins - nowMins) <= 10) {
              summaryTone = 'is-due-soon';
            }
          }
          if (pdRenderCache.summaryTone !== summaryTone) {
            pdRenderCache.summaryTone = summaryTone;
            barSummaryEl.classList.remove('is-urgent', 'is-arrived', 'is-due-soon');
            if (summaryTone) barSummaryEl.classList.add(summaryTone);
          }
          const barIcoEl = barSummaryEl.querySelector('.pd-bar-ico');
          const barTxtEl = barSummaryEl.querySelector('.pd-bar-txt');
          const barDoorEl = barSummaryEl.querySelector('.pd-bar-door');
          const nextType = (summaryDelivery && summaryDelivery.type) ? String(summaryDelivery.type) : '';
          let nextDoor = '';
          if (summaryDelivery) {
            const sumSess = getSess(summaryDelivery.id);
            const sumWhActive = Boolean(summaryDelivery.type === 'warehouse' && (summaryDelivery.status === 'ARRIVED' || summaryDelivery.status === 'UNLOADING'));
            const sumSessActive = Boolean(sumSess && sumSess.state !== 'FINISHED');
            nextDoor = resolveDeliveryDoorTag(summaryDelivery, sumSess, sumWhActive || sumSessActive);
          }
          if (barIcoEl && barTxtEl) {
            if (pdRenderCache.summaryType !== nextType) {
              pdRenderCache.summaryType = nextType;
              if (nextType) {
                barIcoEl.dataset.delivType = nextType;
                barIcoEl.innerHTML = getDeliveryTypeSvg(nextType);
                barIcoEl.classList.add('active');
              } else {
                barIcoEl.dataset.delivType = '';
                barIcoEl.innerHTML = '';
                barIcoEl.classList.remove('active');
              }
            }
            if (pdRenderCache.summaryText !== summaryText) {
              pdRenderCache.summaryText = summaryText;
              barTxtEl.textContent = summaryText;
            }
            if (barDoorEl && pdRenderCache.summaryDoor !== nextDoor) {
              pdRenderCache.summaryDoor = nextDoor;
              barDoorEl.textContent = nextDoor;
              barDoorEl.classList.toggle('active', Boolean(nextDoor));
            }
          } else if (pdRenderCache.summaryText !== summaryText || pdRenderCache.summaryDoor !== nextDoor) {
            pdRenderCache.summaryText = summaryText;
            pdRenderCache.summaryDoor = nextDoor;
            barSummaryEl.textContent = nextDoor ? `${summaryText} · ${nextDoor}` : summaryText;
          }
        }
        if (alertDotEl) {
          const nextAlert = lateCount > 0;
          if (pdRenderCache.alertActive !== nextAlert) {
            pdRenderCache.alertActive = nextAlert;
            alertDotEl.classList.toggle('active', nextAlert);
          }
        }
      }

      if (pendingDeliveriesPanel && pendingDeliveriesPanel.classList.contains('collapsed')) {
        return;
      }

      const nextListHtml = !visible.length
        ? '<div class="pd-row" style="justify-content:center; color:#86efac;">No pending deliveries</div>'
        : visible.map((d) => {
          const etaMins = (d.etaHour || 6) * 60 + (d.etaMinute || 0);
          const session = (typeof DeliverySystem !== 'undefined' && DeliverySystem && typeof DeliverySystem.getSessionForDelivery === 'function')
            ? DeliverySystem.getSessionForDelivery(d.id)
            : null;
          const isWh = d.type === 'warehouse';
          const isWhActive = Boolean(isWh && (d.status === 'ARRIVED' || d.status === 'UNLOADING'));
          const isSessionActive = Boolean(session && session.state !== 'FINISHED');
          const isActive = isWhActive || isSessionActive;
          const isWaitingOutside = Boolean(session && session.state === 'OUTSIDE_WAITING');
          const diff = etaMins - nowMins;

          let rowClass = 'pd-row';
          if (isWaitingOutside && nowMins > etaMins + 15) {
            rowClass += ' overdue';
          } else if (isActive) {
            rowClass += ' arrived';
          } else if (nowMins > etaMins + 15) {
            rowClass += ' overdue';
          } else if (diff <= 10) {
            rowClass += ' due-soon';
          }

          const doorTag = resolveDeliveryDoorTag(d, session, isActive);

          let etaLabel = d.etaText || '6:00 AM';
          if (isWaitingOutside) {
            etaLabel = 'AT DOOR';
          } else if (isWhActive) {
            etaLabel = `${d.stagedCount || 0}/${d.totalPallets || 0}`;
          } else if (isSessionActive) {
            etaLabel = 'HERE';
          } else if (d.queuedAtGate || nowMins >= etaMins) {
            etaLabel = 'QUEUED';
          }

          return `<div class="${rowClass}" title="${d.driverName} — ${d.carrier} (${d.etaText || ''})">` +
            `<span class="pd-eta">${etaLabel}</span>` +
            `<span class="pd-icon">${getDeliveryTypeSvg(d.type)}</span>` +
            `<span class="pd-supplier">${d.carrier}</span>` +
            `<span class="pd-door">${doorTag}</span>` +
            `</div>`;
        }).join('');
      if (pdRenderCache.listHtml !== nextListHtml) {
        pdRenderCache.listHtml = nextListHtml;
        pendingDeliveriesList.innerHTML = nextListHtml;
      }
    }

    uiState.doorQueueModalOpen = false;
    const doorQueueModal = document.getElementById('door-queue-modal');
    const dqListEl = document.getElementById('dq-list');
    const dqSlotSummaryEl = document.getElementById('dq-slot-summary');
    const dqPriorityWarnEl = document.getElementById('dq-priority-warn');
    const dqCloseBtn = document.getElementById('dq-close-btn');
    const dqToggleAllBtn = document.getElementById('dq-toggle-all-btn');
    const dqLetAllBtn = document.getElementById('dq-let-all-btn');
    const dqLetSelectedBtn = document.getElementById('dq-let-selected-btn');

    const MAX_OUTSIDE_WAIT_PER_TYPE = 3;
    const INSIDE_SLOTS_BY_TYPE = {
      sidedoor: [0, 1, 2],
      warehouse: [3, 4, 5],
      vendor_truck: [6, 7, 8]
    };
    // Center-aligned rows extending backward (+X) inside the 2.4m Side Door sightline (z = 7.20..9.60)
    // Positioned at x >= 15.65 so hand carts (-1.05m -> x >= 14.60) stay well clear of the 13.20m door frame
    const OUTSIDE_WAIT_POSITIONS = [
      { x: 15.65, z: 8.40 }, // Spot 0: Row 1 Center (front-most click target; cart at x = 14.60)
      { x: 15.80, z: 7.45 }, // Spot 1: Row 1 North
      { x: 15.80, z: 9.35 }, // Spot 2: Row 1 South
      { x: 17.75, z: 8.40 }, // Spot 3: Row 2 Center
      { x: 17.90, z: 7.45 }, // Spot 4: Row 2 North
      { x: 17.90, z: 9.35 }, // Spot 5: Row 2 South
      { x: 19.85, z: 8.40 }, // Spot 6: Row 3 Center
      { x: 20.00, z: 7.45 }, // Spot 7: Row 3 North
      { x: 20.00, z: 9.35 }  // Spot 8: Row 3 South
    ];
    const INSIDE_CHECKIN_POSITIONS = [
      { x: 10.65, z: 8.55 },  // Spot 0 (SD #1 + cart)
      { x: 10.85, z: 10.45 }, // Spot 1 (SD #2 + cart)
      { x: 9.15, z: 10.45 },  // Spot 2 (SD #3 + cart)
      { x: 10.75, z: 7.45 },  // Spot 3 (WH #1 — clear of DESK_KEEPOUT maxZ 6.85 + 0.40m radius)
      { x: 9.65, z: 7.45 },   // Spot 4 (WH #2)
      { x: 8.55, z: 7.45 },   // Spot 5 (WH #3)
      { x: 9.45, z: 8.55 },   // Spot 6 (VT #1)
      { x: 8.25, z: 8.55 },   // Spot 7 (VT #2)
      { x: 8.25, z: 9.85 }    // Spot 8 (VT #3)
    ];

    let _queueSeqCounter = 1;

    const DeliverySystem = {
      sessions: [],
      merchandiserSessions: [],
      focusedDeliveryId: null,
      selectedWaitingIds: new Set(),

      get activeDelivery() {
        const s = this.getFocusedSession();
        return s ? s.delivery : null;
      },
      set activeDelivery(d) {
        this.focusedDeliveryId = d ? d.id : null;
      },
      get activeDriver() {
        const s = this.getFocusedSession();
        return s ? s.driver : null;
      },
      get activeCart() {
        const s = this.getFocusedSession();
        return s ? s.cart : null;
      },
      get state() {
        const s = this.getFocusedSession();
        if (s) return s.state;
        const allDone = DELIVERY_MANIFEST.length > 0 && DELIVERY_MANIFEST.every((d) => d.completed || d.refused);
        return allDone ? 'FINISHED' : 'WAITING_SCHEDULE';
      },

      getSessionForDelivery: function (deliveryId) {
        return this.sessions.find((s) => s.delivery && s.delivery.id === deliveryId) || null;
      },

      getSessionForDoor: function (doorKey) {
        return this.sessions.find((s) => s.doorKey === doorKey) || null;
      },

      getSessionForBay: function (bayId) {
        return this.getSessionForDoor('D' + bayId);
      },

      getWaitingOutsideSessions: function () {
        return this.sessions.filter((s) => s.state === 'OUTSIDE_WAITING');
      },

      getWaitingOutsideSessionsByType: function (deliveryType) {
        return this.sessions.filter((s) =>
          s.state === 'OUTSIDE_WAITING' && s.delivery && s.delivery.type === deliveryType
        );
      },

      canAcceptOutsideWaiting: function (deliveryType) {
        const typeKey = deliveryType || 'sidedoor';
        return this.getWaitingOutsideSessionsByType(typeKey).length < MAX_OUTSIDE_WAIT_PER_TYPE;
      },

      allocateOutsideSlot: function () {
        const waitingUsed = new Set(
          this.sessions
            .filter((s) => s.state === 'OUTSIDE_WAITING')
            .map((s) => Number(s.slotIdx))
        );
        for (let i = 0; i < OUTSIDE_WAIT_POSITIONS.length; i++) {
          if (!waitingUsed.has(i)) return i;
        }
        return 0;
      },

      allocateInsideSlot: function (deliveryType) {
        const typeKey = INSIDE_SLOTS_BY_TYPE[deliveryType] ? deliveryType : 'sidedoor';
        const pool = INSIDE_SLOTS_BY_TYPE[typeKey];
        const insideUsed = new Set(
          this.sessions
            .filter((s) => s.state !== 'OUTSIDE_WAITING' && s.state !== 'LEAVING')
            .map((s) => Number(s.insideSlotIdx !== undefined ? s.insideSlotIdx : s.slotIdx))
        );
        for (let i = 0; i < pool.length; i++) {
          if (!insideUsed.has(pool[i])) return pool[i];
        }
        return pool[0];
      },

      reflowOutsideWaitingQueue: function () {
        const waiting = this.getWaitingOutsideSessions()
          .slice()
          .sort((a, b) => ((Number(a.slotIdx) || 0) - (Number(b.slotIdx) || 0)) || ((Number(a.queueSeq) || 0) - (Number(b.queueSeq) || 0)));
        for (let idx = 0; idx < waiting.length; idx++) {
          const s = waiting[idx];
          const targetSlot = Math.min(OUTSIDE_WAIT_POSITIONS.length - 1, idx);
          if (Number(s.slotIdx) !== targetSlot) {
            s.slotIdx = targetSlot;
            const dest = OUTSIDE_WAIT_POSITIONS[targetSlot];
            if (dest) {
              s._waitTargetPos = { x: dest.x, z: dest.z };
            }
          } else {
            const dest = OUTSIDE_WAIT_POSITIONS[targetSlot];
            if (dest && s.driver && s.driver.mesh) {
              const dist = Math.hypot(dest.x - s.driver.mesh.position.x, dest.z - s.driver.mesh.position.z);
              if (dist > 0.12) {
                s._waitTargetPos = { x: dest.x, z: dest.z };
              }
            }
          }
        }
      },

      isSessionInSideDoorFrame: function (s) {
        if (!s || !s.driver || !s.driver.mesh) return false;
        const doorX = sideRollupDoor.worldX;
        const doorZ = sideRollupDoor.worldZ;
        const halfZ = (sideRollupDoor.width / 2) + 0.25;
        const dp = s.driver.mesh.position;
        if (Math.abs(dp.x - doorX) < 0.85 && Math.abs(dp.z - doorZ) < halfZ) {
          return true;
        }
        if (s.cart && s.cart.mesh) {
          const cp = s.cart.mesh.position;
          if (Math.abs(cp.x - doorX) < 1.0 && Math.abs(cp.z - doorZ) < halfZ) {
            return true;
          }
        }
        return false;
      },

      getMovingDoorSessions: function () {
        if (!sideRollupDoor.isOpen) return [];
        return this.sessions.filter((s) => this.isSessionInSideDoorFrame(s));
      },

      getWaitingExitSessions: function () {
        return this.sessions.filter((s) => s.state === 'WAITING_EXIT');
      },

      getInsideDeliveries: function () {
        return this.sessions
          .filter((s) => s.state !== 'OUTSIDE_WAITING' && s.state !== 'LEAVING' && s.delivery && !s.delivery.completed && !s.delivery.refused)
          .map((s) => s.delivery);
      },

      getFocusedSession: function () {
        if (this.focusedDeliveryId) {
          const found = this.getSessionForDelivery(this.focusedDeliveryId);
          if (found) return found;
        }
        return this.sessions.find((s) => !s.delivery.completed && !s.delivery.refused) || this.sessions[0] || null;
      },

      focusDelivery: function (deliveryId) {
        const s = this.getSessionForDelivery(deliveryId);
        if (!s) return null;
        const changed = this.focusedDeliveryId !== deliveryId;
        this.focusedDeliveryId = deliveryId;
        if (changed && window.DSDReceipts) {
          window.DSDReceipts.enrichDelivery(s.delivery);
          const scState = typeof window.DSDReceipts.exportState === 'function'
            ? (window.DSDReceipts.exportState().scanner || null)
            : null;
          const keepOpenScannerWork = Boolean(
            scState && (
              scState.activeReceiptNo ||
              ['scanning', 'list', 'totals', 'totals-edit', 'confirm-finalize', 'supply', 'supply-cart', 'supply-totals', 'supply-confirm', 'inventory', 'label-cases', 'damage', 'damage-cond', 'damage-disp', 'damage-ready'].includes(scState.screen)
            )
          );
          if (!s.delivery.receiptCreated && !s.delivery.isFinalized && !keepOpenScannerWork) {
            window.DSDReceipts.resetScannerSession(s.delivery);
          }
        }
        this.updateDeliveryHud();
        return s;
      },

      resolveFocusedDeliveryForPlayer: function () {
        if (uiState.hoveredPhysicalBox && uiState.hoveredBoxMesh && uiState.hoveredBoxMesh.userData && uiState.hoveredBoxMesh.userData.deliveryId) {
          const hoverSession = this.getSessionForDelivery(uiState.hoveredBoxMesh.userData.deliveryId);
          if (hoverSession) {
            if (this.focusedDeliveryId !== hoverSession.delivery.id) {
              this.focusDelivery(hoverSession.delivery.id);
            }
            return hoverSession.delivery;
          }
        }
        const inside = this.sessions.filter((s) =>
          s.state !== 'OUTSIDE_WAITING' && s.state !== 'LEAVING' && s.delivery && !s.delivery.completed && !s.delivery.refused
        );
        if (!inside.length) return this.activeDelivery;

        let best = null;
        let bestDist = Infinity;
        inside.forEach((s) => {
          let dMin = Infinity;
          if (s.cart && s.cart.mesh) {
            dMin = Math.min(dMin, Math.hypot(hooks.getPlayer().position.x - s.cart.mesh.position.x, hooks.getPlayer().position.z - s.cart.mesh.position.z));
          }
          if (s.driver && s.driver.mesh) {
            dMin = Math.min(dMin, Math.hypot(hooks.getPlayer().position.x - s.driver.mesh.position.x, hooks.getPlayer().position.z - s.driver.mesh.position.z));
          }
          pallets.forEach((p) => {
            if (p && p.data && (p.data.deliveryId === s.delivery.id || (s.delivery.dockBay && p.data.truck === s.delivery.dockBay))) {
              dMin = Math.min(dMin, Math.hypot(hooks.getPlayer().position.x - p.position.x, hooks.getPlayer().position.z - p.position.z));
            }
          });
          if (dMin < bestDist) {
            bestDist = dMin;
            best = s;
          }
        });

        if (best && bestDist < 6.5 && this.focusedDeliveryId !== best.delivery.id) {
          this.focusDelivery(best.delivery.id);
        }
        return best ? best.delivery : this.activeDelivery;
      },

      _arrivalTimeoutId: null,

      startShiftArrivals: function (delayMs) {
        if (this._arrivalTimeoutId) {
          clearTimeout(this._arrivalTimeoutId);
          this._arrivalTimeoutId = null;
        }
        const run = () => {
          this._arrivalTimeoutId = null;
          const snap = window.ShiftClock ? window.ShiftClock.getTimeSnapshot() : { hour: 6, minute: 0 };
          if (window.WarehouseTrucks && typeof window.WarehouseTrucks.tryArriveQueuedTrucks === 'function') {
            window.WarehouseTrucks.tryArriveQueuedTrucks(snap);
          }
          this.processArrivalQueues(snap);
          this.updateDeliveryHud();
        };
        if (delayMs && delayMs > 0) {
          this._arrivalTimeoutId = setTimeout(run, delayMs);
        } else {
          run();
        }
      },

      cancelPendingArrivals: function () {
        if (this._arrivalTimeoutId) {
          clearTimeout(this._arrivalTimeoutId);
          this._arrivalTimeoutId = null;
        }
      },

      init: function () {
        this.startShiftArrivals(1600);
      },

      clearAllSessions: function () {
        this.sessions.slice().forEach((s) => {
          if (s.driver) scene.remove(s.driver.mesh);
          if (s.cart) scene.remove(s.cart.mesh);
          if (s.creditTote) scene.remove(s.creditTote.mesh);
          if (s.vendorJack) scene.remove(s.vendorJack);
          setInteractibleAttached(s.interactible, false);
        });
        this.sessions = [];
        this.merchandiserSessions.slice().forEach((ms) => {
          if (ms.actor) scene.remove(ms.actor.mesh);
          if (ms.handJack) scene.remove(ms.handJack);
          if (ms.hitchedPallet && ms.hitchedPallet.data && ms.hitchedPallet.data.isTransitOverstock) {
            removePallet3D(ms.hitchedPallet);
          } else if (ms.hitchedPallet) {
            ms.hitchedPallet.isHitched = false;
          }
          setInteractibleAttached(ms.interactible, false);
        });
        this.merchandiserSessions = [];
        this.focusedDeliveryId = null;
        this.selectedWaitingIds.clear();
        closeDoorQueueModal();
      },

      getActiveActorDoorPositions: function () {
        const pts = [];
        const addLeadPoint = (mesh, leadDist) => {
          if (!mesh || !mesh.position) return;
          const yaw = (mesh.rotation && Number.isFinite(mesh.rotation.y)) ? mesh.rotation.y : 0;
          const dx = Math.sin(yaw) * leadDist;
          const dz = Math.cos(yaw) * leadDist;
          pts.push({ x: mesh.position.x, z: mesh.position.z });
          pts.push({ x: mesh.position.x + dx, z: mesh.position.z + dz });
        };
        (this.sessions || []).forEach((s) => {
          if (!s || s._hiddenInSalesFloor || !s.driver || !s.driver.mesh || s.driver.mesh.visible === false) return;
          addLeadPoint(s.driver.mesh, 1.05);
          if (s.cart && s.cart.mesh && s.cart.mesh.visible !== false) {
            pts.push({ x: s.cart.mesh.position.x, z: s.cart.mesh.position.z });
          }
        });
        (this.merchandiserSessions || []).forEach((ms) => {
          if (!ms || ms._hiddenInSalesFloor || !ms.actor || !ms.actor.mesh || ms.actor.mesh.visible === false) return;
          addLeadPoint(ms.actor.mesh, ms.hitchedPallet ? 1.75 : 1.15);
          if (ms.hitchedPallet && ms.hitchedPallet.mesh && ms.hitchedPallet.mesh.visible !== false) {
            pts.push({ x: ms.hitchedPallet.mesh.position.x, z: ms.hitchedPallet.mesh.position.z });
          }
        });
        return pts;
      },

      getMerchandiserInfo: function (ms) {
        return buildMerchandiserInfotipState(ms);
      },

      settlePendingOverstockOnShiftEnd: function () {
        // Settle any finalized side-door vendor still behind sales floor doors / walking to bins
        (this.sessions || []).forEach((s) => {
          if (!s || !s.delivery || s.delivery.type !== 'sidedoor' || s.delivery.refused) return;
          if (!s.delivery.completed && !s.delivery.isFinalized) return;
          if (Array.isArray(s._overstockStops) && s._overstockStopIdx < s._overstockStops.length) {
            for (let i = Math.max(0, Number(s._overstockStopIdx) || 0); i < s._overstockStops.length; i++) {
              const st = s._overstockStops[i];
              if (st && st.cases && st.cases.length && global.BackstockRacks && typeof global.BackstockRacks.dropOverstockCaseBatch === 'function') {
                global.BackstockRacks.dropOverstockCaseBatch(st.rackId, st.cases, s.delivery, { silentSound: true });
              }
            }
            s._overstockStopIdx = s._overstockStops.length;
          } else if (!s.delivery.backstockSpawned && global.BackstockRacks && typeof global.BackstockRacks.spawnOverstockFromDelivery === 'function') {
            global.BackstockRacks.spawnOverstockFromDelivery(s.delivery);
          }
        });

        // Settle any in-progress Merchandiser pallets on shift end
        (this.merchandiserSessions || []).slice().forEach((ms) => {
          if (!ms || !ms.delivery) return;
          const d = ms.delivery;
          if (Array.isArray(ms._overstockStops) && ms._overstockStopIdx < ms._overstockStops.length) {
            for (let i = Math.max(0, Number(ms._overstockStopIdx) || 0); i < ms._overstockStops.length; i++) {
              const st = ms._overstockStops[i];
              if (st && st.cases && st.cases.length && global.BackstockRacks && typeof global.BackstockRacks.dropOverstockCaseBatch === 'function') {
                global.BackstockRacks.dropOverstockCaseBatch(st.rackId, st.cases, d, { silentSound: true });
              }
            }
            ms._overstockStopIdx = ms._overstockStops.length;
          }
          const remainingPallets = pallets.filter((p) =>
            p && p.data && !p.data.isOverstockPallet &&
            (p.data.deliveryId ? p.data.deliveryId === d.id : (d.dockBay && p.data.truck === d.dockBay))
          );
          remainingPallets.forEach((p) => {
            if (ms.state === 'MERCH_STOCKING_FLOOR' && p === ms.hitchedPallet && ms._activePalletRolled) {
              removePallet3D(p);
              return;
            }
            const pCases = (p.data && Array.isArray(p.data.physicalBoxes) && p.data.physicalBoxes.length > 0)
              ? p.data.physicalBoxes
              : [];
            if (pCases.length > 0 && global.BackstockRacks && typeof global.BackstockRacks.planOverstockForCases === 'function') {
              const pl = global.BackstockRacks.planOverstockForCases(pCases, d);
              Object.keys(pl.specsByRack || {}).forEach((rk) => {
                global.BackstockRacks.dropOverstockCaseBatch(rk, pl.specsByRack[rk], d, { silentSound: true });
              });
            }
            removePallet3D(p);
          });
          d.backstockSpawned = true;
          this.despawnMerchandiser(ms, true);
        });
      },

      tryStartNextScheduledVendor: function (snap) {
        this.processArrivalQueues(snap);
      },

      processArrivalQueues: function (snap) {
        const s = snap || (window.ShiftClock ? window.ShiftClock.getTimeSnapshot() : { hour: 6, minute: 0 });
        const nowMins = s.hour * 60 + s.minute;

        DELIVERY_MANIFEST.forEach((d) => {
          if (!d || d.completed || d.refused || d.arrived) return;
          if (this.getSessionForDelivery(d.id)) return;
          const etaMins = (d.etaHour || 6) * 60 + (d.etaMinute || 0);
          if (nowMins < etaMins) return;
          this.arriveDeliveryNow(d);
        });
        this.updateDeliveryHud();
      },

      arriveDeliveryNow: function (d) {
        if (!d || d.completed || d.refused || d.arrived) return false;
        if (this.getSessionForDelivery(d.id)) return false;

        if (d.type === 'sidedoor') {
          if (!this.canAcceptOutsideWaiting('sidedoor')) {
            d.queuedAtGate = true;
            return false;
          }
          return Boolean(this.enqueueArrivedDelivery(d, 'SD'));
        }
        if (d.type === 'vendor_truck') {
          if (!this.canAcceptOutsideWaiting('vendor_truck')) {
            d.queuedAtGate = true;
            return false;
          }
          const bay = (window.WarehouseTrucks && typeof window.WarehouseTrucks.assignBayOnArrival === 'function')
            ? window.WarehouseTrucks.assignBayOnArrival(d)
            : null;
          if (!bay || this.getSessionForDoor('D' + bay)) {
            d.queuedAtGate = true;
            return false;
          }
          if (window.WarehouseTrucks) {
            window.WarehouseTrucks.ensureBayTrailerAndPalletsForVendorTruck(d);
          }
          bindDeliveryBoxesToBayPallets(d);
          return Boolean(this.enqueueArrivedDelivery(d, 'D' + bay));
        }
        return false;
      },

      forceArriveDelivery: function (deliveryOrId) {
        const d = typeof deliveryOrId === 'string'
          ? (DELIVERY_MANIFEST.find((item) => item && item.id === deliveryOrId) ||
            ((window.WarehouseTrucks && typeof window.WarehouseTrucks.getScheduleRows === 'function')
              ? window.WarehouseTrucks.getScheduleRows().find((item) => item && item.id === deliveryOrId)
              : null))
          : deliveryOrId;
        if (!d) return false;
        if (d.type === 'warehouse') {
          if (window.WarehouseTrucks && typeof window.WarehouseTrucks.tryArriveQueuedTrucks === 'function') {
            const snap = { hour: d.etaHour || 6, minute: d.etaMinute || 0, totalMinutes: d.etaTotalMins || 360 };
            window.WarehouseTrucks.tryArriveQueuedTrucks(snap);
            this.updateDeliveryHud();
            return Boolean(d.arrived || d.status !== 'SCHEDULED');
          }
          return false;
        }
        const ok = this.arriveDeliveryNow(d);
        this.updateDeliveryHud();
        return ok;
      },

      enqueueArrivedDelivery: function (d, doorKey) {
        if (!d || !doorKey || this.getSessionForDelivery(d.id)) return null;
        if (doorKey !== 'SD' && this.getSessionForDoor(doorKey)) return null;
        if (!this.canAcceptOutsideWaiting(d.type)) return null;

        d.arrived = true;
        d.queuedAtGate = false;
        if (window.DSDReceipts) {
          window.DSDReceipts.enrichDelivery(d);
        }
        if (d.type === 'warehouse') {
          d.dialogueGreeting = `${d.driverName} from Apex Logistics (#${(d.invoiceNo || '400').slice(-3)}) docked at Bay ${d.dockBay} (${d.totalPallets} pallets). May I come in to check in?`;
        }

        const slotIdx = this.allocateOutsideSlot();
        const spawnCoord = OUTSIDE_WAIT_POSITIONS[slotIdx] || OUTSIDE_WAIT_POSITIONS[0];
        const spawnPos = new THREE.Vector3(spawnCoord.x, 0, spawnCoord.z);
        const spawnYaw = -Math.PI / 2;

        const driverObj = createHumanoidDriver3D({
          variant: d.type,
          name: d.driverName,
          gender: d.driverGender,
          initialPos: spawnPos,
          initialYaw: spawnYaw
        });

        const session = {
          delivery: d,
          doorKey: doorKey,
          slotIdx: slotIdx,
          insideSlotIdx: undefined,
          queueSeq: _queueSeqCounter++,
          _waitTargetPos: null,
          driver: driverObj,
          cart: null,
          creditTote: null,
          vendorJack: null,
          interactible: null,
          state: 'OUTSIDE_WAITING',
          waypoints: [],
          currentWaypointIdx: 0,
          vendorHasJack: false,
          vendorHitchedPallet: null,
          vendorDroppedCount: 0
        };

        session.interactible = {
          id: `driver_${d.id}`,
          type: 'driver',
          name: d.driverName,
          session: session,
          target: driverObj,
          mesh: driverObj.hitbox,
          get boxCenter() {
            return new THREE.Vector3(driverObj.mesh.position.x, 0.95, driverObj.mesh.position.z);
          },
          boxSize: new THREE.Vector3(1.1, 1.9, 1.1),
          getPrompt: () => {
            if (session.state === 'OUTSIDE_WAITING') {
              const wCount = DeliverySystem.getWaitingOutsideSessions().length;
              return wCount > 1
                ? `[E] Speak with ${d.driverName} (${doorKey}) — View ${wCount} Waiting Outside`
                : `[E] Speak with ${d.driverName} (${doorKey} · ${d.carrier}) — May I Come In?`;
            }
            if (session.state === 'WAITING_CHECKIN') {
              return d.type === 'warehouse'
                ? `[E] Check In Warehouse Driver (${d.driverName} · Bay ${d.dockBay})`
                : `[E] Review Invoice / Check In with ${d.driverName} (${doorKey} · ${d.carrier})`;
            }
            if (session.state === 'MOVING_TO_DOCK_STAND') {
              return `${d.driverName} is heading to Dock ${d.dockBay}`;
            }
            if (session.state === 'AWAITING_PLAYER_UNLOAD') {
              return `[E] Check Status with ${d.driverName} (Bay ${d.dockBay})`;
            }
            if (session.state === 'VENDOR_WAIT_DOOR_OPEN') {
              return `${d.driverName} waiting for Dock ${d.dockBay} door to open`;
            }
            if (session.state === 'WAREHOUSE_RETURNING_FOR_SIGN' || session.state === 'WAITING_SIGN') {
              return d.type === 'warehouse'
                ? `[E] Sign Bill of Lading (${d.driverName} · Bay ${d.dockBay})`
                : `[E] Review & Sign Receipt (${d.carrier})`;
            }
            if (session.state === 'SD_WALK_TO_SALES_FLOOR' || session.state === 'SD_STOCKING_SALES_FLOOR') {
              return `${d.driverName} stocking sales floor (${d.carrier})`;
            }
            if (session.state === 'SD_WALK_TO_BIN_DROP' || session.state === 'SD_DROPPING_AT_BIN') {
              return `${d.driverName} dropping overstock at backstock bin`;
            }
            if (session.state === 'WALKING_TO_EXIT' || session.state === 'WAITING_EXIT') {
              if (window.DSDReceipts && !window.DSDReceipts.areAllRequiredReceiptsHanded(d)) {
                const info = window.DSDReceipts.getPendingReceiptHandoffInfo(d);
                if (info.heldMatchingCount > 0) {
                  return `[E] Hand Printed Receipt(s) to ${d.driverName}`;
                }
                return `[E] ${d.driverName} needs Printed Receipt (${info.missing.map((rn) => '#' + rn).join(', ')})`;
              }
              return `${d.driverName} waiting to exit — Open Side Door [E]`;
            }
            return `[E] Speak with ${d.driverName}`;
          },
          interact: () => {
            DeliverySystem.interactWithSession(session);
          }
        };
        interactibles.push(session.interactible);
        driverObj.hitbox.userData.interactible = session.interactible;

        if (d.type === 'sidedoor') {
          const cartPos = new THREE.Vector3(spawnPos.x + Math.sin(spawnYaw) * 1.05, 0, spawnPos.z + Math.cos(spawnYaw) * 1.05);
          session.cart = createHandCart3D(cartPos, spawnYaw + Math.PI, d);
          syncDeliveryBoxesVisuals(d);
        } else if (d.dockBay) {
          bindDeliveryBoxesToBayPallets(d);
          if (d.type === 'vendor_truck') {
            const dock = dockDoors.find((dd) => dd.id === d.dockBay);
            const bayX = dock ? dock.worldX : 7.20;
            const ownJack = createElectricJackWorld();
            if (typeof ownJack.setOperatingMode === 'function') ownJack.setOperatingMode(false);
            if (typeof ownJack.setLifted === 'function') ownJack.setLifted(false);
            // Stowed inside trailer rear (battery facing door, forks pointing deeper inside, clear of door at z = -0.45)
            ownJack.position.set(bayX, 0, -1.60);
            ownJack.rotation.y = 0;
            scene.add(ownJack);
            session.vendorJack = ownJack;
          }
        }

        this.sessions.push(session);
        if (!this.focusedDeliveryId) {
          this.focusedDeliveryId = d.id;
        }

        SoundSystem.playSideDoorChime();
        if (d.type !== 'warehouse') {
          hooks.showNotification(`[[ico:bell]] ${doorKey} Arrival: ${d.driverName} (${d.carrier}) is waiting outside the Side Door.`, 'low');
        }
        this.updateDeliveryHud();
        return session;
      },

      updateDeliveryHud: function () {
        if (deliveryHudTitle) {
          const waitingCount = this.getWaitingOutsideSessions().length;
          const insideCount = this.getInsideDeliveries().length;
          const cur = this.getFocusedSession();

          if (waitingCount > 0 && insideCount === 0) {
            deliveryHudTitle.textContent = waitingCount === 1
              ? `${this.getWaitingOutsideSessions()[0].doorKey} Waiting at Side Door`
              : `${waitingCount} Drivers/Vendors Waiting Outside SD`;
          } else if (cur && cur.delivery) {
            const d = cur.delivery;
            let statusLabel = d.carrier;
            if (cur.state === 'OUTSIDE_WAITING') statusLabel = `${cur.doorKey} Waiting Outside`;
            else if (cur.state === 'ENTERING') statusLabel = `Entering (${cur.doorKey})`;
            else if (cur.state === 'WAITING_CHECKIN') {
              statusLabel = d.type === 'vendor_truck'
                ? `Waiting at Dock ${d.dockBay} (${cur.doorKey})`
                : `At Side Door (${cur.doorKey})`;
            }
            else if (cur.state === 'MOVING_TO_DOCK_STAND') statusLabel = `Walking to Dock ${d.dockBay}`;
            else if (cur.state === 'AWAITING_PLAYER_UNLOAD') statusLabel = `Unload Dock ${d.dockBay} with Walkie`;
            else if (cur.state === 'VENDOR_WAIT_DOOR_OPEN') statusLabel = `Open Dock ${d.dockBay} for Driver`;
            else if (cur.state === 'WAREHOUSE_RETURNING_FOR_SIGN') statusLabel = `Returning for BOL Sign`;
            else if (cur.state.startsWith('VENDOR_')) statusLabel = `Vendor Unloading Bay ${d.dockBay}`;
            else if (cur.state === 'WAITING_SIGN') statusLabel = `Ready to Sign (${cur.doorKey})`;
            else if (cur.state === 'WALKING_TO_EXIT' || cur.state === 'WAITING_EXIT') statusLabel = 'Waiting by Side Door to Exit';
            else if (cur.state === 'LEAVING') statusLabel = 'Exiting';
            const extra = this.sessions.length > 1 ? ` [+${this.sessions.length - 1} active]` : '';
            deliveryHudTitle.textContent = `${d.driverName}: ${statusLabel}${extra}`;
          } else {
            const pendingCount = DELIVERY_MANIFEST.filter((d) => !d.completed && !d.refused).length;
            deliveryHudTitle.textContent = pendingCount > 0 ? `${pendingCount} Delivery Queued / Scheduled` : 'All DSD Vendors Complete';
          }
        }
        renderPendingDeliveriesPanel();
      },

      startWalkingIn: function (session, skipReflow) {
        if (!session || session.state !== 'OUTSIDE_WAITING') return;
        const d = session.delivery;
        const insideSlot = this.allocateInsideSlot(d ? d.type : 'sidedoor');
        session.insideSlotIdx = insideSlot;
        session._waitTargetPos = null;
        const targetSpot = (d && d.type === 'vendor_truck' && d.dockBay && VENDOR_DRIVER_STANDS[d.dockBay])
          ? VENDOR_DRIVER_STANDS[d.dockBay]
          : (INSIDE_CHECKIN_POSITIONS[insideSlot] || INSIDE_CHECKIN_POSITIONS[0]);
        session.state = 'ENTERING';
        const curPos = (session.driver && session.driver.mesh) ? session.driver.mesh.position : { x: 14.95, z: 8.4 };
        const rawPts = [];
        if (Number(curPos.x) > 13.4) {
          rawPts.push(new THREE.Vector3(14.3, 0, 8.4));
        }
        rawPts.push(
          new THREE.Vector3(12.2, 0, 8.4),
          new THREE.Vector3(targetSpot.x, 0, targetSpot.z)
        );
        session.waypoints = buildDeskSafeWaypoints(curPos, rawPts);
        session.currentWaypointIdx = 0;
        if (!skipReflow) {
          this.reflowOutsideWaitingQueue();
        }
        this.focusDelivery(d.id);
        this.updateDeliveryHud();
      },

      letSelectedIn: function (deliveryIds) {
        const ids = Array.isArray(deliveryIds) ? deliveryIds : [];
        const targets = this.getWaitingOutsideSessions().filter((s) => ids.indexOf(s.delivery.id) !== -1);
        if (!targets.length) return;
        openSideDoor();
        targets.forEach((s) => this.startWalkingIn(s, true));
        this.reflowOutsideWaitingQueue();
      },

      interactWithSession: function (session) {
        if (!session || !session.delivery) return;
        const d = session.delivery;

        if (session.state === 'OUTSIDE_WAITING') {
          openDoorQueueModal(session);
          return;
        }

        this.focusDelivery(d.id);

        if (session.state === 'WAITING_CHECKIN') {
          if (d.type !== 'warehouse' && window.WarehouseTrucks) {
            window.WarehouseTrucks.checkPriorityViolation(d);
          }
          if (d.type === 'sidedoor') {
            openInvoice(d);
          } else if (d.type === 'warehouse') {
            hooks.showNotification(`[[ico:clipboard]] Checked in ${d.driverName}. Open Bay ${d.dockBay} dock door so trailer opens!`, 'low');
            SoundSystem.playPaperRustle();
            session.state = 'MOVING_TO_DOCK_STAND';
            const stand = WAREHOUSE_DRIVER_STANDS[d.dockBay] || WAREHOUSE_DRIVER_STANDS[2];
            session.waypoints = buildDeskSafeWaypoints(
              session.driver && session.driver.mesh ? session.driver.mesh.position : null,
              [new THREE.Vector3(stand.x, 0, stand.z)]
            );
            session.currentWaypointIdx = 0;
            this.updateDeliveryHud();
          } else if (d.type === 'vendor_truck') {
            const bay = d.dockBay || 3;
            SoundSystem.playPaperRustle();
            hooks.showNotification(`[[ico:clipboard]] Checked in ${d.driverName}. Open Bay ${bay} dock door so vendor can open trailer & unload!`, 'low');
            this.startVendorUnload(session);
          }
        } else if (session.state === 'AWAITING_PLAYER_UNLOAD') {
          const bay = d.dockBay || 2;
          const bayPallets = pallets.filter((p) =>
            p.data && (p.data.deliveryId ? p.data.deliveryId === d.id : p.data.truck === bay)
          );
          const correctStaged = bayPallets.filter((p) => p.data.status === 'STAGED_CORRECT').length;
          if (correctStaged >= bayPallets.length) {
            openWarehouseBol(d);
          } else {
            hooks.showNotification(`[[ico:claim]] Bay ${bay} warehouse unload incomplete: ${correctStaged}/${bayPallets.length} pallets staged into zones.`, 'high');
          }
        } else if (session.state === 'WAITING_SIGN' || session.state === 'WAREHOUSE_RETURNING_FOR_SIGN') {
          if (d.type === 'warehouse') {
            openWarehouseBol(d);
          } else {
            openInvoice(d);
          }
        } else if (session.state === 'WAITING_EXIT' || session.state === 'WALKING_TO_EXIT') {
          if (window.DSDReceipts && !window.DSDReceipts.areAllRequiredReceiptsHanded(d)) {
            if (document.exitPointerLock) document.exitPointerLock();
            window.DSDReceipts.openHandReceiptDialog(d, {
              onComplete: (res) => {
                this.updateDeliveryHud();
                if (res && res.complete) {
                  if (session.state === 'WAITING_EXIT' && sideRollupDoor.isOpen && sideRollupDoor.currentProgress >= 0.65) {
                    hooks.showNotification(`[[ico:document]] Handed printed receipt(s) to ${d.driverName} — exiting Side Door!`, 'status');
                  } else {
                    session._exitNoticeKey = 'ready_door';
                    hooks.showNotification(`[[ico:document]] Handed printed receipt(s) to ${d.driverName} — open the Side Door to let them out.`, 'status');
                  }
                } else if (res && res.missing && res.missing.length > 0) {
                  session._exitNoticeKey = 'needs_receipts';
                  hooks.showNotification(`[[ico:claim]] ${d.driverName} still needs printed receipt(s): ${res.missing.map((rn) => '#' + rn).join(', ')}.`, 'high');
                }
              }
            });
          } else {
            SoundSystem.playButtonClick();
            hooks.showNotification(`[[ico:chat]] ${d.driverName}: "Ready to head out — open the Side Door when you can!"`, 'status');
          }
        }
      },

      interactWithDriver: function () {
        const s = this.getFocusedSession();
        if (s) this.interactWithSession(s);
      },

      spawnCreditToteIfNeeded: function (session) {
        if (!session || !session.delivery || session.creditTote) return;
        const d = session.delivery;
        if (d.type === 'vendor_truck' && session.state !== 'WAITING_SIGN') return;
        if (window.DSDReceipts) window.DSDReceipts.enrichDelivery(d);
        if (!Array.isArray(d.creditBoxes) || d.creditBoxes.length === 0) return;
        if (typeof createCreditTote3D !== 'function') return;

        let totePos;
        if (d.type === 'sidedoor' && session.cart && session.cart.mesh) {
          totePos = new THREE.Vector3(session.cart.mesh.position.x, 0, session.cart.mesh.position.z + 0.88);
        } else if (d.type === 'vendor_truck') {
          const finalStand = (session.driver && session.driver.mesh)
            ? session.driver.mesh.position
            : getVendorPostStand(d.dockBay, session);
          totePos = new THREE.Vector3(Math.min(10.5, finalStand.x + 0.72), 0, Math.max(2.2, finalStand.z - 0.10));
        } else {
          const iSlot = (session.insideSlotIdx !== undefined) ? session.insideSlotIdx : (session.slotIdx || 0);
          const stand = INSIDE_CHECKIN_POSITIONS[iSlot] || INSIDE_CHECKIN_POSITIONS[0];
          const zOff = (iSlot === 2 || iSlot === 4) ? -0.62 : 0.62;
          totePos = new THREE.Vector3(stand.x - 0.55, 0, stand.z + zOff);
        }
        session.creditTote = createCreditTote3D(totePos, d);
        syncDeliveryBoxesVisuals(d);
      },

      removeCreditTote: function (session) {
        if (session && session.creditTote) {
          if (session.creditTote.mesh) scene.remove(session.creditTote.mesh);
          session.creditTote = null;
        }
        if (session && session.delivery && Array.isArray(session.delivery.creditBoxes)) {
          session.delivery.creditBoxes.forEach((cb) => {
            if (cb) cb.mesh = null;
          });
        }
      },

      removeVendorJack: function (session) {
        if (session && session.vendorJack) {
          scene.remove(session.vendorJack);
          session.vendorJack = null;
          session.vendorHasJack = false;
          if (session.driver && typeof session.driver.setOperatingJack === 'function') {
            session.driver.setOperatingJack(false);
          }
        }
      },

      handleInvoiceSigned: function (targetDelivery) {
        const d = targetDelivery || this.activeDelivery;
        if (!d) return;
        const session = this.getSessionForDelivery(d.id);
        if (uiState.overageDeliveryId === d.id) {
          uiState.overageDeliveryId = null;
          const pillEl = document.getElementById('overage-mode-pill');
          if (pillEl) pillEl.style.display = 'none';
        }
        if (window.DSDReceipts) window.DSDReceipts.resetScannerSession(null);

        if (d.type === 'sidedoor') {
          d.completed = true;
          d.isFinalized = true;
          syncDeliveryBoxesVisuals(d);
          if (window.ShiftStats) window.ShiftStats.increment('vendorsProcessed', 1);
          const audit = (window.DSDReceipts && typeof window.DSDReceipts.auditCompletedDelivery === 'function')
            ? window.DSDReceipts.auditCompletedDelivery(d)
            : { ok: true, errors: [] };
          if (!audit.ok) {
            SoundSystem.playErrorBuzzer();
            const pts = audit.penaltyTotal || 100;
            hooks.showNotification(`[[ico:claim]] ${d.carrier} Completed WITH PENALTY (-${pts} pts): ${audit.errors.join(' · ')}`, 5500);
          } else {
            SoundSystem.playSuccessChime();
            hooks.showNotification(`[[ico:checkCircle]] Side Door Delivery Accepted: ${d.carrier} (Receipt #${d.receiptNumber || 'DSD'})`);
          }
          if (session) this.startSideDoorSalesFloorRun(session);
        } else if (d.type === 'warehouse') {
          if (window.WarehouseTrucks && typeof window.WarehouseTrucks.finalizeWarehouseTruck === 'function') {
            window.WarehouseTrucks.finalizeWarehouseTruck(d);
          } else {
            d.completed = true;
            d.isFinalized = true;
            if (window.ShiftStats) window.ShiftStats.increment('warehouseTrucksProcessed', 1);
            SoundSystem.playSuccessChime();
          }
          if (session) this.startDriverExit(session);
        } else if (d.type === 'vendor_truck') {
          d.completed = true;
          d.isFinalized = true;
          syncDeliveryBoxesVisuals(d);
          this.removeVendorJack(session);
          if (window.ShiftStats) window.ShiftStats.increment('trucksProcessed', 1);
          const audit = (window.DSDReceipts && typeof window.DSDReceipts.auditCompletedDelivery === 'function')
            ? window.DSDReceipts.auditCompletedDelivery(d)
            : { ok: true, errors: [] };
          if (window.WarehouseTrucks && d.dockBay) window.WarehouseTrucks.clearVendorBayTrailer(d.dockBay);
          if (!audit.ok) {
            SoundSystem.playErrorBuzzer();
            const pts = audit.penaltyTotal || 100;
            hooks.showNotification(`[[ico:claim]] ${d.carrier} Signed WITH PENALTY (-${pts} pts): ${audit.errors.join(' · ')}`, 5500);
          } else {
            SoundSystem.playSuccessChime();
            hooks.showNotification(`[[ico:checkCircle]] Receipt Signed & Verified: ${d.carrier} (Receipt #${d.receiptNumber || 'DSD'})`);
          }
          stripOverageBoxesFromTruckPallets(d);
          syncDeliveryBoxesVisuals(d);
          this.spawnMerchandiserForDelivery(d);
          if (session) this.startDriverExit(session);
        }
        if (window.DSDGame) window.DSDGame.updateHud();
        this.updateDeliveryHud();
      },

      handleDeliveryRefused: function (d) {
        if (!d) return;
        const session = this.getSessionForDelivery(d.id);
        d.refused = true;
        d.isFinalized = true;
        syncDeliveryBoxesVisuals(d);
        if (d.type === 'vendor_truck' && window.WarehouseTrucks && d.dockBay) {
          this.removeVendorJack(session);
          if (typeof window.WarehouseTrucks.clearDeliveryPallets === 'function') {
            window.WarehouseTrucks.clearDeliveryPallets(d.id);
          }
          window.WarehouseTrucks.clearVendorBayTrailer(d.dockBay);
        }
        if (window.DSDGame) window.DSDGame.updateHud();
        this.updateDeliveryHud();
        if (!session) return;
        if (d.type === 'sidedoor') {
          this.startSideDoorExit(session);
        } else {
          this.startDriverExit(session);
        }
      },

      onWarehouseUnloaded: function (truck) {
        if (!truck) return;
        const session = this.getSessionForDelivery(truck.id);
        if (!session || session.state === 'LEAVING' || session.state === 'WAITING_SIGN') return;
        const iSlot = (session.insideSlotIdx !== undefined) ? session.insideSlotIdx : (session.slotIdx || 3);
        const standSpot = INSIDE_CHECKIN_POSITIONS[iSlot] || INSIDE_CHECKIN_POSITIONS[3];
        session.state = 'WAREHOUSE_RETURNING_FOR_SIGN';
        session.waypoints = buildDeskSafeWaypoints(
          session.driver && session.driver.mesh ? session.driver.mesh.position : null,
          [new THREE.Vector3(standSpot.x, 0, standSpot.z)]
        );
        session.currentWaypointIdx = 0;
        this.updateDeliveryHud();
      },

      onWarehouseCompleted: function (truck) {
        if (!truck) return;
        const session = this.getSessionForDelivery(truck.id);
        if (session && !['LEAVING', 'WALKING_TO_EXIT', 'WAITING_EXIT'].includes(session.state)) {
          this.startDriverExit(session);
        } else {
          this.processArrivalQueues();
          if (window.WarehouseTrucks) window.WarehouseTrucks.tryArriveQueuedTrucks();
        }
      },

      syncCartToDriverHands: function (session) {
        if (!session || !session.cart || !session.cart.mesh || !session.driver || !session.driver.mesh) return;
        const p = session.driver.mesh.position;
        const cyaw = session.driver.mesh.rotation.y;
        session.cart.mesh.position.set(
          p.x + Math.sin(cyaw) * 1.05,
          0,
          p.z + Math.cos(cyaw) * 1.05
        );
        session.cart.mesh.rotation.y = cyaw + Math.PI;
      },

      beginPendingExit: function (session) {
        if (!session) return;
        session._exitNoticeKey = null;
        const d = session.delivery;
        const receiptsReady = !d || !window.DSDReceipts || window.DSDReceipts.areAllRequiredReceiptsHanded(d);
        const curPos = session.driver && session.driver.mesh ? session.driver.mesh.position : null;
        if (sideRollupDoor.isOpen && sideRollupDoor.currentProgress >= 0.65 && receiptsReady) {
          session.state = 'LEAVING';
          session.waypoints = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(12.2, 0, 8.4));
          session.waypoints.push(new THREE.Vector3(14.3, 0, 8.4));
          session.currentWaypointIdx = 0;
        } else {
          const zSlot = (((session.insideSlotIdx !== undefined ? session.insideSlotIdx : session.slotIdx) || 0) % 3 - 1) * 0.50;
          const exitWaitX = session.cart ? 10.95 : 11.65;
          session.state = 'WALKING_TO_EXIT';
          session.waypoints = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(exitWaitX, 0, 8.4 + zSlot));
          session.currentWaypointIdx = 0;
        }
        this.updateDeliveryHud();
      },

      startSideDoorSalesFloorRun: function (session) {
        if (!session || !session.delivery) return;
        const d = session.delivery;
        this.removeCreditTote(session);
        const curPos = session.driver && session.driver.mesh ? session.driver.mesh.position : new THREE.Vector3(10.65, 0, 8.55);
        session.state = 'SD_WALK_TO_SALES_FLOOR';
        session._hiddenInSalesFloor = false;
        session._overstockStops = [];
        session._overstockStopIdx = 0;
        session._keptOverageSpecs = collectKeptOverageBoxSpecs(d);
        session._totalOverstockDropped = 0;
        session._droppedRacks = [];
        session.waypoints = buildDeskSafeWaypoints(curPos, [
          new THREE.Vector3(SF_DOOR.approachX, 0, SF_DOOR.z),
          new THREE.Vector3(SF_DOOR.stopX, 0, SF_DOOR.z)
        ]);
        session.currentWaypointIdx = 0;
        hooks.showNotification(`[[ico:door]] ${d.driverName} (${d.carrier}) heading to sales floor to stock.`, 'status');
        this.updateDeliveryHud();
      },

      startSideDoorExit: function (session) {
        if (!session) return;
        if (session.cart && typeof session.cart.rebuildCargo === 'function') {
          session.cart.rebuildCargo([]);
        } else if (session.cart && session.cart.cargoGroup) {
          session.cart.mesh.remove(session.cart.cargoGroup);
          session.cart.cargoGroup = null;
          session.cart.boxes.length = 0;
        }
        this.removeCreditTote(session);
        this.beginPendingExit(session);
      },

      spawnMerchandiserForDelivery: function (d) {
        if (!d || d.type !== 'vendor_truck' || d.refused) return null;
        if (this.merchandiserSessions.some((ms) => ms && ms.delivery && ms.delivery.id === d.id)) {
          return null;
        }
        const stagedPallets = pallets.filter((p) =>
          p && p.data && !p.data.isOverstockPallet &&
          (p.data.deliveryId ? p.data.deliveryId === d.id : (d.dockBay && p.data.truck === d.dockBay))
        );
        if (!stagedPallets.length) return null;

        d._handledByMerchandiser = true;
        const ident = getFallbackMerchandiserIdentity(d.id);
        const startPos = new THREE.Vector3(SF_DOOR.reenterX, 0, SF_DOOR.z);
        const actor = createHumanoidDriver3D({
          variant: 'merchandiser',
          name: ident.name,
          gender: ident.gender,
          initialPos: startPos,
          initialYaw: Math.PI / 2
        });
        const handJack = typeof createManualHandJack3D === 'function'
          ? createManualHandJack3D()
          : (typeof createElectricJackWorld === 'function' ? createElectricJackWorld() : null);
        if (handJack) {
          if (typeof handJack.setOperatingMode === 'function') handJack.setOperatingMode(true);
          if (typeof handJack.setLifted === 'function') handJack.setLifted(false);
          if (!handJack.parent) scene.add(handJack);
          handJack.position.set(startPos.x + MERCH_JACK_DIST, 0, startPos.z);
          handJack.rotation.y = Math.PI / 2 + Math.PI;
        }
        if (actor && typeof actor.setOperatingJack === 'function') {
          actor.setOperatingJack(true);
        }

        const ms = {
          id: `merch_${d.id}`,
          delivery: d,
          name: ident.name,
          gender: ident.gender,
          actor: actor,
          handJack: handJack,
          interactible: null,
          state: 'MERCH_WALK_TO_PALLET',
          waypoints: [],
          currentWaypointIdx: 0,
          targetPallet: null,
          hitchedPallet: null,
          _hiddenInSalesFloor: false,
          _stockTimer: 0,
          _dropPauseTimer: 0,
          _overstockStops: [],
          _overstockStopIdx: 0,
          _totalOverstockDropped: 0,
          _droppedRacks: [],
          _avoidBias: 1,
          _blockedElapsed: 0,
          _noProgressElapsed: 0,
          _stallFlipped: false,
          _activeDropRackId: null
        };

        ms.interactible = {
          id: `merch_driver_${d.id}`,
          type: 'merchandiser',
          name: `${ident.name} (${d.carrier})`,
          session: ms,
          target: actor,
          mesh: actor.hitbox,
          get boxCenter() {
            return new THREE.Vector3(actor.mesh.position.x, 0.95, actor.mesh.position.z);
          },
          boxSize: new THREE.Vector3(1.1, 1.9, 1.1),
          getInfotipMeta: () => buildMerchandiserInfotipState(ms),
          getPrompt: () => `${ident.name} (${d.carrier} Merchandiser)`,
          interact: () => {}
        };
        setInteractibleAttached(ms.interactible, true);
        if (actor && actor.hitbox && actor.hitbox.userData) {
          actor.hitbox.userData.interactible = ms.interactible;
        }

        this.merchandiserSessions.push(ms);
        hooks.showNotification(`[[ico:cart]] Merchandiser ${ident.name} (${d.carrier}) arrived for Bay ${d.dockBay} pallets.`, 'status');
        this.assignNextMerchandiserPallet(ms);
        return ms;
      },

      assignNextMerchandiserPallet: function (ms) {
        if (!ms || !ms.delivery) return false;
        const d = ms.delivery;
        const candidates = pallets.filter((p) =>
          p && p.data && !p.data.isOverstockPallet && !p.isHitched &&
          (p.data.deliveryId ? p.data.deliveryId === d.id : (d.dockBay && p.data.truck === d.dockBay))
        );
        if (!candidates.length) {
          ms.targetPallet = null;
          ms.state = 'MERCH_EXIT_TO_SALES_FLOOR';
          const curPos = ms.actor && ms.actor.mesh ? ms.actor.mesh.position : new THREE.Vector3(SF_DOOR.reenterX, 0, SF_DOOR.z);
          const exitX = SF_DOOR.jackStopX !== undefined ? SF_DOOR.jackStopX : SF_DOOR.stopX;
          ms.waypoints = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(SF_DOOR.approachX, 0, SF_DOOR.z));
          ms.waypoints.push(new THREE.Vector3(exitX, 0, SF_DOOR.z));
          ms.currentWaypointIdx = 0;
          return false;
        }
        const curPos = ms.actor && ms.actor.mesh ? ms.actor.mesh.position : new THREE.Vector3(SF_DOOR.reenterX, 0, SF_DOOR.z);
        candidates.sort((a, b) =>
          Math.hypot(a.position.x - curPos.x, a.position.z - curPos.z) -
          Math.hypot(b.position.x - curPos.x, b.position.z - curPos.z)
        );
        const nextPallet = candidates[0];
        const obs = collectSessionObstacles(ms, nextPallet);
        const pose = pickPalletApproachPose(nextPallet, curPos, obs);
        ms.targetPallet = nextPallet;
        ms._approachPose = pose;
        ms.state = 'MERCH_WALK_TO_PALLET';
        ms.waypoints = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(pose.align.x, 0, pose.align.z));
        ms.currentWaypointIdx = 0;
        return true;
      },

      syncMerchandiserProps: function (ms, yaw) {
        if (!ms || !ms.actor || !ms.actor.mesh) return;
        const pos = ms.actor.mesh.position;
        const dirX = Math.sin(yaw);
        const dirZ = Math.cos(yaw);
        if (ms.handJack) {
          ms.handJack.position.set(pos.x + dirX * MERCH_JACK_DIST, 0, pos.z + dirZ * MERCH_JACK_DIST);
          ms.handJack.rotation.y = yaw + Math.PI;
        }
        if (ms.hitchedPallet) {
          const px = pos.x + dirX * MERCH_PALLET_DIST;
          const pz = pos.z + dirZ * MERCH_PALLET_DIST;
          if (ms.hitchedPallet.position && ms.hitchedPallet.position.set) {
            ms.hitchedPallet.position.set(px, 0.065, pz);
          }
          if (ms.hitchedPallet.mesh) {
            ms.hitchedPallet.mesh.position.set(px, 0.065, pz);
            ms.hitchedPallet.mesh.rotation.y = yaw;
          }
        }
      },

      despawnMerchandiser: function (ms, silent) {
        if (!ms) return;
        const d = ms.delivery;
        if (!silent && d) {
          d.backstockSpawned = true;
          if (ms._totalOverstockDropped > 0 && ms._droppedRacks && ms._droppedRacks.length > 0) {
            hooks.showNotification(
              `[[ico:claim]] ${ms.name} (${d.carrier}) left ${ms._totalOverstockDropped} overstock case${ms._totalOverstockDropped !== 1 ? 's' : ''} at ${ms._droppedRacks.join(', ')}.`,
              'high'
            );
          }
          hooks.showNotification(`[[ico:checkCircle]] Merchandiser ${ms.name} (${d.carrier}) finished stocking.`, 'status');
        }
        if (ms.actor && ms.actor.mesh) scene.remove(ms.actor.mesh);
        if (ms.handJack) scene.remove(ms.handJack);
        setInteractibleAttached(ms.interactible, false);
        const idx = this.merchandiserSessions.indexOf(ms);
        if (idx !== -1) this.merchandiserSessions.splice(idx, 1);
      },

      getBackroomStagingSpot: function (bayId, dropIdx) {
        const colPairs = {
          1: [0.90, 2.15],
          2: [2.80, 4.08],
          3: [5.75, 7.03],
          4: [7.55, 8.83]
        };
        const pair = colPairs[bayId] || colPairs[3];
        const col = pair[dropIdx % 2];
        const row = 12.0 + Math.floor(dropIdx / 2) * 1.55;
        const world = gridToWorld(col, Math.min(15.1, row));
        return { x: world.x, z: world.z };
      },

      getBackroomAisleMidX: function (bayId) {
        const colPairs = {
          1: [0.90, 2.15],
          2: [2.80, 4.08],
          3: [5.75, 7.03],
          4: [7.55, 8.83]
        };
        const pair = colPairs[bayId] || colPairs[3];
        return gridToWorld((pair[0] + pair[1]) * 0.5, 12.0).x;
      },

      startVendorUnload: function (session) {
        if (!session) return;
        const bay = (session.delivery && session.delivery.dockBay) ? session.delivery.dockBay : 3;
        const dock = dockDoors.find((dd) => dd.id === bay);
        const bayX = dock ? dock.worldX : 7.20;
        session.vendorDroppedCount = 0;
        session.state = 'VENDOR_WALK_TO_BAY';
        session.waypoints = buildDeskSafeWaypoints(
          session.driver && session.driver.mesh ? session.driver.mesh.position : null,
          [new THREE.Vector3(bayX, 0, 2.0)]
        );
        session.currentWaypointIdx = 0;
        this.updateDeliveryHud();
      },

      startDriverExit: function (session) {
        if (!session) return;
        const d = session.delivery;
        this.removeCreditTote(session);
        if (d && d.type === 'vendor_truck') {
          this.removeVendorJack(session);
        }
        this.beginPendingExit(session);
      },

      onDespawnDriver: function (session) {
        if (!session) return;
        const finishedDelivery = session.delivery;
        if (session.driver) scene.remove(session.driver.mesh);
        if (session.cart) scene.remove(session.cart.mesh);
        this.removeCreditTote(session);
        this.removeVendorJack(session);
        setInteractibleAttached(session.interactible, false);
        const sIdx = this.sessions.indexOf(session);
        if (sIdx !== -1) this.sessions.splice(sIdx, 1);
        if (this.focusedDeliveryId === session.delivery.id) {
          this.focusedDeliveryId = this.sessions[0] ? this.sessions[0].delivery.id : null;
        }

        if (
          finishedDelivery &&
          !finishedDelivery.backstockPlanned &&
          !finishedDelivery._handledByMerchandiser &&
          global.BackstockRacks &&
          typeof global.BackstockRacks.spawnOverstockFromDelivery === 'function'
        ) {
          global.BackstockRacks.spawnOverstockFromDelivery(finishedDelivery);
        }

        const snap = window.ShiftClock ? window.ShiftClock.getTimeSnapshot() : { hour: 6, minute: 0 };
        if (window.WarehouseTrucks && typeof window.WarehouseTrucks.tryArriveQueuedTrucks === 'function') {
          window.WarehouseTrucks.tryArriveQueuedTrucks(snap);
        }
        this.processArrivalQueues(snap);
        this.updateDeliveryHud();

        if (this.sessions.length === 0 && DELIVERY_MANIFEST.every((d) => d.completed || d.refused)) {
          SoundSystem.playSuccessChime();
          hooks.showNotification('[[ico:sparkle]] All scheduled DSD side-door & vendor truck deliveries handled!');
        }
      },

      updateSession: function (session, dt) {
        if (!session || !session.driver) return;

        if (session.state === 'OUTSIDE_WAITING') {
          if (session._waitTargetPos && session.driver && session.driver.mesh) {
            const p = session.driver.mesh.position;
            const dx = session._waitTargetPos.x - p.x;
            const dz = session._waitTargetPos.z - p.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= 0.08) {
              p.x = session._waitTargetPos.x;
              p.z = session._waitTargetPos.z;
              session._waitTargetPos = null;
              session.driver.mesh.rotation.y = -Math.PI / 2;
              this.syncCartToDriverHands(session);
              session.driver.updateAnimation(false, dt);
              session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
            } else {
              const step = Math.min(dist, 2.5 * Math.max(0, dt || 0));
              p.x += (dx / dist) * step;
              p.z += (dz / dist) * step;
              const walkYaw = Math.atan2(dx, dz);
              session.driver.mesh.rotation.y = walkYaw;
              this.syncCartToDriverHands(session);
              session.driver.updateAnimation(true, dt);
            }
            return;
          }
          session.driver.updateAnimation(false, dt);
          session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
          return;
        }

        if (session.state === 'VENDOR_WAIT_DOOR_OPEN') {
          session.driver.updateAnimation(false, dt);
          session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
          const bay = (session.delivery && session.delivery.dockBay) ? session.delivery.dockBay : 3;
          const dd = dockDoors.find((dItem) => dItem.id === bay);
          if (dd && dd.isOpen && dd.currentProgress >= 0.72 && dd.trailerDoorProgress >= 0.72) {
            session.state = 'VENDOR_GETTING_OWN_JACK';
            session.waypoints = [new THREE.Vector3(dd.worldX, 0, -0.95)];
            session.currentWaypointIdx = 0;
            this.updateDeliveryHud();
          }
          return;
        }

        if (session.state === 'WAITING_EXIT') {
          session.driver.updateAnimation(false, dt);
          session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
          const receiptsReady = !session.delivery || !window.DSDReceipts || window.DSDReceipts.areAllRequiredReceiptsHanded(session.delivery);
          if (sideRollupDoor.isOpen && sideRollupDoor.currentProgress >= 0.65 && receiptsReady) {
            session.state = 'LEAVING';
            session.waypoints = [
              new THREE.Vector3(12.2, 0, 8.4),
              new THREE.Vector3(14.3, 0, 8.4)
            ];
            session.currentWaypointIdx = 0;
            this.updateDeliveryHud();
          }
          return;
        }

        if (session.state === 'SD_STOCKING_SALES_FLOOR') {
          session._stockTimer = Math.max(0, (Number(session._stockTimer) || 0) - Math.max(0, dt || 0));
          if (session._stockTimer <= 0) {
            session._hiddenInSalesFloor = false;
            if (session.driver && session.driver.mesh) {
              session.driver.mesh.position.set(SF_DOOR.reenterX, 0, SF_DOOR.z);
              session.driver.mesh.rotation.y = Math.PI / 2;
              session.driver.mesh.visible = true;
            }
            if (session.cart && session.cart.mesh) {
              session.cart.mesh.visible = true;
              this.syncCartToDriverHands(session);
            }
            setInteractibleAttached(session.interactible, true);

            const stops = session._overstockStops || [];
            if (stops.length > 0) {
              session._overstockStopIdx = 0;
              const tot = session._totalOverstockPlanned || flattenStopCases(stops, 0).length;
              hooks.showNotification(
                `[[ico:box]] ${session.delivery.driverName} returning with ${tot} overstock case${tot !== 1 ? 's' : ''} for backstock.`,
                'status'
              );
              session.state = 'SD_WALK_TO_BIN_DROP';
              const curP = session.driver && session.driver.mesh ? session.driver.mesh.position : new THREE.Vector3(SF_DOOR.reenterX, 0, SF_DOOR.z);
              session.waypoints = buildWaypointsToRack(curP, stops[0].rackId);
              session.currentWaypointIdx = 0;
            } else {
              if (session.delivery) session.delivery.backstockSpawned = true;
              this.beginPendingExit(session);
            }
            this.updateDeliveryHud();
          }
          return;
        }

        if (session.state === 'SD_DROPPING_AT_BIN') {
          session.driver.updateAnimation(false, dt);
          session._dropPauseTimer = Math.max(0, (Number(session._dropPauseTimer) || 0) - Math.max(0, dt || 0));
          if (session._dropPauseTimer <= 0) {
            const stops = session._overstockStops || [];
            const idx = Number(session._overstockStopIdx) || 0;
            const curStop = stops[idx];
            if (curStop && global.BackstockRacks && typeof global.BackstockRacks.dropOverstockCaseBatch === 'function') {
              const dropRes = global.BackstockRacks.dropOverstockCaseBatch(curStop.rackId, curStop.cases, session.delivery);
              session._totalOverstockDropped = (session._totalOverstockDropped || 0) + (dropRes.droppedCount || 0);
              if (dropRes.droppedCount > 0 && dropRes.rackName) {
                if (!Array.isArray(session._droppedRacks)) session._droppedRacks = [];
                if (session._droppedRacks.indexOf(dropRes.rackName) === -1) session._droppedRacks.push(dropRes.rackName);
              }
            }
            const nextIdx = idx + 1;
            session._overstockStopIdx = nextIdx;
            if (session.cart && typeof session.cart.rebuildCargo === 'function') {
              const keptOver = session._keptOverageSpecs || [];
              session.cart.rebuildCargo(keptOver.concat(flattenStopCases(stops, nextIdx)));
            }
            const curP = session.driver && session.driver.mesh ? session.driver.mesh.position : new THREE.Vector3(0, 0, 12.15);
            if (nextIdx < stops.length) {
              session.state = 'SD_WALK_TO_BIN_DROP';
              session.waypoints = buildWaypointsToRack(curP, stops[nextIdx].rackId);
              session.currentWaypointIdx = 0;
            } else {
              if (session.delivery) session.delivery.backstockSpawned = true;
              if (session._totalOverstockDropped > 0 && session._droppedRacks && session._droppedRacks.length > 0) {
                hooks.showNotification(
                  `[[ico:claim]] ${session.delivery.driverName} dropped ${session._totalOverstockDropped} overstock case${session._totalOverstockDropped !== 1 ? 's' : ''} at ${session._droppedRacks.join(', ')}.`,
                  'high'
                );
              }
              this.beginPendingExit(session);
            }
            this.updateDeliveryHud();
          }
          return;
        }

        const isMovingState = (
          session.state === 'MOVING_TO_DOCK_STAND' || session.state === 'ENTERING' ||
          session.state === 'WALKING_TO_EXIT' || session.state === 'LEAVING' ||
          session.state === 'WAREHOUSE_RETURNING_FOR_SIGN' ||
          session.state === 'SD_WALK_TO_SALES_FLOOR' ||
          session.state === 'SD_WALK_TO_BIN_DROP' ||
          session.state === 'VENDOR_WALK_TO_BAY' ||
          session.state === 'VENDOR_GETTING_OWN_JACK' ||
          session.state === 'VENDOR_UNLOADING_DRIVE_IN' ||
          session.state === 'VENDOR_UNLOADING_DRIVE_OUT' ||
          session.state === 'VENDOR_RETURNING_JACK' ||
          session.state === 'VENDOR_RETURNING_TO_SIDE_DOOR'
        );

        if (isMovingState && session.currentWaypointIdx < session.waypoints.length) {
          const drvPos = session.driver.mesh.position;
          if (session.state === 'SD_WALK_TO_SALES_FLOOR' && Math.abs(drvPos.z - SF_DOOR.z) <= 0.70 && drvPos.x <= (SF_DOOR.stopX + 0.16)) {
            session._blockedElapsed = 0;
            session._noProgressElapsed = 0;
            session.currentWaypointIdx = session.waypoints.length;
            this.onSessionReachedPathEnd(session);
            return;
          }
          const needsDoorForEntry = session.state === 'ENTERING' && drvPos.x >= (sideRollupDoor.worldX - 0.9);
          const needsDoorForExit = session.state === 'LEAVING' && drvPos.x <= (sideRollupDoor.worldX + 0.9);
          if ((needsDoorForEntry || needsDoorForExit) && sideRollupDoor.currentProgress < 0.65) {
            session.driver.updateAnimation(false, dt);
            session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
            return;
          }

          const curPos = session.driver.mesh.position;
          const isDriveInTarget = (
            session.state === 'VENDOR_UNLOADING_DRIVE_IN' &&
            session.currentWaypointIdx === session.waypoints.length - 1
          );
          const remainingBayTarget = isDriveInTarget
            ? pallets
              .filter((p) => p.data && p.data.truck === (session.delivery && session.delivery.dockBay) && p.data.status === 'UNLOADED')
              .sort((a, b) => b.position.z - a.position.z)[0] || null
            : null;

          const obstacles = collectSessionObstacles(session, remainingBayTarget);

          // If the active staging target for VENDOR_UNLOADING_DRIVE_OUT became occupied mid-haul, re-route cleanly
          if (session.state === 'VENDOR_UNLOADING_DRIVE_OUT' && session._activeDropPos) {
            const dp = session._activeDropPos;
            const dpBlocked = npcAvoidance.pointBlocked(dp.x, dp.z, 0.72, obstacles, { ignoreStatic: false });
            const dpApproachRes = npcAvoidance.pointBlocked(dp.x, dp.z - 1.88, 0.50, obstacles, { ignoreStatic: false });
            const dpApproachBlocked = dpApproachRes.hit && !dpApproachRes.hitPlayer;
            if (dpBlocked.hit || dpApproachBlocked) {
              const bay = (session.delivery && session.delivery.dockBay) ? session.delivery.dockBay : 3;
              const fresh = findClearBackroomStagingSpot(bay, session.vendorDroppedCount || 0, session);
              session._activeDropPos = fresh;
              const lastIdx = session.waypoints.length - 1;
              if (session.waypoints.length >= 3 && session.currentWaypointIdx <= 1) {
                session.waypoints[1] = new THREE.Vector3(fresh.x, 0, 3.0);
              }
              if (lastIdx >= 0) {
                session.waypoints[lastIdx] = new THREE.Vector3(fresh.x, 0, fresh.z - 1.88);
              }
            }
          }

          // Advance intermediate waypoints cleanly once cleared (or bypassed if obstructed), keeping dock-exit & cold-door alignment
          while (session.currentWaypointIdx < session.waypoints.length - 1) {
            const wp = session.waypoints[session.currentWaypointIdx];
            const dWp = Math.hypot(wp.x - curPos.x, wp.z - curPos.z);
            const stillClearingDockThreshold = curPos.z < (doorZ + 0.60) && wp.z > (curPos.z + 0.10);
            if (wp.isDoorAlign) {
              if (Math.abs(wp.x - curPos.x) <= 0.16 && Math.abs(wp.z - curPos.z) <= 0.22) {
                session.currentWaypointIdx++;
                continue;
              }
              break;
            }
            if (!stillClearingDockThreshold && dWp <= 0.52) {
              session.currentWaypointIdx++;
              continue;
            }
            if (dWp < 1.35 && !stillClearingDockThreshold) {
              const wpHit = npcAvoidance.pointBlocked(wp.x, wp.z, 0.55, obstacles, { ignoreStatic: true });
              if (wpHit.hit) {
                session.currentWaypointIdx++;
                continue;
              }
            }
            break;
          }

          const targetWp = session.waypoints[session.currentWaypointIdx];
          const dx = targetWp.x - curPos.x;
          const dz = targetWp.z - curPos.z;
          const dist = Math.hypot(dx, dz);
          const walkSpeed = session.vendorHasJack ? 2.4 : 3.0;

          const wpKey = session.state + ':' + session.currentWaypointIdx + ':' + targetWp.x.toFixed(2) + ',' + targetWp.z.toFixed(2);
          if (session._wpTrackKey !== wpKey) {
            session._wpTrackKey = wpKey;
            session._bestWpDist = dist;
            session._noProgressElapsed = 0;
            session._stallFlipped = false;
          } else if (dist < (session._bestWpDist !== undefined ? session._bestWpDist : dist) - 0.04) {
            session._bestWpDist = dist;
            session._noProgressElapsed = 0;
          } else if (dist > 0.08) {
            session._noProgressElapsed = (session._noProgressElapsed || 0) + dt;
          }

          const isFinalWp = session.currentWaypointIdx >= session.waypoints.length - 1;
          const isSettleNearTargetState = (
            session.state === 'WAREHOUSE_RETURNING_FOR_SIGN' ||
            session.state === 'WALKING_TO_EXIT' ||
            session.state === 'ENTERING' ||
            session.state === 'MOVING_TO_DOCK_STAND' ||
            session.state === 'VENDOR_RETURNING_TO_SIDE_DOOR'
          );
          if (isFinalWp && isSettleNearTargetState && dist <= 1.25 && (session._noProgressElapsed || 0) >= 1.6) {
            session._blockedElapsed = 0;
            session._noProgressElapsed = 0;
            session.currentWaypointIdx = session.waypoints.length;
            this.onSessionReachedPathEnd(session);
            return;
          }
          if (!session.vendorHitchedPallet && (session._noProgressElapsed || 0) >= 2.0 && !session._stallFlipped) {
            session._stallFlipped = true;
            session._noProgressElapsed = 0;
            session._avoidBias = -(session._avoidBias || 1);
          }

          if (dist > 0.08) {
            const allowEastExit = (
              (session.state === 'ENTERING' && curPos.x >= 9.6) ||
              (session.state === 'LEAVING' && curPos.x >= 9.6)
            );
            const allowWestSalesDoor = Boolean(
              session.state === 'SD_WALK_TO_SALES_FLOOR' &&
              curPos.x <= (SF_DOOR.approachX + 0.8) &&
              curPos.z >= 8.10 && curPos.z <= 11.10
            );
            const rigRadius = session.vendorHitchedPallet ? 0.50 : (session.vendorHasJack || session.cart ? 0.48 : 0.40);
            const frontOffset = session.vendorHitchedPallet ? 1.88 : (session.vendorHasJack ? 0.92 : (session.cart ? 1.05 : 0));
            const frontRadius = session.vendorHitchedPallet ? 0.74 : (session.vendorHasJack || session.cart ? 0.44 : 0);

            const steer = npcAvoidance.computeSteeringStep({
              curPos: curPos,
              targetWp: targetWp,
              rigRadius,
              frontOffset,
              frontRadius,
              lookAhead: session.vendorHitchedPallet ? 2.4 : 1.9,
              avoidBias: session._avoidBias || 1,
              extendedScan: (session._blockedElapsed || 0) > 1.5 || (session._noProgressElapsed || 0) > 1.0,
              allowEastExit,
              allowWestSalesDoor,
              ignoreStatic: curPos.z < doorZ - 0.1 || allowEastExit,
              obstacles
            });

            if (steer.blocked && (steer.blockedByPlayer || (session._blockedElapsed || 0) < 7.5)) {
              session._blockedElapsed = (session._blockedElapsed || 0) + dt;
              session.driver.updateAnimation(false, dt);
              session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);

              const nowMs = Date.now();
              if (!session._lastYieldWarnMs || (nowMs - session._lastYieldWarnMs) >= 8000) {
                session._lastYieldWarnMs = nowMs;
                if (session.vendorHasJack && SoundSystem && typeof SoundSystem.playJackHorn === 'function') {
                  SoundSystem.playJackHorn();
                } else if (SoundSystem && typeof SoundSystem.playPalletBump === 'function') {
                  SoundSystem.playPalletBump();
                }
                const dName = (session.delivery && session.delivery.driverName) ? session.delivery.driverName : 'Driver';
                hooks.showNotification(
                  steer.blockedByPlayer
                    ? `[[ico:door]] ${dName} paused — step clear of the aisle.`
                    : `[[ico:box]] ${dName} waiting for pallets blocking the aisle.`,
                  'low'
                );
              }
              return;
            }

            const forceDirectBypass = !session.vendorHitchedPallet && session._stallFlipped && (session._noProgressElapsed || 0) >= 2.2;
            if (steer.blocked || forceDirectBypass) {
              // Extended wait timeout or persistent tangent stall: move smoothly straight toward waypoint
              const dirX = dx / dist;
              const dirZ = dz / dist;
              session._avoidBias = steer.avoidBias || 1;
              var moveDirX = dirX;
              var moveDirZ = dirZ;
              var effectiveSpeed = walkSpeed * 0.55;
            } else {
              session._blockedElapsed = 0;
              session._avoidBias = steer.avoidBias || 1;
              var moveDirX = steer.nextDirX;
              var moveDirZ = steer.nextDirZ;
              var effectiveSpeed = walkSpeed * (steer.speedScale || 1.0);
            }

            const targetYaw = Math.atan2(moveDirX, moveDirZ);

            let angleDiff = targetYaw - session.driver.mesh.rotation.y;
            while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
            while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
            session.driver.mesh.rotation.y += angleDiff * Math.min(1.0, 10.0 * dt);

            const step = Math.min(dist, effectiveSpeed * dt);
            curPos.x += moveDirX * step;
            curPos.z += moveDirZ * step;
            session.driver.updateAnimation(true, dt);

            if (session.cart && session.state !== 'FINISHED') {
              this.syncCartToDriverHands(session);
              session.cart.rollWheels(step);
            }

            if (session.vendorHasJack && session.vendorJack) {
              const jyaw = session.driver.mesh.rotation.y;
              session.vendorJack.position.set(
                curPos.x + Math.sin(jyaw) * 0.92,
                0,
                curPos.z + Math.cos(jyaw) * 0.92
              );
              session.vendorJack.rotation.y = jyaw + Math.PI;
              if (typeof session.vendorJack.setOperatingMode === 'function') {
                session.vendorJack.setOperatingMode(true);
              }
              if (typeof session.vendorJack.setLifted === 'function') {
                session.vendorJack.setLifted(Boolean(session.vendorHitchedPallet));
              }

              if (session.vendorHitchedPallet) {
                session.vendorHitchedPallet.position.set(
                  session.vendorJack.position.x + Math.sin(jyaw) * 0.96,
                  0.08,
                  session.vendorJack.position.z + Math.cos(jyaw) * 0.96
                );
                session.vendorHitchedPallet.mesh.position.copy(session.vendorHitchedPallet.position);
                session.vendorHitchedPallet.mesh.rotation.y = jyaw;
              }
            }
          } else {
            session._blockedElapsed = 0;
            session.currentWaypointIdx++;
            if (session.currentWaypointIdx >= session.waypoints.length) {
              this.onSessionReachedPathEnd(session);
            }
          }
        } else {
          session.driver.updateAnimation(false, dt);
          session.driver.trackPlayerGaze(hooks.getPlayer().position, dt);
        }
      },

      onSessionReachedPathEnd: function (session) {
        const d = session.delivery;
        if (session.state === 'ENTERING') {
          session.state = 'WAITING_CHECKIN';
          if (d.type === 'vendor_truck' && d.dockBay) {
            const dock = dockDoors.find((dd) => dd.id === d.dockBay);
            session.driver.mesh.rotation.y = dock
              ? Math.atan2(dock.worldX - session.driver.mesh.position.x, dock.worldZ - session.driver.mesh.position.z)
              : 0;
          } else {
            session.driver.mesh.rotation.y = -Math.PI / 2;
          }
          if (session.cart) {
            this.syncCartToDriverHands(session);
          }
          if (d.type !== 'vendor_truck') {
            this.spawnCreditToteIfNeeded(session);
          }
          hooks.showNotification(
            d.type === 'vendor_truck' && d.dockBay
              ? `[[ico:chat]] ${d.driverName} (${session.doorKey}) is waiting near Bay ${d.dockBay} — speak with driver to Check In.`
              : `[[ico:chat]] ${d.driverName} (${session.doorKey}) is inside by the Side Door — speak with driver to Check In.`,
            'low'
          );
          this.updateDeliveryHud();
        } else if (session.state === 'WALKING_TO_EXIT') {
          const receiptsReady = !d || !window.DSDReceipts || window.DSDReceipts.areAllRequiredReceiptsHanded(d);
          if (sideRollupDoor.isOpen && sideRollupDoor.currentProgress >= 0.65 && receiptsReady) {
            session.state = 'LEAVING';
            session.waypoints = [
              new THREE.Vector3(12.2, 0, 8.4),
              new THREE.Vector3(14.3, 0, 8.4)
            ];
            session.currentWaypointIdx = 0;
          } else {
            session.state = 'WAITING_EXIT';
            session.driver.mesh.rotation.y = Math.PI / 2;
            if (session.cart) {
              this.syncCartToDriverHands(session);
            }
            const exitKey = receiptsReady ? 'ready_door' : 'needs_receipts';
            if (session._exitNoticeKey !== exitKey) {
              session._exitNoticeKey = exitKey;
              hooks.showNotification(
                receiptsReady
                  ? `[[ico:claim]] ${d.driverName} is waiting by the Side Door — open the Side Door to let them out.`
                  : `[[ico:claim]] ${d.driverName} is waiting by the Side Door — hand over printed receipt(s) before letting them out.`,
                'high'
              );
            }
          }
          this.updateDeliveryHud();
        } else if (session.state === 'SD_WALK_TO_SALES_FLOOR') {
          session.state = 'SD_STOCKING_SALES_FLOOR';
          session._hiddenInSalesFloor = true;
          session._stockTimer = FLOOR_STOCK_DELAY_SD;
          if (session.driver && session.driver.mesh) session.driver.mesh.visible = false;
          if (session.cart && session.cart.mesh) session.cart.mesh.visible = false;
          setInteractibleAttached(session.interactible, false);

          const plan = (d && global.BackstockRacks && typeof global.BackstockRacks.planOverstockForDelivery === 'function')
            ? global.BackstockRacks.planOverstockForDelivery(d)
            : { totalCount: 0, allSpecs: [], specsByRack: {} };
          session._overstockStops = convertPlanToStops(plan);
          session._overstockStopIdx = 0;
          session._totalOverstockPlanned = plan.totalCount || 0;
          if (session.cart && typeof session.cart.rebuildCargo === 'function') {
            const keptOver = session._keptOverageSpecs || [];
            session.cart.rebuildCargo(keptOver.concat(plan.allSpecs || []));
          }
          this.updateDeliveryHud();
        } else if (session.state === 'SD_WALK_TO_BIN_DROP') {
          const curStop = (session._overstockStops || [])[Number(session._overstockStopIdx) || 0];
          const targetMeta = curStop && RACK_DROP_TARGETS[curStop.rackId] ? RACK_DROP_TARGETS[curStop.rackId] : null;
          if (targetMeta && session.driver && session.driver.mesh) {
            session.driver.mesh.rotation.y = targetMeta.faceYaw;
            this.syncCartToDriverHands(session);
          }
          session.state = 'SD_DROPPING_AT_BIN';
          session._dropPauseTimer = 0.85;
          this.updateDeliveryHud();
        } else if (session.state === 'LEAVING') {
          this.onDespawnDriver(session);
        } else if (session.state === 'MOVING_TO_DOCK_STAND') {
          const dock = dockDoors.find((dd) => dd.id === d.dockBay);
          if (dock && session.driver) {
            session.driver.mesh.rotation.y = Math.atan2(dock.worldX - session.driver.mesh.position.x, dock.worldZ - session.driver.mesh.position.z);
          }
          session.state = 'AWAITING_PLAYER_UNLOAD';
          this.updateDeliveryHud();
        } else if (session.state === 'WAREHOUSE_RETURNING_FOR_SIGN') {
          session.state = 'WAITING_SIGN';
          session.driver.mesh.rotation.y = -Math.PI / 2;
          this.updateDeliveryHud();
        } else if (session.state === 'VENDOR_WALK_TO_BAY') {
          const bay = (d && d.dockBay) ? d.dockBay : 3;
          const dd = dockDoors.find((dItem) => dItem.id === bay);
          session.driver.mesh.rotation.y = Math.PI;
          if (dd && dd.isOpen && dd.currentProgress >= 0.72 && dd.trailerDoorProgress >= 0.72) {
            session.state = 'VENDOR_GETTING_OWN_JACK';
            session.waypoints = [new THREE.Vector3(dd.worldX, 0, -0.95)];
            session.currentWaypointIdx = 0;
          } else {
            session.state = 'VENDOR_WAIT_DOOR_OPEN';
            hooks.showNotification(`[[ico:clock]] ${d.driverName} is at Bay ${bay} — open Dock Door ${bay} so they can open their trailer.`, 'high');
          }
          this.updateDeliveryHud();
        } else if (session.state === 'VENDOR_GETTING_OWN_JACK') {
          const bay = (d && d.dockBay) ? d.dockBay : 3;
          const dock = dockDoors.find((dd) => dd.id === bay);
          const bayX = dock ? dock.worldX : 7.20;

          session.vendorHasJack = true;
          session.vendorDroppedCount = 0;
          if (session.vendorJack && typeof session.vendorJack.setOperatingMode === 'function') {
            session.vendorJack.setOperatingMode(true);
          }
          if (session.driver && typeof session.driver.setOperatingJack === 'function') {
            session.driver.setOperatingJack(true);
          }
          SoundSystem.playHydraulicLift();
          SoundSystem.playElectricHum();

          const remainingBayPallets = pallets
            .filter((p) => p.data && p.data.truck === bay && p.data.status === 'UNLOADED')
            .sort((a, b) => b.position.z - a.position.z);

          if (remainingBayPallets.length === 0) {
            session.state = 'VENDOR_RETURNING_JACK';
            session.waypoints = [new THREE.Vector3(bayX, 0, -0.50)];
            session.currentWaypointIdx = 0;
            return;
          }

          const nextPallet = remainingBayPallets[0];

          session.state = 'VENDOR_UNLOADING_DRIVE_IN';
          session.waypoints = [
            new THREE.Vector3(nextPallet.position.x, 0, Math.min(-0.8, nextPallet.position.z + 1.88))
          ];
          session.currentWaypointIdx = 0;
        } else if (session.state === 'VENDOR_UNLOADING_DRIVE_IN') {
          const bay = (d && d.dockBay) ? d.dockBay : 3;
          const dock = dockDoors.find((dd) => dd.id === bay);
          const bayX = dock ? dock.worldX : 7.20;

          const remainingBayPallets = pallets
            .filter((p) => p.data && p.data.truck === bay && p.data.status === 'UNLOADED')
            .sort((a, b) => b.position.z - a.position.z);
          const bayPallet = remainingBayPallets[0];

          if (bayPallet) {
            session.vendorHitchedPallet = bayPallet;
            bayPallet.isHitched = true;
            bayPallet.data.status = 'IN_TRANSIT';
            if (session.vendorJack && typeof session.vendorJack.setLifted === 'function') {
              session.vendorJack.setLifted(true);
            }
            SoundSystem.playHydraulicLift();
          }

          const dropPos = findClearBackroomStagingSpot(bay, session.vendorDroppedCount, session);
          session._activeDropPos = dropPos;

          session.state = 'VENDOR_UNLOADING_DRIVE_OUT';
          if (dropPos.z > 7.2) {
            const aisleMidX = DeliverySystem.getBackroomAisleMidX(bay);
            session.waypoints = [
              new THREE.Vector3(bayX, 0, 1.05),
              new THREE.Vector3(aisleMidX, 0, 3.0),
              new THREE.Vector3(aisleMidX, 0, Math.max(7.6, dropPos.z - 2.05)),
              new THREE.Vector3(dropPos.x, 0, dropPos.z - 1.88)
            ];
          } else {
            session.waypoints = [
              new THREE.Vector3(bayX, 0, 1.05),
              new THREE.Vector3(dropPos.x, 0, 3.0),
              new THREE.Vector3(dropPos.x, 0, dropPos.z - 1.88)
            ];
          }
          session.currentWaypointIdx = 0;
        } else if (session.state === 'VENDOR_UNLOADING_DRIVE_OUT') {
          const bay = (d && d.dockBay) ? d.dockBay : 3;
          const dock = dockDoors.find((dd) => dd.id === bay);
          const bayX = dock ? dock.worldX : 7.20;

          if (session.vendorHitchedPallet) {
            const p = session.vendorHitchedPallet;
            const dropPos = session._activeDropPos || findClearBackroomStagingSpot(bay, session.vendorDroppedCount, session);
            session._activeDropPos = null;
            p.isHitched = false;
            p.position.set(dropPos.x, 0, dropPos.z);
            p.mesh.position.set(dropPos.x, 0, dropPos.z);
            p.mesh.rotation.y = 0;
            p.data.status = 'STAGED_CORRECT';
            session.vendorHitchedPallet = null;
            if (session.vendorJack && typeof session.vendorJack.setLifted === 'function') {
              session.vendorJack.setLifted(false);
            }
            session.vendorDroppedCount += 1;
            SoundSystem.playHydraulicLower();
            SoundSystem.playSuccessChime();
            hooks.updateStagedCounter();
          }

          const remainingBayPallets = pallets
            .filter((p) => p.data && p.data.truck === bay && p.data.status === 'UNLOADED')
            .sort((a, b) => b.position.z - a.position.z);

          if (remainingBayPallets.length > 0) {
            const nextPallet = remainingBayPallets[0];
            session.state = 'VENDOR_UNLOADING_DRIVE_IN';
            const returnWps = [];
            if (session.driver && session.driver.mesh && session.driver.mesh.position.z > 7.2) {
              const aisleMidX = DeliverySystem.getBackroomAisleMidX(bay);
              returnWps.push(
                new THREE.Vector3(aisleMidX, 0, Math.max(7.6, session.driver.mesh.position.z - 0.5)),
                new THREE.Vector3(aisleMidX, 0, 4.2)
              );
            }
            returnWps.push(
              new THREE.Vector3(bayX, 0, 2.5),
              new THREE.Vector3(nextPallet.position.x, 0, 0.5),
              new THREE.Vector3(nextPallet.position.x, 0, nextPallet.position.z + 1.88)
            );
            session.waypoints = returnWps;
            session.currentWaypointIdx = 0;
          } else {
            session.state = 'VENDOR_RETURNING_JACK';
            const retWps = [];
            if (session.driver && session.driver.mesh && session.driver.mesh.position.z > 7.2) {
              const aisleMidX = DeliverySystem.getBackroomAisleMidX(bay);
              retWps.push(
                new THREE.Vector3(aisleMidX, 0, Math.max(7.6, session.driver.mesh.position.z - 0.5)),
                new THREE.Vector3(aisleMidX, 0, 4.2)
              );
            }
            retWps.push(
              new THREE.Vector3(bayX, 0, 1.5),
              new THREE.Vector3(bayX, 0, -0.50)
            );
            session.waypoints = retWps;
            session.currentWaypointIdx = 0;
          }
        } else if (session.state === 'VENDOR_RETURNING_JACK') {
          const bay = (d && d.dockBay) ? d.dockBay : 3;
          const dock = dockDoors.find((dd) => dd.id === bay);
          const bayX = dock ? dock.worldX : 7.20;

          session.vendorHasJack = false;
          if (session.driver && typeof session.driver.setOperatingJack === 'function') {
            session.driver.setOperatingJack(false);
          }
          if (session.vendorJack) {
            if (typeof session.vendorJack.setOperatingMode === 'function') session.vendorJack.setOperatingMode(false);
            if (typeof session.vendorJack.setLifted === 'function') session.vendorJack.setLifted(false);
            session.vendorJack.position.set(bayX, 0, -1.60);
            session.vendorJack.rotation.y = 0;
          }
          SoundSystem.playDropSound();

          const dockStand = getVendorPostStand(bay, session);
          session.state = 'VENDOR_RETURNING_TO_SIDE_DOOR';
          session.waypoints = [
            new THREE.Vector3(bayX, 0, 2.2),
            new THREE.Vector3(dockStand.x, 0, dockStand.z)
          ];
          session.currentWaypointIdx = 0;
        } else if (session.state === 'VENDOR_RETURNING_TO_SIDE_DOOR') {
          session.state = 'WAITING_SIGN';
          session.driver.mesh.rotation.y = 0;
          this.spawnCreditToteIfNeeded(session);
          this.updateDeliveryHud();
          hooks.showNotification(`[[ico:box]] ${d.driverName} unloaded all pallets by Bay ${d.dockBay}! Scan cases with your Hand Scanner, then sign with the driver.`, 'low');
        }
      },

      updateMerchandiserSession: function (ms, dt) {
        if (!ms || !ms.actor) return;
        const d = ms.delivery;

        if (ms.state === 'MERCH_STOCKING_FLOOR') {
          ms._stockTimer = Math.max(0, (Number(ms._stockTimer) || 0) - Math.max(0, dt || 0));
          if (ms._stockTimer <= 0) {
            ms._hiddenInSalesFloor = false;
            if (ms.actor && ms.actor.mesh) {
              ms.actor.mesh.position.set(SF_DOOR.reenterX, 0, SF_DOOR.z);
              ms.actor.mesh.rotation.y = Math.PI / 2;
              ms.actor.mesh.visible = true;
            }
            if (ms.handJack) {
              ms.handJack.visible = true;
            }
            setInteractibleAttached(ms.interactible, true);

            const stops = ms._overstockStops || [];
            const pal = ms.hitchedPallet;
            if (stops.length > 0 && pal) {
              ms._overstockStopIdx = 0;
              if (typeof pal.rebuildCargo === 'function') {
                pal.rebuildCargo(flattenStopCases(stops, 0));
              }
              if (pal.data) pal.data.isTransitOverstock = true;
              if (pal.mesh) pal.mesh.visible = true;
              this.syncMerchandiserProps(ms, Math.PI / 2);
              if (ms.handJack && typeof ms.handJack.setLifted === 'function') ms.handJack.setLifted(true);
              ms.state = 'MERCH_RETURN_TO_BIN';
              ms.waypoints = buildWaypointsToRack(ms.actor.mesh.position, stops[0].rackId);
              ms.currentWaypointIdx = 0;
            } else {
              if (pal) {
                pal.isHitched = false;
                removePallet3D(pal);
                ms.hitchedPallet = null;
              }
              this.syncMerchandiserProps(ms, Math.PI / 2);
              if (ms.handJack && typeof ms.handJack.setLifted === 'function') ms.handJack.setLifted(false);
              this.assignNextMerchandiserPallet(ms);
            }
          }
          return;
        }

        if (ms.state === 'MERCH_DROPPING_AT_BIN') {
          ms.actor.updateAnimation(false, dt);
          ms._dropPauseTimer = Math.max(0, (Number(ms._dropPauseTimer) || 0) - Math.max(0, dt || 0));
          if (ms._dropPauseTimer <= 0) {
            const stops = ms._overstockStops || [];
            const idx = Number(ms._overstockStopIdx) || 0;
            const curStop = stops[idx];
            if (curStop && global.BackstockRacks && typeof global.BackstockRacks.dropOverstockCaseBatch === 'function') {
              const dropRes = global.BackstockRacks.dropOverstockCaseBatch(curStop.rackId, curStop.cases, d);
              ms._totalOverstockDropped = (ms._totalOverstockDropped || 0) + (dropRes.droppedCount || 0);
              if (dropRes.droppedCount > 0 && dropRes.rackName) {
                if (!Array.isArray(ms._droppedRacks)) ms._droppedRacks = [];
                if (ms._droppedRacks.indexOf(dropRes.rackName) === -1) ms._droppedRacks.push(dropRes.rackName);
              }
            }
            const nextIdx = idx + 1;
            ms._overstockStopIdx = nextIdx;
            const pal = ms.hitchedPallet;
            if (nextIdx < stops.length && pal) {
              if (typeof pal.rebuildCargo === 'function') {
                pal.rebuildCargo(flattenStopCases(stops, nextIdx));
              }
              ms.state = 'MERCH_RETURN_TO_BIN';
              ms.waypoints = buildWaypointsToRack(ms.actor.mesh.position, stops[nextIdx].rackId);
              ms.currentWaypointIdx = 0;
            } else {
              if (pal) {
                pal.isHitched = false;
                removePallet3D(pal);
                ms.hitchedPallet = null;
              }
              if (ms.handJack && typeof ms.handJack.setLifted === 'function') ms.handJack.setLifted(false);
              SoundSystem.playHydraulicLower();
              this.assignNextMerchandiserPallet(ms);
            }
          }
          return;
        }

        if (ms.state === 'MERCH_INSERT_FORKS') {
          const pal = ms.targetPallet;
          const pose = ms._approachPose;
          if (!pal || pallets.indexOf(pal) === -1 || pal.isHitched || !pose) {
            this.assignNextMerchandiserPallet(ms);
            return;
          }
          const curPos = ms.actor.mesh.position;
          const hx = pal.position.x + pose.dx * MERCH_PALLET_DIST;
          const hz = pal.position.z + pose.dz * MERCH_PALLET_DIST;
          const dx = hx - curPos.x;
          const dz = hz - curPos.z;
          const dist = Math.hypot(dx, dz);
          ms.actor.mesh.rotation.y = rotateYawTowards(ms.actor.mesh.rotation.y, pose.yaw, Math.max(0.05, dt * 8.0));
          if (dist <= 0.04) {
            curPos.x = hx;
            curPos.z = hz;
            ms.actor.mesh.rotation.y = pose.yaw;
            this.syncMerchandiserProps(ms, pose.yaw);
            ms.hitchedPallet = pal;
            ms.targetPallet = null;
            pal.isHitched = true;
            if (pal.data) pal.data.status = 'IN_TRANSIT';
            if (ms.handJack && typeof ms.handJack.setLifted === 'function') ms.handJack.setLifted(true);
            SoundSystem.playHydraulicLift();
            ms.state = 'MERCH_LIFTING_PALLET';
            ms._liftTimer = 0.24;
            return;
          }
          const step = Math.min(dist, 1.45 * Math.max(0.001, dt || 0.016));
          curPos.x += (dx / dist) * step;
          curPos.z += (dz / dist) * step;
          ms.actor.updateAnimation(true, dt);
          this.syncMerchandiserProps(ms, ms.actor.mesh.rotation.y);
          return;
        }

        if (ms.state === 'MERCH_LIFTING_PALLET') {
          ms.actor.updateAnimation(false, dt);
          ms._liftTimer = Math.max(0, (Number(ms._liftTimer) || 0) - Math.max(0, dt || 0));
          const progress = Math.min(1, 1 - (ms._liftTimer / 0.24));
          if (ms.hitchedPallet && ms.hitchedPallet.mesh) {
            ms.hitchedPallet.mesh.position.y = 0.065 * progress;
          }
          if (ms._liftTimer <= 0) {
            const pose = ms._approachPose;
            if (pose && pose.align) {
              ms.state = 'MERCH_BACK_OUT';
            } else {
              ms.state = 'MERCH_PULL_TO_SALES_FLOOR';
              const curPos = ms.actor.mesh.position;
              const pullX = SF_DOOR.palletStopX !== undefined ? SF_DOOR.palletStopX : SF_DOOR.stopX;
              const wps = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(SF_DOOR.approachX, 0, SF_DOOR.z));
              wps.push(new THREE.Vector3(pullX, 0, SF_DOOR.z));
              ms.waypoints = wps;
              ms.currentWaypointIdx = 0;
            }
          }
          return;
        }

        if (ms.state === 'MERCH_BACK_OUT') {
          const pose = ms._approachPose;
          const curPos = ms.actor.mesh.position;
          if (!pose || !pose.align) {
            ms.state = 'MERCH_PULL_TO_SALES_FLOOR';
          } else {
            const dx = pose.align.x - curPos.x;
            const dz = pose.align.z - curPos.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= 0.05) {
              curPos.x = pose.align.x;
              curPos.z = pose.align.z;
              this.syncMerchandiserProps(ms, pose.yaw);
              ms.state = 'MERCH_PULL_TO_SALES_FLOOR';
              const pullX = SF_DOOR.palletStopX !== undefined ? SF_DOOR.palletStopX : SF_DOOR.stopX;
              const wps = buildWaypointsFromActorToDest(curPos, new THREE.Vector3(SF_DOOR.approachX, 0, SF_DOOR.z));
              wps.push(new THREE.Vector3(pullX, 0, SF_DOOR.z));
              ms.waypoints = wps;
              ms.currentWaypointIdx = 0;
            } else {
              const step = Math.min(dist, 1.55 * Math.max(0.001, dt || 0.016));
              curPos.x += (dx / dist) * step;
              curPos.z += (dz / dist) * step;
              ms.actor.mesh.rotation.y = pose.yaw;
              ms.actor.updateAnimation(true, dt);
              this.syncMerchandiserProps(ms, pose.yaw);
            }
            return;
          }
        }

        if (!ms.waypoints || ms.currentWaypointIdx >= ms.waypoints.length) return;
        const curPos = ms.actor.mesh.position;

        // Immediately enter/despawn when touching closed Sales Floor doors (zero pause/jitter)
        if (ms.state === 'MERCH_PULL_TO_SALES_FLOOR' && Math.abs(curPos.z - SF_DOOR.z) <= 0.70 && curPos.x <= ((SF_DOOR.palletStopX !== undefined ? SF_DOOR.palletStopX : SF_DOOR.stopX) + 0.16)) {
          ms._blockedElapsed = 0;
          ms._noProgressElapsed = 0;
          ms.currentWaypointIdx = ms.waypoints.length;
          this.onMerchandiserReachedPathEnd(ms);
          return;
        }
        if (ms.state === 'MERCH_EXIT_TO_SALES_FLOOR' && Math.abs(curPos.z - SF_DOOR.z) <= 0.70 && curPos.x <= ((SF_DOOR.jackStopX !== undefined ? SF_DOOR.jackStopX : SF_DOOR.stopX) + 0.14)) {
          ms._blockedElapsed = 0;
          ms._noProgressElapsed = 0;
          ms.currentWaypointIdx = ms.waypoints.length;
          this.onMerchandiserReachedPathEnd(ms);
          return;
        }

        const obstacles = collectSessionObstacles(ms, ms.hitchedPallet || ms.targetPallet);

        while (ms.currentWaypointIdx < ms.waypoints.length - 1) {
          const wp = ms.waypoints[ms.currentWaypointIdx];
          const dWp = Math.hypot(wp.x - curPos.x, wp.z - curPos.z);
          if (wp.isDoorAlign) {
            if (Math.abs(wp.x - curPos.x) <= 0.16 && Math.abs(wp.z - curPos.z) <= 0.22) {
              ms.currentWaypointIdx++;
              continue;
            }
            break;
          }
          if (dWp <= 0.52) {
            ms.currentWaypointIdx++;
            continue;
          }
          if (dWp < 1.35) {
            const wpHit = npcAvoidance.pointBlocked(wp.x, wp.z, 0.55, obstacles, { ignoreStatic: true });
            if (wpHit.hit) {
              ms.currentWaypointIdx++;
              continue;
            }
          }
          break;
        }

        const targetWp = ms.waypoints[ms.currentWaypointIdx];
        const dx = targetWp.x - curPos.x;
        const dz = targetWp.z - curPos.z;
        const dist = Math.hypot(dx, dz);
        const inColdDoorTransit = Boolean(targetWp.isDoorAlign || isNearColdDoorwayCorridor(curPos));
        const walkSpeed = inColdDoorTransit ? 1.85 : 2.15;

        const wpKey = ms.state + ':' + ms.currentWaypointIdx + ':' + targetWp.x.toFixed(2) + ',' + targetWp.z.toFixed(2);
        if (ms._wpTrackKey !== wpKey) {
          ms._wpTrackKey = wpKey;
          ms._bestWpDist = dist;
          ms._noProgressElapsed = 0;
        } else if (dist < (ms._bestWpDist !== undefined ? ms._bestWpDist : dist) - 0.04) {
          ms._bestWpDist = dist;
          ms._noProgressElapsed = 0;
        } else if (dist > 0.10) {
          ms._noProgressElapsed = (ms._noProgressElapsed || 0) + dt;
        }
        const isLastWp = ms.currentWaypointIdx >= ms.waypoints.length - 1;
        if (ms.state !== 'MERCH_WALK_TO_PALLET' && isLastWp && dist <= 0.85 && (ms._noProgressElapsed || 0) >= 1.2) {
          ms._blockedElapsed = 0;
          ms._noProgressElapsed = 0;
          ms.currentWaypointIdx = ms.waypoints.length;
          this.onMerchandiserReachedPathEnd(ms);
          return;
        }

        if (dist > 0.12) {
          const allowWestSalesDoor = Boolean(
            (ms.state === 'MERCH_PULL_TO_SALES_FLOOR' || ms.state === 'MERCH_EXIT_TO_SALES_FLOOR') &&
            curPos.x <= (SF_DOOR.approachX + 0.8) &&
            curPos.z >= 8.10 && curPos.z <= 11.10
          );
          const rigRadius = ms.hitchedPallet ? 0.48 : 0.44;
          const frontOffset = ms.hitchedPallet ? MERCH_PALLET_DIST : MERCH_JACK_DIST;
          const frontRadius = ms.hitchedPallet ? 0.68 : 0.38;
          const steer = npcAvoidance.computeSteeringStep({
            curPos: curPos,
            targetWp: targetWp,
            rigRadius,
            frontOffset,
            frontRadius,
            lookAhead: ms.hitchedPallet ? 2.15 : 1.75,
            avoidBias: ms._avoidBias || 1,
            extendedScan: (ms._blockedElapsed || 0) > 1.2,
            allowEastExit: false,
            allowWestSalesDoor,
            ignoreStatic: false,
            obstacles
          });

          if (steer.blocked && (steer.blockedByPlayer || (ms._blockedElapsed || 0) < 6.0)) {
            ms._blockedElapsed = (ms._blockedElapsed || 0) + dt;
            ms.actor.updateAnimation(false, dt);
            ms.actor.trackPlayerGaze(hooks.getPlayer().position, dt);
            return;
          }

          let moveDirX;
          let moveDirZ;
          let effectiveSpeed;
          if (steer.blocked) {
            moveDirX = dx / dist;
            moveDirZ = dz / dist;
            effectiveSpeed = walkSpeed * 0.55;
          } else {
            ms._blockedElapsed = 0;
            ms._avoidBias = steer.avoidBias || 1;
            moveDirX = steer.nextDirX;
            moveDirZ = steer.nextDirZ;
            effectiveSpeed = walkSpeed * (steer.speedScale || 1.0);
          }

          const targetYaw = Math.atan2(moveDirX, moveDirZ);
          ms.actor.mesh.rotation.y = ms.hitchedPallet
            ? rotateYawTowards(ms.actor.mesh.rotation.y, targetYaw, Math.max(0.05, dt * 5.2))
            : rotateYawTowards(ms.actor.mesh.rotation.y, targetYaw, Math.max(0.05, dt * 9.0));
          const step = Math.min(dist, effectiveSpeed * dt);
          curPos.x += moveDirX * step;
          curPos.z += moveDirZ * step;
          ms.actor.updateAnimation(true, dt);

          this.syncMerchandiserProps(ms, ms.actor.mesh.rotation.y);
        } else {
          ms._blockedElapsed = 0;
          ms.currentWaypointIdx++;
          if (ms.currentWaypointIdx >= ms.waypoints.length) {
            this.onMerchandiserReachedPathEnd(ms);
          }
        }
      },

      onMerchandiserReachedPathEnd: function (ms) {
        if (!ms) return;
        const d = ms.delivery;
        if (ms.state === 'MERCH_WALK_TO_PALLET') {
          const pal = ms.targetPallet;
          if (!pal || pallets.indexOf(pal) === -1 || pal.isHitched) {
            this.assignNextMerchandiserPallet(ms);
            return;
          }
          ms.state = 'MERCH_INSERT_FORKS';
        } else if (ms.state === 'MERCH_PULL_TO_SALES_FLOOR') {
          const pal = ms.hitchedPallet;
          ms.state = 'MERCH_STOCKING_FLOOR';
          ms._hiddenInSalesFloor = true;
          ms._stockTimer = FLOOR_STOCK_DELAY_MERCH;
          ms._activePalletRolled = true;
          if (ms.actor && ms.actor.mesh) ms.actor.mesh.visible = false;
          if (ms.handJack) ms.handJack.visible = false;
          if (pal) {
            if (pal.mesh) pal.mesh.visible = false;
            setInteractibleAttached(pal.interactible, false);
          }
          setInteractibleAttached(ms.interactible, false);

          const palletCases = (pal && pal.data && Array.isArray(pal.data.physicalBoxes) && pal.data.physicalBoxes.length > 0)
            ? pal.data.physicalBoxes.filter((b) => b && !b.flaggedOverage && !b.overageFlagged)
            : [];
          const plan = (d && global.BackstockRacks && typeof global.BackstockRacks.planOverstockForCases === 'function')
            ? global.BackstockRacks.planOverstockForCases(palletCases, d)
            : { totalCount: 0, allSpecs: [], specsByRack: {} };
          ms._overstockStops = convertPlanToStops(plan);
          ms._overstockStopIdx = 0;
        } else if (ms.state === 'MERCH_RETURN_TO_BIN') {
          const curStop = (ms._overstockStops || [])[Number(ms._overstockStopIdx) || 0];
          const targetMeta = curStop && RACK_DROP_TARGETS[curStop.rackId] ? RACK_DROP_TARGETS[curStop.rackId] : null;
          if (targetMeta && ms.actor && ms.actor.mesh) {
            ms.actor.mesh.rotation.y = targetMeta.faceYaw;
            this.syncMerchandiserProps(ms, targetMeta.faceYaw);
          }
          ms.state = 'MERCH_DROPPING_AT_BIN';
          ms._dropPauseTimer = 0.85;
        } else if (ms.state === 'MERCH_EXIT_TO_SALES_FLOOR') {
          this.despawnMerchandiser(ms, false);
        }
      },

      update: function (dt) {
        if (this.sessions.length) {
          this.sessions.slice().forEach((s) => this.updateSession(s, dt));
        }
        if (this.merchandiserSessions.length) {
          this.merchandiserSessions.slice().forEach((ms) => this.updateMerchandiserSession(ms, dt));
        }
      },

      exportState: function () {
        return {
          focusedDeliveryId: this.focusedDeliveryId || null,
          selectedWaitingIds: Array.from(this.selectedWaitingIds || []),
          sessions: (this.sessions || []).map((s) => ({
            deliveryId: s.delivery ? s.delivery.id : null,
            doorKey: s.doorKey,
            slotIdx: Number(s.slotIdx) || 0,
            insideSlotIdx: s.insideSlotIdx !== undefined ? Number(s.insideSlotIdx) : undefined,
            queueSeq: Number(s.queueSeq) || 0,
            state: s.state,
            waypoints: (s.waypoints || []).map((wp) => ({
              x: Number(wp.x) || 0,
              y: Number(wp.y) || 0,
              z: Number(wp.z) || 0
            })),
            currentWaypointIdx: Number(s.currentWaypointIdx) || 0,
            vendorHasJack: Boolean(s.vendorHasJack),
            vendorDroppedCount: Number(s.vendorDroppedCount) || 0,
            vendorHitchedPalletId: s.vendorHitchedPallet && s.vendorHitchedPallet.data ? (s.vendorHitchedPallet.data.id || null) : null,
            driverPos: s.driver && s.driver.mesh ? {
              x: Number(s.driver.mesh.position.x) || 0,
              y: Number(s.driver.mesh.position.y) || 0,
              z: Number(s.driver.mesh.position.z) || 0
            } : null,
            driverYaw: s.driver && s.driver.mesh ? (Number(s.driver.mesh.rotation.y) || 0) : -Math.PI / 2,
            cartPos: s.cart && s.cart.mesh ? {
              x: Number(s.cart.mesh.position.x) || 0,
              y: Number(s.cart.mesh.position.y) || 0,
              z: Number(s.cart.mesh.position.z) || 0
            } : null,
            cartYaw: s.cart && s.cart.mesh ? (Number(s.cart.mesh.rotation.y) || 0) : 0,
            hasCart: Boolean(s.cart),
            hasCartCargo: Boolean(s.cart && s.cart.cargoGroup),
            hasCreditTote: Boolean(s.creditTote),
            hasVendorJack: Boolean(s.vendorJack),
            vendorJackPos: s.vendorJack ? {
              x: Number(s.vendorJack.position.x) || 0,
              y: Number(s.vendorJack.position.y) || 0,
              z: Number(s.vendorJack.position.z) || 0
            } : null,
            vendorJackYaw: s.vendorJack ? (Number(s.vendorJack.rotation.y) || 0) : 0
          }))
        };
      },

      importState: function (data) {
        if (!data || typeof data !== 'object') return false;
        this.cancelPendingArrivals();
        this.clearAllSessions();

        if (window.WarehouseTrucks && typeof window.WarehouseTrucks.getNonWarehouseQueue === 'function') {
          DELIVERY_MANIFEST.length = 0;
          DELIVERY_MANIFEST.push(...window.WarehouseTrucks.getNonWarehouseQueue());
        }

        const allSched = (window.WarehouseTrucks && typeof window.WarehouseTrucks.getScheduleRows === 'function')
          ? window.WarehouseTrucks.getScheduleRows()
          : [];

        const savedSessions = Array.isArray(data.sessions) ? data.sessions : [];
        savedSessions.forEach((ss) => {
          if (!ss || !ss.deliveryId) return;
          const d = allSched.find((e) => e && e.id === ss.deliveryId) || DELIVERY_MANIFEST.find((e) => e && e.id === ss.deliveryId);
          if (!d) return;
          if (window.DSDReceipts) window.DSDReceipts.enrichDelivery(d);

          const spawnPos = ss.driverPos
            ? new THREE.Vector3(Number(ss.driverPos.x) || 0, Number(ss.driverPos.y) || 0, Number(ss.driverPos.z) || 0)
            : new THREE.Vector3(15.65, 0, 8.40);
          const spawnYaw = Number.isFinite(Number(ss.driverYaw)) ? Number(ss.driverYaw) : -Math.PI / 2;

          const driverObj = createHumanoidDriver3D({
            variant: d.type,
            name: d.driverName,
            gender: d.driverGender,
            initialPos: spawnPos,
            initialYaw: spawnYaw
          });
          if (driverObj && typeof driverObj.setOperatingJack === 'function') {
            driverObj.setOperatingJack(Boolean(ss.vendorHasJack));
          }

          const doorKey = ss.doorKey || 'SD';
          const session = {
            delivery: d,
            doorKey: doorKey,
            slotIdx: Number(ss.slotIdx) || 0,
            insideSlotIdx: ss.insideSlotIdx !== undefined ? Number(ss.insideSlotIdx) : undefined,
            queueSeq: Number(ss.queueSeq) || (_queueSeqCounter++),
            _waitTargetPos: null,
            driver: driverObj,
            cart: null,
            creditTote: null,
            vendorJack: null,
            interactible: null,
            state: ss.state || 'OUTSIDE_WAITING',
            waypoints: Array.isArray(ss.waypoints)
              ? ss.waypoints.map((wp) => new THREE.Vector3(Number(wp.x) || 0, Number(wp.y) || 0, Number(wp.z) || 0))
              : [],
            currentWaypointIdx: Number(ss.currentWaypointIdx) || 0,
            vendorHasJack: Boolean(ss.vendorHasJack),
            vendorHitchedPallet: null,
            vendorDroppedCount: Number(ss.vendorDroppedCount) || 0
          };

          session.interactible = {
            id: `driver_${d.id}`,
            type: 'driver',
            name: d.driverName,
            session: session,
            target: driverObj,
            mesh: driverObj.hitbox,
            get boxCenter() {
              return new THREE.Vector3(driverObj.mesh.position.x, 0.95, driverObj.mesh.position.z);
            },
            boxSize: new THREE.Vector3(1.1, 1.9, 1.1),
            getPrompt: () => {
              if (session.state === 'OUTSIDE_WAITING') {
                const wCount = DeliverySystem.getWaitingOutsideSessions().length;
                return wCount > 1
                  ? `[E] Speak with ${d.driverName} (${doorKey}) — View ${wCount} Waiting Outside`
                  : `[E] Speak with ${d.driverName} (${doorKey} · ${d.carrier}) — May I Come In?`;
              }
              if (session.state === 'WAITING_CHECKIN') {
                return d.type === 'warehouse'
                  ? `[E] Check In Warehouse Driver (${d.driverName} · Bay ${d.dockBay})`
                  : `[E] Review Invoice / Check In with ${d.driverName} (${doorKey} · ${d.carrier})`;
              }
              if (session.state === 'MOVING_TO_DOCK_STAND') {
                return `${d.driverName} is heading to Dock ${d.dockBay}`;
              }
              if (session.state === 'AWAITING_PLAYER_UNLOAD') {
                return `[E] Check Status with ${d.driverName} (Bay ${d.dockBay})`;
              }
              if (session.state === 'VENDOR_WAIT_DOOR_OPEN') {
                return `${d.driverName} waiting for Dock ${d.dockBay} door to open`;
              }
              if (session.state === 'WAREHOUSE_RETURNING_FOR_SIGN') {
                return `${d.driverName} walking to receiving area for BOL signature`;
              }
              if (session.state === 'WAITING_SIGN') {
                return d.type === 'warehouse'
                  ? `[E] Sign Bill of Lading (${d.driverName} · Bay ${d.dockBay})`
                  : `[E] Review & Sign Receipt (${d.carrier})`;
              }
              if (session.state === 'SD_WALK_TO_SALES_FLOOR' || session.state === 'SD_STOCKING_SALES_FLOOR') {
                return `${d.driverName} stocking sales floor (${d.carrier})`;
              }
              if (session.state === 'SD_WALK_TO_BIN_DROP' || session.state === 'SD_DROPPING_AT_BIN') {
                return `${d.driverName} dropping overstock at backstock bin`;
              }
              if (session.state === 'WALKING_TO_EXIT' || session.state === 'WAITING_EXIT') {
                if (window.DSDReceipts && !window.DSDReceipts.areAllRequiredReceiptsHanded(d)) {
                  const info = window.DSDReceipts.getPendingReceiptHandoffInfo(d);
                  if (info.heldMatchingCount > 0) {
                    return `[E] Hand Printed Receipt(s) to ${d.driverName}`;
                  }
                  return `[E] ${d.driverName} needs Printed Receipt (${info.missing.map((rn) => '#' + rn).join(', ')})`;
                }
                return `${d.driverName} waiting to exit — Open Side Door [E]`;
              }
              return `[E] Speak with ${d.driverName}`;
            },
            interact: () => {
              DeliverySystem.interactWithSession(session);
            }
          };
          interactibles.push(session.interactible);
          driverObj.hitbox.userData.interactible = session.interactible;

          if (d.type === 'sidedoor' && ss.hasCart) {
            const cartPos = ss.cartPos
              ? new THREE.Vector3(Number(ss.cartPos.x) || 0, Number(ss.cartPos.y) || 0, Number(ss.cartPos.z) || 0)
              : new THREE.Vector3(spawnPos.x + Math.sin(spawnYaw) * 1.05, 0, spawnPos.z + Math.cos(spawnYaw) * 1.05);
            session.cart = createHandCart3D(cartPos, Number.isFinite(Number(ss.cartYaw)) ? Number(ss.cartYaw) : (spawnYaw + Math.PI), d);
            if (!ss.hasCartCargo && session.cart && session.cart.cargoGroup) {
              session.cart.mesh.remove(session.cart.cargoGroup);
              session.cart.cargoGroup = null;
              session.cart.boxes.length = 0;
            } else {
              syncDeliveryBoxesVisuals(d);
            }
            if (['OUTSIDE_WAITING', 'WAITING_CHECKIN', 'WAITING_SIGN', 'WAITING_EXIT'].includes(session.state)) {
              this.syncCartToDriverHands(session);
            }
          } else if (d.dockBay) {
            bindDeliveryBoxesToBayPallets(d);
          }

          if (['SD_WALK_TO_SALES_FLOOR', 'SD_STOCKING_SALES_FLOOR', 'SD_WALK_TO_BIN_DROP', 'SD_DROPPING_AT_BIN'].includes(session.state)) {
            session._hiddenInSalesFloor = false;
            if (session.driver && session.driver.mesh) session.driver.mesh.visible = true;
            if (session.cart && session.cart.mesh) session.cart.mesh.visible = true;
            if (global.BackstockRacks && typeof global.BackstockRacks.spawnOverstockFromDelivery === 'function') {
              global.BackstockRacks.spawnOverstockFromDelivery(d);
            }
            if (session.cart && typeof session.cart.rebuildCargo === 'function') {
              session.cart.rebuildCargo([]);
            }
            this.beginPendingExit(session);
          }

          if (ss.hasCreditTote) {
            this.spawnCreditToteIfNeeded(session);
          }

          if (d.type === 'vendor_truck' && ss.hasVendorJack) {
            const ownJack = createElectricJackWorld();
            if (ss.vendorJackPos) {
              ownJack.position.set(Number(ss.vendorJackPos.x) || 0, Number(ss.vendorJackPos.y) || 0, Number(ss.vendorJackPos.z) || 0);
            }
            ownJack.rotation.y = Number(ss.vendorJackYaw) || 0;
            scene.add(ownJack);
            session.vendorJack = ownJack;
            if (ss.vendorHitchedPalletId) {
              const hp = pallets.find((p) => p && p.data && p.data.id === ss.vendorHitchedPalletId);
              if (hp) {
                session.vendorHitchedPallet = hp;
                hp.isHitched = true;
              }
            }
            if (typeof ownJack.setOperatingMode === 'function') ownJack.setOperatingMode(Boolean(ss.vendorHasJack));
            if (typeof ownJack.setLifted === 'function') ownJack.setLifted(Boolean(session.vendorHitchedPallet));
          }

          this.sessions.push(session);
        });

        this.focusedDeliveryId = data.focusedDeliveryId || null;
        this.selectedWaitingIds = new Set(Array.isArray(data.selectedWaitingIds) ? data.selectedWaitingIds : []);
        this.updateDeliveryHud();
        return true;
      }
    };

    function renderDoorQueueModal() {
      if (!dqListEl) return;
      const waiting = DeliverySystem.getWaitingOutsideSessions();
      if (dqSlotSummaryEl) {
        const whWait = DeliverySystem.getWaitingOutsideSessionsByType('warehouse').length;
        const vtWait = DeliverySystem.getWaitingOutsideSessionsByType('vendor_truck').length;
        const sdWait = DeliverySystem.getWaitingOutsideSessionsByType('sidedoor').length;
        dqSlotSummaryEl.textContent = `WAITING OUTSIDE: ${waiting.length} / 9 (WH ${whWait}/3 · VT ${vtWait}/3 · SD ${sdWait}/3)`;
      }
      const hasWh = waiting.some((s) => s.delivery && s.delivery.type === 'warehouse');
      if (dqPriorityWarnEl) {
        if (hasWh) {
          dqPriorityWarnEl.style.display = 'block';
          dqPriorityWarnEl.textContent = '★ HIGH PRIORITY WAREHOUSE TRUCK WAITING AT DOCK — PRIORITIZE CHECK-IN!';
        } else {
          dqPriorityWarnEl.style.display = 'none';
        }
      }
      if (!waiting.length) {
        dqListEl.innerHTML = '<div style="padding:18px; text-align:center; color:#94a3b8;">No drivers or vendors waiting outside the Side Door right now.</div>';
        if (dqLetSelectedBtn) dqLetSelectedBtn.disabled = true;
        if (dqLetAllBtn) dqLetAllBtn.disabled = true;
        return;
      }
      if (dqLetAllBtn) dqLetAllBtn.disabled = false;

      dqListEl.innerHTML = waiting.map((s) => {
        const d = s.delivery;
        const checked = DeliverySystem.selectedWaitingIds.has(d.id);
        const badgeCls = d.type === 'sidedoor' ? 'sd' : (d.type === 'warehouse' ? 'wh' : 'trk');
        const cargoInfo = d.type === 'warehouse'
          ? `${d.totalPallets || 0} Pallets (Dept 01)`
          : `${d.totalCases || 0} Cases (Inv #${d.invoiceNo || d.docNum})`;
        const askLine = d.type === 'sidedoor'
          ? `"Hi, I'm ${d.driverName} from ${d.carrier} with my hand cart — may I come in?"`
          : (d.type === 'warehouse'
            ? `"Apex Logistics docked at Bay ${d.dockBay} (${d.totalPallets} pallets) — may I come in?"`
            : `"${d.driverName} (${d.carrier}) docked at Bay ${d.dockBay} — may I come in to unload?"`);
        return `<div class="dq-row ${checked ? 'selected' : ''}" data-dq-id="${d.id}">` +
          `<input type="checkbox" ${checked ? 'checked' : ''} style="width:16px;height:16px;accent-color:#22c55e;cursor:pointer;">` +
          `<span class="dq-door-badge ${badgeCls}">${s.doorKey}</span>` +
          `<span style="color:#38bdf8; display:flex; align-items:center;">${getDeliveryTypeSvg(d.type)}</span>` +
          `<div>` +
          `<div style="font-size:12.5px; font-weight:800; color:#f8fafc;">${d.driverName} · <span style="color:#cbd5e1;">${d.carrier}</span></div>` +
          `<div style="font-size:11px; color:#94a3b8; margin-top:2px;">ETA ${d.etaText || '6:00 AM'} · ${cargoInfo}</div>` +
          `<div style="font-size:11px; color:#86efac; margin-top:3px; font-style:italic;">${askLine}</div>` +
          `</div>` +
          `</div>`;
      }).join('');

      dqListEl.querySelectorAll('.dq-row').forEach((row) => {
        row.addEventListener('click', (e) => {
          const id = row.getAttribute('data-dq-id');
          if (!id) return;
          if (DeliverySystem.selectedWaitingIds.has(id)) {
            DeliverySystem.selectedWaitingIds.delete(id);
          } else {
            DeliverySystem.selectedWaitingIds.add(id);
          }
          SoundSystem.playButtonClick();
          renderDoorQueueModal();
        });
      });

      const selectedCount = waiting.filter((s) => DeliverySystem.selectedWaitingIds.has(s.delivery.id)).length;
      if (dqLetSelectedBtn) {
        dqLetSelectedBtn.disabled = selectedCount === 0;
        dqLetSelectedBtn.textContent = selectedCount > 0 ? `LET SELECTED IN (${selectedCount})` : 'LET SELECTED IN';
      }
      if (dqToggleAllBtn) {
        dqToggleAllBtn.textContent = selectedCount === waiting.length ? 'CLEAR ALL' : 'SELECT ALL';
      }
    }

    function openDoorQueueModal(clickedSession) {
      const waiting = DeliverySystem.getWaitingOutsideSessions();
      if (!waiting.length) return;
      DeliverySystem.selectedWaitingIds.clear();
      if (clickedSession && clickedSession.delivery) {
        DeliverySystem.selectedWaitingIds.add(clickedSession.delivery.id);
      } else {
        DeliverySystem.selectedWaitingIds.add(waiting[0].delivery.id);
      }
      uiState.doorQueueModalOpen = true;
      if (document.exitPointerLock) document.exitPointerLock();
      renderDoorQueueModal();
      if (doorQueueModal) doorQueueModal.classList.add('active');
      hooks.syncPhase2ContainerClasses();
      SoundSystem.playButtonClick();
    }

    function closeDoorQueueModal(silent) {
      const wasOpen = uiState.doorQueueModalOpen;
      uiState.doorQueueModalOpen = false;
      if (doorQueueModal) doorQueueModal.classList.remove('active');
      hooks.syncPhase2ContainerClasses();
      if (wasOpen && !silent) {
        SoundSystem.playButtonClick();
      }
    }

    if (dqCloseBtn) {
      dqCloseBtn.addEventListener('click', () => {
        closeDoorQueueModal();
      });
    }
    if (dqToggleAllBtn) {
      dqToggleAllBtn.addEventListener('click', () => {
        const waiting = DeliverySystem.getWaitingOutsideSessions();
        const allSelected = waiting.length > 0 && waiting.every((s) => DeliverySystem.selectedWaitingIds.has(s.delivery.id));
        DeliverySystem.selectedWaitingIds.clear();
        if (!allSelected) {
          waiting.forEach((s) => DeliverySystem.selectedWaitingIds.add(s.delivery.id));
        }
        SoundSystem.playButtonClick();
        renderDoorQueueModal();
      });
    }
    if (dqLetSelectedBtn) {
      dqLetSelectedBtn.addEventListener('click', () => {
        const ids = Array.from(DeliverySystem.selectedWaitingIds);
        closeDoorQueueModal(true);
        DeliverySystem.letSelectedIn(ids);
        SoundSystem.playSuccessChime();
      });
    }
    if (dqLetAllBtn) {
      dqLetAllBtn.addEventListener('click', () => {
        const ids = DeliverySystem.getWaitingOutsideSessions().map((s) => s.delivery.id);
        closeDoorQueueModal(true);
        DeliverySystem.letSelectedIn(ids);
        SoundSystem.playSuccessChime();
      });
    }


    return {
      DELIVERY_MANIFEST,
      DeliverySystem,
      renderInvoiceDocument,
      openInvoice,
      closeInvoice,
      openWarehouseBol,
      closeWarehouseBol,
      exitOverageFlagMode,
      closeShortageQtyModal,
      openSideDoor,
      closeSideDoor,
      renderPendingDeliveriesPanel,
      togglePendingDeliveriesPanel,
      renderDoorQueueModal,
      openDoorQueueModal,
      closeDoorQueueModal,
      btnToggleScannerFromInv
    };
  }

  global.WarehouseDelivery = {
    createController
  };
})(window);
