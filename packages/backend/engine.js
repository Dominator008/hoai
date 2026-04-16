import { ethers } from "ethers";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { readFileSync } from "fs";

const ACTIVE_POWERS = new Set(["USA", "Germany", "USSR", "Poland", "China"]);
const UNIT_COSTS = {
  INF: { MANPOWER: 220, STEEL: 8, OIL: 0 },
  MECH: { MANPOWER: 200, STEEL: 28, OIL: 12 },
  TANK: { MANPOWER: 180, STEEL: 60, OIL: 25 },
  FLEET: { MANPOWER: 360, STEEL: 120, OIL: 60 },
  GARRISON: { MANPOWER: 0, STEEL: 0, OIL: 0 },
};
const BATTLE_DAMAGE = {
  INF: 3,
  MECH: 4,
  TANK: 4,
  FLEET: 4,
  GARRISON: 2,
};
const MAX_UNITS_PER_PROVINCE = {
  LAND: 5,
  SEA: 3,
};
const BUILD_COOLDOWN_MS = 45000;
const COUNTRY_FACTIONS = {
  USA: "Allies",
  Poland: "Allies",
  Germany: "Axis",
  USSR: "Comintern",
  China: "Comintern",
};
const NON_NAVAL_SEA_NAME_PATTERN = /\b(river|lake|lagoon|reef)\b/i;
const ordinalize = (value) => {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  const mod10 = value % 10;
  if (mod10 === 1) return `${value}st`;
  if (mod10 === 2) return `${value}nd`;
  if (mod10 === 3) return `${value}rd`;
  return `${value}th`;
};
const UNIT_NAME_TEMPLATES = {
  USA: {
    INF: "Infantry Division",
    MECH: "Mechanized Division",
    TANK: "Armored Division",
    FLEET: "Naval Task Force",
    GARRISON: "Infantry Division",
  },
  Germany: {
    INF: "Infanterie-Division",
    MECH: "Panzergrenadier-Division",
    TANK: "Schwere Panzer-Division",
    FLEET: "Kriegsmarine Kampfgruppe",
    GARRISON: "Sicherungs-Division",
  },
  USSR: {
    INF: "Strelkovaya Diviziya",
    MECH: "Gvardeyskaya Motostrelkovaya Diviziya",
    TANK: "Tankovaya Diviziya",
    FLEET: "Eskadra",
    GARRISON: "Strelkovaya Diviziya",
  },
  Poland: {
    INF: "Dywizja Piechoty",
    MECH: "Dywizja Zmotoryzowana",
    TANK: "Dywizja Pancerna",
    FLEET: "Flotylla Morska",
    GARRISON: "Dywizja Piechoty",
  },
  China: {
    INF: "Bubingshi",
    MECH: "Jixiehua Shi",
    TANK: "Zhuangjia Shi",
    FLEET: "Jiandui",
    GARRISON: "Bubingshi",
  },
  Netherlands: {
    INF: "Infanteriedivisie",
    MECH: "Gemechaniseerde Divisie",
    TANK: "Zware Pantserdivisie",
    FLEET: "Vlooteskader",
    GARRISON: "Infanteriedivisie",
  },
  Belgium: {
    INF: "Infanteriedivisie",
    MECH: "Gemotoriseerde Divisie",
    TANK: "Pantserdivisie",
    FLEET: "Eskader",
    GARRISON: "Infanteriedivisie",
  },
  France: {
    INF: "Division d'Infanterie",
    MECH: "Division Motorisee",
    TANK: "Division Cuirassee",
    FLEET: "Escadre",
    GARRISON: "Division d'Infanterie",
  },
  Italy: {
    INF: "Divisione di Fanteria",
    MECH: "Divisione Motorizzata",
    TANK: "Divisione Corazzata",
    FLEET: "Squadra Navale",
    GARRISON: "Divisione di Fanteria",
  },
  Spain: {
    INF: "Division de Infanteria",
    MECH: "Division Motorizada",
    TANK: "Division Acorazada",
    FLEET: "Escuadra Naval",
    GARRISON: "Division de Infanteria",
  },
  Portugal: {
    INF: "Divisao de Infantaria",
    MECH: "Divisao Motorizada",
    TANK: "Divisao Blindada",
    FLEET: "Esquadra Naval",
    GARRISON: "Divisao de Infantaria",
  },
};

export class GameEngine {
  constructor(providerUrl, oilAddr, steelAddr, manpowerAddr, tradeAddr, mapAddr, armyAddr, battleChannelAddr, dexAddr, enginePrivateKey, agentPrivateKeys, geminiKey) {
    this.provider = new ethers.JsonRpcProvider(providerUrl);
    this.oilContract = oilAddr;
    this.steelContract = steelAddr;
    this.manpowerContract = manpowerAddr;
    this.tradeManager = tradeAddr;
    this.worldMapContract = mapAddr;
    this.actionManagerContract = armyAddr;
    this.battleChannelContract = battleChannelAddr;
    this.dexContract = dexAddr;
    
    // The "Engine" signer for referee actions (e.g. world events)
    this.engineSigner = new ethers.Wallet(enginePrivateKey, this.provider);
    
    // Map of country name -> signer
    this.agentSigners = {};
    for (const [countryName, pk] of Object.entries(agentPrivateKeys)) {
      this.agentSigners[countryName] = new ethers.Wallet(pk, this.provider);
    }

    this.txQueue = [];
    this.currentNonces = {}; // Track nonces per signer address
    this._txChains = {}; // Track promise chains per signer address
    this.nextUnitId = 1000;
    this.lastBuildTime = {};
    this.unitNameSequence = {};

    this.battleChannels = {};
    this.battleCommitments = {};
    this.atomicSwaps = {};
    this.tradeLog = [];
    // In-memory AMM pools: OIL is the base token, pairs with STEEL and MANPOWER
    this.dexPools = {
      "OIL/STEEL":    { base: 5000, quote: 4000 },   // 1 OIL ~ 0.8 STEEL
      "OIL/MANPOWER": { base: 3000, quote: 15000 },   // 1 OIL ~ 5 MANPOWER
    };

    this.genAI = geminiKey ? new GoogleGenerativeAI(geminiKey) : null;
    this.director = this.genAI ? this.genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" }) : null;

    this.battles = {};
    this.spottedUnits = {};
    this.actionNonces = {};
    this.worldEvents = [
      {
        title: "London Naval Treaty Review",
        description: "Global powers gather to discuss naval tonnage limits. The UK begins a major modernization of the Royal Navy to maintain the balance of power.",
        effects: { country: "UK", stat: "STEEL", modifier: 1.2 },
        timestamp: Date.now() - 60000,
      },
      {
        title: "Industrial Modernization in the Rhineland",
        description: "New efficiency mandates in German steel mills have resulted in a significant increase in production capacity for the upcoming quarter.",
        effects: { country: "Germany", stat: "STEEL", modifier: 1.5 },
        timestamp: Date.now() - 120000,
      },
    ];
    this.provinces = JSON.parse(readFileSync(new URL("./data/provinces.json", import.meta.url), "utf-8"));

    const majorPowerBasics = {
      USA: { resources: { OIL: 1000, STEEL: 500, MANPOWER: 5000 } },
      Germany: { resources: { OIL: 200, STEEL: 2000, MANPOWER: 3000 } },
      USSR: { resources: { OIL: 800, STEEL: 1000, MANPOWER: 8000 } },
      Poland: { resources: { OIL: 80, STEEL: 700, MANPOWER: 2400 } },
      China: { resources: { OIL: 120, STEEL: 900, MANPOWER: 6500 } },
    };
    const neutralDefaults = { OIL: 150, STEEL: 250, MANPOWER: 1500 };

    this.countries = {};
    const uniqueOwners = new Set();
    for (const province of Object.values(this.provinces)) {
      if (province.type === "LAND" && province.owner) uniqueOwners.add(province.owner);
    }
    for (const name of uniqueOwners) {
      if (majorPowerBasics[name]) {
        const address = this.agentSigners[name]?.address || ethers.ZeroAddress;
        this.countries[name] = { address, ...majorPowerBasics[name], units: [], active: true };
      } else {
        const address = ethers.getAddress(`0x${ethers.keccak256(ethers.toUtf8Bytes(`hoi:${name}`)).slice(-40)}`);
        this.countries[name] = { address, resources: { ...neutralDefaults }, units: [], active: false };
      }
    }

    console.log(`[Engine] Loaded ${Object.keys(this.provinces).length} provinces, ${uniqueOwners.size} countries (${[...uniqueOwners].filter((name) => ACTIVE_POWERS.has(name)).length} active)`);
  }

  async fundAgentWallets() {
    const target = ethers.parseEther("100");
    for (const [name, signer] of Object.entries(this.agentSigners)) {
      const balance = await this.provider.getBalance(signer.address);
      if (balance < ethers.parseEther("1")) {
        await this.provider.send("anvil_setBalance", [signer.address, ethers.toBeHex(target)]);
        console.log(`[Engine] Funded ${name} (${signer.address})`);
      }
    }
  }

  _tokenAddr(resource) {
    if (resource === "OIL") return this.oilContract;
    if (resource === "STEEL") return this.steelContract;
    return this.manpowerContract;
  }

  _toWei(amount) {
    return ethers.parseUnits(String(amount), 18);
  }

  async initializeOnChainEconomy() {
    const mintAmount = this._toWei(1000000);
    const maxApproval = ethers.MaxUint256;
    const tokens = [this.oilContract, this.steelContract, this.manpowerContract];
    const spenders = [this.dexContract, this.tradeManager].filter(a => a !== ethers.ZeroAddress);
    const mintAbi = ["function mint(address to, uint256 amount) external"];
    const approveAbi = ["function approve(address spender, uint256 amount) external returns (bool)"];

    console.log("[Engine] Initializing on-chain economy...");

    // Mint tokens to all agents + engine signer (all mints chain on engineSigner)
    const allRecipients = [
      ...Object.values(this.agentSigners).map(s => s.address),
      this.engineSigner.address,
    ];
    for (const tokenAddr of tokens) {
      for (const recipient of allRecipients) {
        this._sendTx(this.engineSigner, (nonce) => {
          const token = new ethers.Contract(tokenAddr, mintAbi, this.engineSigner);
          return token.mint(recipient, mintAmount, { nonce });
        });
      }
    }
    await this._txChains[this.engineSigner.address];

    // Each signer approves DEX + TradeManager for all tokens (parallel across signers)
    const allSigners = [...Object.values(this.agentSigners), this.engineSigner];
    for (const signer of allSigners) {
      for (const tokenAddr of tokens) {
        for (const spender of spenders) {
          this._sendTx(signer, (nonce) => {
            const token = new ethers.Contract(tokenAddr, approveAbi, signer);
            return token.approve(spender, maxApproval, { nonce });
          });
        }
      }
    }
    await Promise.all(allSigners.map(s => this._txChains[s.address]));

    // Seed DEX liquidity pools
    if (this.dexContract !== ethers.ZeroAddress) {
      const dexAbi = ["function addLiquidity(address token, uint256 amount, uint256 baseAmount) external"];
      await this._sendTx(this.engineSigner, (nonce) => {
        const dex = new ethers.Contract(this.dexContract, dexAbi, this.engineSigner);
        return dex.addLiquidity(this.steelContract, this._toWei(4000), this._toWei(5000), { nonce });
      });
      await this._sendTx(this.engineSigner, (nonce) => {
        const dex = new ethers.Contract(this.dexContract, dexAbi, this.engineSigner);
        return dex.addLiquidity(this.manpowerContract, this._toWei(15000), this._toWei(3000), { nonce });
      });
    }

    console.log("[Engine] On-chain economy ready: tokens minted, approvals set, DEX liquidity seeded");
  }

  numericId(stringId) {
    return BigInt(ethers.keccak256(ethers.toUtf8Bytes(stringId)).slice(0, 18));
  }

  getFaction(countryName) {
    return COUNTRY_FACTIONS[countryName] || null;
  }

  sameFaction(countryA, countryB) {
    if (!countryA || !countryB) return false;
    const factionA = this.getFaction(countryA);
    const factionB = this.getFaction(countryB);
    return Boolean(factionA && factionB && factionA === factionB);
  }

  isHostile(countryA, countryB) {
    if (!countryA || !countryB || countryA === countryB) return false;
    return !this.sameFaction(countryA, countryB);
  }

  createUnit(countryName, type, location, overrides = {}) {
    const unitName = overrides.name || this.generateUnitName(countryName, type);
    const unit = {
      id: this.nextUnitId++,
      type,
      name: unitName,
      location,
      target: null,
      progress: 0,
      strength: 100,
      org: 100,
      status: "idle",
      battleId: null,
      ...overrides,
    };
    this.countries[countryName].units.push(unit);
    return unit;
  }

  generateUnitName(countryName, type) {
    const sequence = (this.unitNameSequence[countryName] || 0) + 1;
    this.unitNameSequence[countryName] = sequence;
    const typeLabel = UNIT_NAME_TEMPLATES[countryName]?.[type] || UNIT_NAME_TEMPLATES.USA[type] || type;
    return `${ordinalize(sequence)} ${typeLabel}`;
  }

  getUnitsAtLocation(location, countryName = null) {
    const result = [];
    for (const [name, country] of Object.entries(this.countries)) {
      if (countryName && name !== countryName) continue;
      for (const unit of country.units) {
        if (unit.location === location) result.push({ country: name, unit });
      }
    }
    return result;
  }

  getProvinceUnitCap(provinceId) {
    const province = this.provinces[provinceId];
    if (!province) return 0;
    return province.type === "SEA" ? MAX_UNITS_PER_PROVINCE.SEA : MAX_UNITS_PER_PROVINCE.LAND;
  }

  countUnitsAtLocation(provinceId, countryName = null) {
    return this.getUnitsAtLocation(provinceId, countryName).length;
  }

  canProvinceAcceptUnit(provinceId, unitType) {
    const province = this.provinces[provinceId];
    if (!province) return false;
    if (unitType === "FLEET" && !this.isNavigableSeaProvince(provinceId)) return false;
    if (unitType !== "FLEET" && province.type !== "LAND") return false;
    return this.countUnitsAtLocation(provinceId, null) < this.getProvinceUnitCap(provinceId);
  }

  getBuildSpawnCandidates(countryName, type) {
    if (type === "FLEET") {
      const candidates = [];
      for (const [provinceId, province] of Object.entries(this.provinces)) {
        if (province.type !== "LAND" || province.owner !== countryName) continue;
        for (const neighborId of province.neighbors || []) {
          if (this.isNavigableSeaProvince(neighborId) && this.canProvinceAcceptUnit(neighborId, type)) {
            candidates.push(neighborId);
          }
        }
      }
      return [...new Set(candidates)];
    }

    return Object.entries(this.provinces)
      .filter(([provinceId, province]) => province.type === "LAND" && province.owner === countryName && this.canProvinceAcceptUnit(provinceId, type))
      .map(([provinceId]) => provinceId);
  }

  pickSpawnProvince(countryName, type) {
    const candidates = this.getBuildSpawnCandidates(countryName, type);
    if (candidates.length === 0) return null;

    return candidates
      .map((provinceId) => ({
        provinceId,
        unitCount: this.countUnitsAtLocation(provinceId, countryName),
      }))
      .sort((a, b) => a.unitCount - b.unitCount || a.provinceId.localeCompare(b.provinceId))[0].provinceId;
  }

  canBuildUnit(countryName, type) {
    const country = this.countries[countryName];
    const cost = UNIT_COSTS[type];
    if (!country || !cost) return false;

    const sinceLastBuild = Date.now() - (this.lastBuildTime[countryName] || 0);
    if (sinceLastBuild < BUILD_COOLDOWN_MS) return false;

    if (country.resources.MANPOWER < cost.MANPOWER || country.resources.STEEL < cost.STEEL || country.resources.OIL < cost.OIL) {
      return false;
    }

    return this.pickSpawnProvince(countryName, type) !== null;
  }

  getUnitById(countryName, unitId) {
    return this.countries[countryName]?.units.find((unit) => unit.id === unitId) || null;
  }

  removeDestroyedUnits() {
    for (const country of Object.values(this.countries)) {
      country.units = country.units.filter((unit) => unit.strength > 0);
    }
  }

  ensureSeaOwnershipForFleet(unit, countryName) {
    const province = this.provinces[unit.location];
    if (province?.type === "SEA") {
      province.owner = countryName;
    }
  }

  isNavigableSeaProvince(provinceId) {
    const province = this.provinces[provinceId];
    if (!province || province.type !== "SEA") return false;
    return !NON_NAVAL_SEA_NAME_PATTERN.test(province.name || "");
  }

  findInitialFleetSpawn(countryName) {
    const ownedLand = Object.entries(this.provinces)
      .filter(([, province]) => province.owner === countryName && province.type === "LAND")
      .map(([id, province]) => ({ id, province }));

    for (const { province } of ownedLand) {
      const seaNeighbor = (province.neighbors || []).find((neighborId) => this.isNavigableSeaProvince(neighborId));
      if (seaNeighbor) return seaNeighbor;
    }

    return null;
  }

  seedInitialBattle() {
    const germany = this.countries.Germany;
    const poland = this.countries.Poland;
    if (!germany || !poland || this.battles["pl-lb"] || !this.provinces["pl-lb"]) return;

    const germanAttackers = germany.units.filter((unit) => unit.location === "de-bb" || unit.location === "de-sn").slice(0, 2);
    if (germanAttackers.length === 0) return;

    for (const attacker of germanAttackers) {
      attacker.location = "pl-lb";
      attacker.status = "engaged";
      attacker.battleId = "pl-lb";
      attacker.target = null;
      attacker.progress = 0;
      attacker.strength = 120;
      attacker.org = 120;
    }

    const defenders = this.getUnitsAtLocation("pl-lb", "Poland")
      .map(({ unit }) => unit)
      .filter((unit) => unit.strength > 0);
    if (defenders.length === 0) return;
    defenders.forEach((unit) => {
      unit.status = "engaged";
      unit.battleId = "pl-lb";
    });
    const battle = this.createBattleState("pl-lb", "Germany", "Poland");
    germanAttackers.forEach((unit) => this.upsertBattleUnit(battle.attackers, unit));
    defenders.forEach((unit) => this.upsertBattleUnit(battle.defenders, unit));
    this.refreshBattleSnapshot(battle);
    this.battles["pl-lb"] = battle;
  }

  async initializeAgents() {
    for (const countryName of ACTIVE_POWERS) {
      if (!this.countries[countryName]) continue;

      const ownedLand = Object.entries(this.provinces)
        .filter(([, province]) => province.owner === countryName && province.type === "LAND")
        .map(([id]) => id);

      if (ownedLand.length > 0) {
        let preferredStarts = [ownedLand[0]];
        if (countryName === "Germany") {
          preferredStarts = ["de-bb", "de-sn", "de-mv", "de-ni"];
        } else if (countryName === "Poland") {
          preferredStarts = ["pl-lb", "pl-zp", "pl-wp", "pl-ds"];
        } else if (countryName === "China") {
          preferredStarts = ["cn-bj", "cn-he", "cn-sd", "cn-ha"];
        } else if (countryName === "USSR") {
          preferredStarts = ["ru-mow", "ru-spe", "ru-kgd", "ru-ros"];
        } else if (countryName === "USA") {
          preferredStarts = ["us-dc", "us-ny", "us-tx", "us-ca"];
        }

        const startingProvinces = preferredStarts
          .map((provinceId) => ownedLand.find((ownedId) => ownedId === provinceId))
          .filter(Boolean);
        if (startingProvinces.length === 0) startingProvinces.push(ownedLand[0]);

        startingProvinces.forEach((provinceId, index) => {
          let unitType = index === 0 && countryName !== "USSR" ? "TANK" : "INF";
          if (countryName === "Germany" && index > 0 && index < 3) unitType = "MECH";
          this.createUnit(countryName, unitType, provinceId, { strength: 110, org: 110 });
        });
      }

      if (countryName === "USA") {
        const seaSpawn = this.findInitialFleetSpawn(countryName);
        if (seaSpawn) {
          const fleet = this.createUnit(countryName, "FLEET", seaSpawn);
          this.ensureSeaOwnershipForFleet(fleet, countryName);
        }
      }

    }

    this.seedInitialBattle();
    this.startWorldEventDirector();
  }

  startResourceTick() {
    setInterval(async () => {
      for (const [countryName, country] of Object.entries(this.countries)) {
        for (const unit of country.units) {
          if (unit.status !== "moving" || unit.target === null) continue;

          unit.progress += 20;
          if (unit.progress < 100) continue;

          const oldLocation = unit.location;
          const targetLocation = unit.target;
          unit.location = targetLocation;
          unit.target = null;
          unit.progress = 0;

          await this.handleArrival(countryName, unit, targetLocation, oldLocation);

          if (oldLocation && this.provinces[oldLocation]?.type === "SEA") {
            const anyFleet = Object.values(this.countries).some((otherCountry) =>
              otherCountry.units.some((otherUnit) => otherUnit.location === oldLocation && otherUnit.type === "FLEET" && otherUnit.strength > 0)
            );
            if (!anyFleet) this.provinces[oldLocation].owner = null;
          }
        }
      }

      this.accrueResources();
      this.updateSpotting();
      await this.resolveBattles();
      this.removeDestroyedUnits();
    }, 5000);
  }

  updateSpotting() {
    for (const observer of Object.keys(this.countries)) {
      this.spottedUnits[observer] = [];
      const observedTerritories = Object.entries(this.provinces)
        .filter(([, province]) => province.owner === observer)
        .map(([id]) => id);
      const observedLocations = this.countries[observer].units.map((unit) => unit.location);

      for (const [targetCountry, target] of Object.entries(this.countries)) {
        if (observer === targetCountry) continue;
        for (const unit of target.units) {
          const visible =
            observedTerritories.includes(unit.location) ||
            observedLocations.some((location) => (this.provinces[location]?.neighbors || []).includes(unit.location));
          if (visible) this.spottedUnits[observer].push(unit.id);
        }
      }
    }
  }

  markBattleParticipants(battleId, unitIds, status) {
    for (const country of Object.values(this.countries)) {
      for (const unit of country.units) {
        if (unitIds.includes(unit.id)) {
          unit.status = status;
          unit.battleId = status === "engaged" ? battleId : null;
        }
      }
    }
  }

  createBattleState(provinceId, attackerCountry, defenderCountry) {
    return {
      provinceId,
      attacker: attackerCountry,
      defender: defenderCountry,
      attackers: [],
      defenders: [],
      startedAt: Date.now(),
      strengthAttacker: 0,
      strengthDefender: 0,
      attackerCount: 0,
      defenderCount: 0,
    };
  }

  refreshBattleSnapshot(battle) {
    const attackers = this.collectBattleUnits(battle.attackers);
    const defenders = this.collectBattleUnits(battle.defenders);
    battle.attacker = attackers[0]?.countryName || battle.attacker;
    battle.defender = defenders[0]?.countryName || battle.defender;
    battle.strengthAttacker = attackers.reduce((sum, { unit }) => sum + unit.strength, 0);
    battle.strengthDefender = defenders.reduce((sum, { unit }) => sum + unit.strength, 0);
    battle.attackerCount = attackers.length;
    battle.defenderCount = defenders.length;
  }

  upsertBattleUnit(sideUnits, unit) {
    if (!sideUnits.includes(unit.id)) sideUnits.push(unit.id);
  }

  async handleArrival(countryName, unit, provinceId) {
    const province = this.provinces[provinceId];
    if (!province) {
      unit.status = "idle";
      return;
    }

    const existingBattle = this.battles[provinceId];
    if (existingBattle) {
      if (province.owner === countryName) {
        this.upsertBattleUnit(existingBattle.defenders, unit);
      } else {
        this.upsertBattleUnit(existingBattle.attackers, unit);
      }
      unit.status = "engaged";
      unit.battleId = provinceId;
      this.refreshBattleSnapshot(existingBattle);
      return;
    }

    if (province.owner && this.isHostile(province.owner, countryName)) {
      const defenders = this.getUnitsAtLocation(provinceId, province.owner)
        .map(({ unit }) => unit)
        .filter((defenderUnit) => defenderUnit.strength > 0);

      if (defenders.length > 0) {
        const battle = this.createBattleState(provinceId, countryName, province.owner);
        this.upsertBattleUnit(battle.attackers, unit);
        defenders.forEach((defenderUnit) => {
          defenderUnit.status = "engaged";
          defenderUnit.battleId = provinceId;
          this.upsertBattleUnit(battle.defenders, defenderUnit);
        });
        unit.status = "engaged";
        unit.battleId = provinceId;
        this.refreshBattleSnapshot(battle);
        this.battles[provinceId] = battle;
        return;
      }
    }

    if (province.owner && this.sameFaction(province.owner, countryName)) {
      unit.status = "idle";
      unit.battleId = null;
      return;
    }

    province.owner = countryName;
    unit.status = "idle";
    unit.battleId = null;
    this.enqueueCapture(provinceId, countryName);
    if (province.type === "SEA" && unit.type === "FLEET") {
      this.ensureSeaOwnershipForFleet(unit, countryName);
    }
  }

  _sendTx(signer, buildTx) {
    const addr = signer.address;
    if (!this._txChains[addr]) this._txChains[addr] = Promise.resolve();
    
    const p = this._txChains[addr].then(async () => {
      try {
        if (this.currentNonces[addr] === undefined) {
          this.currentNonces[addr] = await this.provider.getTransactionCount(addr, "latest");
        }
        const tx = await buildTx(this.currentNonces[addr]);
        this.currentNonces[addr]++;
        return tx;
      } catch (err) {
        console.error(`[TX Error] ${addr}:`, err.message);
        this.currentNonces[addr] = await this.provider.getTransactionCount(addr, "latest");
        throw err;
      }
    });
    this._txChains[addr] = p.catch(() => {});
    return p;
  }

  enqueueCapture(provinceId, newOwnerName) {
    const country = this.countries[newOwnerName];
    this._sendTx(this.engineSigner, (nonce) => {
      const worldMap = new ethers.Contract(this.worldMapContract, ["function engineSettleCapture(uint256 id, address newOwner) external"], this.engineSigner);
      return worldMap.engineSettleCapture(this.numericId(provinceId), country.address, { nonce });
    }).catch(() => {});
  }

  collectBattleUnits(unitIds) {
    const byId = new Set(unitIds);
    const units = [];
    for (const [countryName, country] of Object.entries(this.countries)) {
      for (const unit of country.units) {
        if (byId.has(unit.id) && unit.strength > 0) {
          units.push({ countryName, unit });
        }
      }
    }
    return units;
  }

  computeSidePower(units) {
    return units.reduce((sum, { unit }) => sum + Math.max(0, unit.strength) * (BATTLE_DAMAGE[unit.type] || 10), 0);
  }

  applyDamageToSide(units, incomingPower) {
    if (units.length === 0) return;
    const perUnitDamage = Math.max(2, Math.round(incomingPower / Math.max(1, units.length * 40)));
    for (const { unit } of units) {
      unit.strength = Math.max(0, unit.strength - perUnitDamage);
      unit.org = Math.max(0, unit.org - Math.max(2, Math.round(perUnitDamage * 0.6)));
    }
  }

  async resolveBattles() {
    for (const [provinceId, battle] of Object.entries(this.battles)) {
      const channel = this.battleChannels[provinceId];
      if (!channel) {
        // Automatically open channel if missing
        await this.openBattleChannel(provinceId, battle.attacker, battle.defender);
        continue;
      }
      if (channel.status === "opening") continue;

      const round = channel.round;
      const commitments = this.battleCommitments[provinceId]?.[round];
      
      // If commitments are missing, agents haven't submitted yet. 
      // In a real hub-and-spoke, we'd wait. Here we'll simulate referee-driven progress.
      if (!commitments || !commitments[battle.attacker]?.revealed || !commitments[battle.defender]?.revealed) {
        // Simulation: referee provides defaults if agents are slow
        await this.submitBattleCommitment(provinceId, battle.attacker, ethers.keccak256(ethers.toUtf8Bytes("secret-a-" + round)));
        await this.submitBattleCommitment(provinceId, battle.defender, ethers.keccak256(ethers.toUtf8Bytes("secret-b-" + round)));
        await this.revealBattleSecret(provinceId, battle.attacker, ethers.toUtf8Bytes("secret-a-" + round));
        await this.revealBattleSecret(provinceId, battle.defender, ethers.toUtf8Bytes("secret-b-" + round));
      }

      const activeCommitments = this.battleCommitments[provinceId][round];

      const seed = ethers.solidityPackedKeccak256(
        ["bytes", "bytes"],
        [activeCommitments[battle.attacker].secret, activeCommitments[battle.defender].secret]
      );
      const randomValue = parseInt(seed.slice(2, 10), 16) % 100;
      const luckModifier = 0.5 + (randomValue / 100); // 0.5 to 1.5 luck

      const attackers = this.collectBattleUnits(battle.attackers);
      const defenders = this.collectBattleUnits(battle.defenders);

      if (attackers.length === 0 || defenders.length === 0) {
        this.finishBattle(provinceId, attackers, defenders);
        continue;
      }

      const attackerPower = this.computeSidePower(attackers) * luckModifier;
      const defenderPower = this.computeSidePower(defenders) * (2 - luckModifier);

      this.applyDamageToSide(attackers, defenderPower);
      this.applyDamageToSide(defenders, attackerPower);

      channel.round++;

      const survivingAttackers = attackers.filter(({ unit }) => unit.strength > 0);
      const survivingDefenders = defenders.filter(({ unit }) => unit.strength > 0);
      battle.attacker = survivingAttackers[0]?.countryName || battle.attacker;
      battle.defender = survivingDefenders[0]?.countryName || battle.defender;
      battle.attackers = survivingAttackers.map(({ unit }) => unit.id);
      battle.defenders = survivingDefenders.map(({ unit }) => unit.id);
      battle.strengthAttacker = survivingAttackers.reduce((sum, { unit }) => sum + unit.strength, 0);
      battle.strengthDefender = survivingDefenders.reduce((sum, { unit }) => sum + unit.strength, 0);
      battle.attackerCount = survivingAttackers.length;
      battle.defenderCount = survivingDefenders.length;
      if (survivingAttackers.length === 0 || survivingDefenders.length === 0) {
        this.finishBattle(provinceId, survivingAttackers, survivingDefenders);
        // Settle channel on chain
        const finalState = { provinceId, attackers: survivingAttackers.map(a => a.unit.id), defenders: survivingDefenders.map(d => d.unit.id) };
        const messageHash = ethers.solidityPackedKeccak256(
          ["bytes32", "bytes"],
          [channel.channelId, ethers.toUtf8Bytes(JSON.stringify(finalState))]
        );
        
        // Order must match participants exactly: channel.participants
        const sigs = [];
        for (const participantAddress of channel.participants) {
          // Find which country this address belongs to
          const countryName = Object.keys(this.countries).find(name => this.countries[name].address.toLowerCase() === participantAddress.toLowerCase());
          const signer = this.agentSigners[countryName] || this.engineSigner;
          sigs.push(await signer.signMessage(ethers.getBytes(messageHash)));
        }
        
        await this.settleBattleChannel(provinceId, finalState, sigs);
      }
    }
  }

  finishBattle(provinceId, attackers, defenders) {
    const battle = this.battles[provinceId];
    if (!battle) return;

    const attackerAlive = attackers.length > 0;
    const defenderAlive = defenders.length > 0;

    if (attackerAlive && !defenderAlive) {
      const winner = attackers[0].countryName;
      this.provinces[provinceId].owner = winner;
      this.enqueueCapture(provinceId, winner);
      for (const { unit } of attackers) {
        unit.status = "idle";
        unit.battleId = null;
      }
    } else {
      for (const { unit } of defenders) {
        unit.status = "idle";
        unit.battleId = null;
      }
    }

    for (const { unit } of [...attackers, ...defenders]) {
      if (unit.strength <= 0) continue;
      unit.status = "idle";
      unit.battleId = null;
    }

    delete this.battles[provinceId];
  }

  startWorldEventDirector() {
    if (!this.director) return;

    setInterval(async () => {
      const prompt = 'Generate ONE historically plausible HOI4 world event. JSON format: {"title":"Name","description":"Text","effects":{"country":"Name","stat":"OIL","modifier":0.5}}';
      try {
        const result = await this.director.generateContent(prompt);
        const event = JSON.parse(result.response.text());
        this.worldEvents.unshift({ ...event, timestamp: Date.now() });
      } catch {
        // Ignore transient LLM/event-generation failures.
      }
    }, 180000);
  }

  setUnitTarget(countryName, unitId, targetProvinceId) {
    const unit = this.getUnitById(countryName, unitId);
    if (!unit || unit.status === "engaged") return;

    const currentProvince = this.provinces[unit.location];
    const targetProvince = this.provinces[targetProvinceId];
    if (!currentProvince || !targetProvince) return;

    if (currentProvince.type === "LAND" && currentProvince.owner !== countryName) return;
    if (unit.type === "FLEET" && !this.isNavigableSeaProvince(targetProvinceId)) return;
    if (unit.type !== "FLEET" && targetProvince.type === "SEA") return;
    if (targetProvince.owner && this.sameFaction(countryName, targetProvince.owner) && targetProvince.owner !== countryName) return;
    if (!(currentProvince.neighbors || []).includes(targetProvinceId)) return;

    unit.target = targetProvinceId;
    unit.progress = 0;
    unit.status = "moving";
  }

  buildUnit(countryName, type) {
    const country = this.countries[countryName];
    const cost = UNIT_COSTS[type];
    if (!country || !cost || !this.canBuildUnit(countryName, type)) return;

    const spawnPoint = this.pickSpawnProvince(countryName, type);
    if (!spawnPoint) return;

    country.resources.MANPOWER -= cost.MANPOWER;
    country.resources.STEEL -= cost.STEEL;
    country.resources.OIL -= cost.OIL;
    this.lastBuildTime[countryName] = Date.now();

    const unit = this.createUnit(countryName, type, spawnPoint);
    if (type === "FLEET") this.ensureSeaOwnershipForFleet(unit, countryName);
    console.log(`[Engine] ${countryName} built ${type} at ${this.provinces[spawnPoint].name}`);
  }

  accrueResources() {
    for (const [countryName, country] of Object.entries(this.countries)) {
      const ownedCount = Object.values(this.provinces).filter((province) => province.owner === countryName).length;
      if (ownedCount === 0) continue;
      country.resources.OIL += ownedCount * 1;
      country.resources.STEEL += ownedCount * 2;
      country.resources.MANPOWER += ownedCount * 10;
    }
  }

  async commitAction(countryName, actionType, params) {
    const country = this.countries[countryName];
    if (!country) throw new Error(`Unknown country: ${countryName}`);
    const signer = this.agentSigners[countryName] || this.engineSigner;

    const secret = ethers.hexlify(ethers.randomBytes(32));
    const payload = ethers.solidityPackedKeccak256(
      ["string", "string", "bytes32"],
      [actionType, JSON.stringify(params), secret],
    );

    await this._sendTx(signer, (nonce) => {
      const actionManager = new ethers.Contract(
        this.actionManagerContract,
        ["function commitAction(bytes32 hash) external returns (uint256)"],
        signer,
      );
      return actionManager.commitAction(payload, { nonce });
    });

    const actionNonce = this.actionNonces[countryName] || 0;
    this.actionNonces[countryName] = actionNonce + 1;

    return { nonce: actionNonce, secret, hash: payload };
  }

  executeReveal(countryName, actionType, params, secret, commitHash) {
    const recomputed = ethers.solidityPackedKeccak256(
      ["string", "string", "bytes32"],
      [actionType, JSON.stringify(params), secret],
    );
    if (recomputed !== commitHash) {
      throw new Error(`Commitment mismatch for ${countryName}: expected ${commitHash}, got ${recomputed}`);
    }

    if (actionType === "BUILD") {
      this.buildUnit(countryName, params.type);
    } else if (actionType === "MOVE") {
      this.setUnitTarget(countryName, params.unitId, params.targetId);
    }
  }

  async submitAction(countryName, actionType, params) {
    const { secret, hash } = await this.commitAction(countryName, actionType, params);
    this.executeReveal(countryName, actionType, params, secret, hash);
  }

  getWorldState(observerName) {
    const provinces = Object.fromEntries(
      Object.entries(this.provinces).map(([id, province]) => [
        id,
        {
          name: province.name,
          owner: province.owner,
          type: province.type,
          x: province.x,
          y: province.y,
          neighborCount: (province.neighbors || []).filter((neighborId) =>
            province.type === "SEA"
              ? this.provinces[neighborId]?.type === "SEA"
              : this.provinces[neighborId]?.type === "LAND"
          ).length,
        },
      ])
    );

    const countries = Object.entries(this.countries).map(([name, country]) => ({
      name,
      faction: this.getFaction(name),
      resources: country.resources,
      units: country.units.filter((unit) =>
        observerName === "GOD_MODE" || name === observerName || (this.spottedUnits[observerName] || []).includes(unit.id)
      ),
    }));

    const battles = Object.fromEntries(
      Object.entries(this.battles).map(([provinceId, battle]) => [
        provinceId,
        {
          provinceId,
          attacker: battle.attacker,
          defender: battle.defender,
          attackerCount: battle.attackerCount,
          defenderCount: battle.defenderCount,
          strengthAttacker: battle.strengthAttacker,
          strengthDefender: battle.strengthDefender,
          attackers: battle.attackers,
          defenders: battle.defenders,
          channelId: battle.channelId,
        },
      ])
    );

    return {
      countries,
      provinces,
      battles,
      events: this.worldEvents || [],
      trades: this.tradeLog.slice(0, 50),
    };
  }

  logTrade(entry) {
    this.tradeLog.unshift({ ...entry, timestamp: Date.now() });
    if (this.tradeLog.length > 100) this.tradeLog.length = 100;
  }

  getDexPool(resourceA, resourceB) {
    // OIL is always the base token; route through OIL if neither is OIL
    if (resourceA === "OIL") return { key: `OIL/${resourceB}`, inIsBase: true };
    if (resourceB === "OIL") return { key: `OIL/${resourceA}`, inIsBase: false };
    return null; // STEEL<->MANPOWER routes through OIL (two hops)
  }

  getDexQuote(resourceIn, resourceOut, amountIn) {
    const direct = this.getDexPool(resourceIn, resourceOut);
    if (direct) {
      const pool = this.dexPools[direct.key];
      if (!pool) return 0;
      const [reserveIn, reserveOut] = direct.inIsBase ? [pool.base, pool.quote] : [pool.quote, pool.base];
      const amountInWithFee = amountIn * 997;
      return Math.floor((amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee));
    }
    // Two-hop: resourceIn -> OIL -> resourceOut
    const oilOut = this.getDexQuote(resourceIn, "OIL", amountIn);
    if (oilOut <= 0) return 0;
    return this.getDexQuote("OIL", resourceOut, oilOut);
  }

  executeDexSwap(countryName, resourceIn, resourceOut, amountIn) {
    const country = this.countries[countryName];
    if (!country || country.resources[resourceIn] < amountIn) return false;

    const direct = this.getDexPool(resourceIn, resourceOut);
    if (direct) {
      const pool = this.dexPools[direct.key];
      if (!pool) return false;
      const [reserveIn, reserveOut] = direct.inIsBase ? [pool.base, pool.quote] : [pool.quote, pool.base];
      const amountInWithFee = amountIn * 997;
      const amountOut = Math.floor((amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee));
      if (amountOut <= 0) return false;
      // Update in-memory pool reserves
      if (direct.inIsBase) { pool.base += amountIn; pool.quote -= amountOut; }
      else { pool.quote += amountIn; pool.base -= amountOut; }
      country.resources[resourceIn] -= amountIn;
      country.resources[resourceOut] += amountOut;
      const price = (amountOut / amountIn).toFixed(2);
      this.logTrade({ type: "DEX", from: countryName, resourceIn, amountIn, resourceOut, amountOut, price });
      console.log(`[DEX] ${countryName}: ${amountIn} ${resourceIn} -> ${amountOut} ${resourceOut} (@${price})`);
      // On-chain swap
      const signer = this.agentSigners[countryName] || this.engineSigner;
      this._sendTx(signer, (nonce) => {
        const dex = new ethers.Contract(this.dexContract, ["function swap(address tokenIn, address tokenOut, uint256 amountIn) external"], signer);
        return dex.swap(this._tokenAddr(resourceIn), this._tokenAddr(resourceOut), this._toWei(amountIn), { nonce });
      }).catch((err) => console.error(`[DEX Chain]`, err.reason || err.message));
      return true;
    }
    // Two-hop: resourceIn -> OIL -> resourceOut
    const oilOut = this.getDexQuote(resourceIn, "OIL", amountIn);
    if (oilOut <= 0) return false;
    const finalOut = this.getDexQuote("OIL", resourceOut, oilOut);
    if (finalOut <= 0) return false;
    this.executeDexSwap(countryName, resourceIn, "OIL", amountIn);
    this.executeDexSwap(countryName, "OIL", resourceOut, oilOut);
    return true;
  }

  addDexLiquidity(countryName, resourceA, resourceB, amountA, amountB) {
    const country = this.countries[countryName];
    if (!country) return false;
    if (country.resources[resourceA] < amountA || country.resources[resourceB] < amountB) return false;
    const direct = this.getDexPool(resourceA, resourceB);
    if (!direct) return false;
    const pool = this.dexPools[direct.key];
    if (!pool) return false;
    country.resources[resourceA] -= amountA;
    country.resources[resourceB] -= amountB;
    if (direct.inIsBase) { pool.base += amountA; pool.quote += amountB; }
    else { pool.base += amountB; pool.quote += amountA; }
    this.logTrade({ type: "LIQUIDITY", from: countryName, resourceA, amountA, resourceB, amountB });
    console.log(`[DEX LP] ${countryName}: +${amountA} ${resourceA}, +${amountB} ${resourceB}`);
    // On-chain addLiquidity (OIL is always base)
    const signer = this.agentSigners[countryName] || this.engineSigner;
    const [baseRes, quoteRes] = direct.inIsBase ? [resourceA, resourceB] : [resourceB, resourceA];
    const [baseAmt, quoteAmt] = direct.inIsBase ? [amountA, amountB] : [amountB, amountA];
    this._sendTx(signer, (nonce) => {
      const dex = new ethers.Contract(this.dexContract, ["function addLiquidity(address token, uint256 amount, uint256 baseAmount) external"], signer);
      return dex.addLiquidity(this._tokenAddr(quoteRes), this._toWei(quoteAmt), this._toWei(baseAmt), { nonce });
    }).catch((err) => console.error(`[DEX LP Chain]`, err.reason || err.message));
    return true;
  }

  executeAtomicSwap(initiator, participant, resourceGive, amountGive, resourceGet, amountGet) {
    const initiatorCountry = this.countries[initiator];
    const participantCountry = this.countries[participant];
    if (!initiatorCountry || !participantCountry) return false;
    if (initiatorCountry.resources[resourceGive] < amountGive) return false;
    if (participantCountry.resources[resourceGet] < amountGet) return false;
    // Update in-memory resources
    initiatorCountry.resources[resourceGive] -= amountGive;
    participantCountry.resources[resourceGive] += amountGive;
    participantCountry.resources[resourceGet] -= amountGet;
    initiatorCountry.resources[resourceGet] += amountGet;
    this.logTrade({ type: "ATOMIC_SWAP", from: initiator, to: participant, resourceGive, amountGive, resourceGet, amountGet });
    console.log(`[ATOMIC SWAP] ${initiator} gives ${amountGive} ${resourceGive} to ${participant} for ${amountGet} ${resourceGet}`);
    // On-chain atomic swap: initiate -> claim
    const secret = ethers.randomBytes(32);
    const hashLock = ethers.keccak256(secret);
    const timelock = Math.floor(Date.now() / 1000) + 3600;
    this.initiateAtomicSwap(initiator, participant, resourceGive, amountGive, hashLock, timelock)
      .then((swapId) => { if (swapId) return this.claimAtomicSwap(participant, swapId, ethers.hexlify(secret)); })
      .catch((err) => console.error(`[Atomic Swap Chain]`, err.reason || err.message));
    return true;
  }

  async openBattleChannel(provinceId, attacker, defender) {
    this.battleChannels[provinceId] = { status: "opening" };
    const participants = [this.countries[attacker].address, this.countries[defender].address];
    const provinceIdBytes32 = ethers.keccak256(ethers.toUtf8Bytes(provinceId));
    const abi = ["event ChannelOpened(bytes32 indexed channelId, address[] participants, bytes32 provinceId)", "function openChannel(address[] participants, bytes32 provinceId) external returns (bytes32)"];
    const iface = new ethers.Interface(abi);

    try {
      const txResponse = await this._sendTx(this.engineSigner, (nonce) => {
        const contract = new ethers.Contract(this.battleChannelContract, abi, this.engineSigner);
        return contract.openChannel(participants, provinceIdBytes32, { nonce });
      });

      const receipt = await txResponse.wait();
      let channelId = null;
      for (const log of receipt.logs) {
        try {
          const parsed = iface.parseLog(log);
          if (parsed.name === "ChannelOpened") {
            channelId = parsed.args.channelId;
            break;
          }
        } catch { continue; }
      }
      
      if (!channelId) throw new Error(`Failed to retrieve channelId for battle at ${provinceId}`);

      this.battleChannels[provinceId] = {
        channelId,
        participants,
        status: "active",
        active: true,
        round: 0,
      };
      return channelId;
    } catch (err) {
      console.error(`[Channel Error] Failed to open channel for ${provinceId}:`, err.message);
      delete this.battleChannels[provinceId];
      throw err;
    }
  }

  async submitBattleCommitment(provinceId, countryName, hash) {
    if (!this.battleCommitments[provinceId]) this.battleCommitments[provinceId] = {};
    if (!this.battleCommitments[provinceId][this.battleChannels[provinceId].round]) {
      this.battleCommitments[provinceId][this.battleChannels[provinceId].round] = {};
    }
    this.battleCommitments[provinceId][this.battleChannels[provinceId].round][countryName] = { hash, revealed: false };
  }

  async revealBattleSecret(provinceId, countryName, secret) {
    const round = this.battleChannels[provinceId].round;
    const commitment = this.battleCommitments[provinceId][round][countryName];
    if (ethers.keccak256(secret) !== commitment.hash) throw new Error("Invalid secret reveal");
    commitment.secret = secret;
    commitment.revealed = true;
  }

  async settleBattleChannel(provinceId, finalState, signatures) {
    const channelId = this.battleChannels[provinceId].channelId;
    await this._sendTx(this.engineSigner, (nonce) => {
      const contract = new ethers.Contract(this.battleChannelContract, ["function settleChannel(bytes32 channelId, bytes finalState, bytes[] signatures) external"], this.engineSigner);
      return contract.settleChannel(channelId, ethers.toUtf8Bytes(JSON.stringify(finalState)), signatures, { nonce });
    });
    delete this.battleChannels[provinceId];
  }

  async initiateAtomicSwap(initiator, participant, resource, amount, hashLock, timelock) {
    const token = resource === "OIL" ? this.oilContract : (resource === "STEEL" ? this.steelContract : this.manpowerContract);
    const signer = this.agentSigners[initiator] || this.engineSigner;
    const abi = ["event SwapInitiated(bytes32 indexed swapId, address indexed initiator, address participant, address token, uint256 amount, bytes32 hashLock, uint256 timelock)", "function initiateSwap(address participant, address token, uint256 amount, bytes32 hashLock, uint256 timelock) external returns (bytes32)"];
    const iface = new ethers.Interface(abi);

    const tx = await this._sendTx(signer, (nonce) => {
      const contract = new ethers.Contract(this.tradeManager, abi, signer);
      return contract.initiateSwap(this.countries[participant].address, token, this._toWei(amount), hashLock, timelock, { nonce });
    });
    const receipt = await tx.wait();
    let swapId = null;
    for (const log of receipt.logs) {
      try {
        const parsed = iface.parseLog(log);
        if (parsed.name === "SwapInitiated") {
          swapId = parsed.args.swapId;
          break;
        }
      } catch { continue; }
    }
    return swapId;
  }

  async claimAtomicSwap(claimer, swapId, secret) {
    const signer = this.agentSigners[claimer] || this.engineSigner;
    await this._sendTx(signer, (nonce) => {
      const contract = new ethers.Contract(this.tradeManager, ["function claimSwap(bytes32 swapId, bytes32 secret) external"], signer);
      return contract.claimSwap(swapId, secret, { nonce });
    });
  }

  async swapOnDex(countryName, tokenInName, tokenOutName, amountIn) {
    const tokenIn = tokenInName === "OIL" ? this.oilContract : (tokenInName === "STEEL" ? this.steelContract : this.manpowerContract);
    const tokenOut = tokenOutName === "OIL" ? this.oilContract : (tokenOutName === "STEEL" ? this.steelContract : this.manpowerContract);
    const signer = this.agentSigners[countryName] || this.engineSigner;
    
    await this._sendTx(signer, (nonce) => {
      const contract = new ethers.Contract(this.dexContract, ["function swap(address tokenIn, address tokenOut, uint256 amountIn) external"], signer);
      return contract.swap(tokenIn, tokenOut, amountIn, { nonce });
    });
  }
}
