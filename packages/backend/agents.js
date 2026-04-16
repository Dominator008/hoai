import { ethers } from "ethers";

const ACTIVE_POWERS = new Set(["USA", "Germany", "USSR", "Poland", "China"]);

const RIVALS = {
  "Germany": ["France", "Poland", "USSR", "UK"],
  "USA":     ["Germany", "USSR"],
  "USSR":    ["Germany", "Poland"],
  "Poland":  ["Germany"],
  "China":   ["Germany"],
};

export class AgentManager {
  constructor(apiKey, engine) {
    this.engine = engine;
    this.personalities = {
      "Germany": { bias: { TANK: 1.5, INF: 1.0, FLEET: 0.5 } },
      "USA":     { bias: { TANK: 0.8, INF: 1.0, FLEET: 1.8 } },
      "USSR":    { bias: { TANK: 1.0, INF: 2.0, FLEET: 0.2 } },
      "Poland":  { bias: { TANK: 0.9, INF: 1.6, FLEET: 0.1 } },
      "China":   { bias: { TANK: 0.5, INF: 2.5, FLEET: 0.1 } },
    };
  }


  async runAgentTurn(countryName) {
    const country = this.engine.countries[countryName];
    if (!country) return;
    const personality = this.personalities[countryName] || { bias: { TANK: 1, INF: 1, FLEET: 1 } };

    // 1. Calculate Utility for BUILD
    let bestBuild = null;
    let maxBuildUtility = 0;
    const buildOptions = [
      { type: "INF" },
      { type: "TANK" },
      { type: "FLEET" }
    ];

    for (const opt of buildOptions) {
      if (this.engine.canBuildUnit(countryName, opt.type)) {
        const utility = (personality.bias[opt.type] || 1.0) * 40;
        if (utility > maxBuildUtility) {
          maxBuildUtility = utility;
          bestBuild = opt.type;
        }
      }
    }

    // 2. Calculate Utility for MOVE/EXPAND
    let bestMove = null;
    let maxMoveUtility = 0;
    for (const unit of country.units) {
      if (unit.target === null && unit.status !== "engaged") {
        const prov = this.engine.provinces[unit.location];
        if (!prov) continue;
        const neighbors = prov.neighbors || [];
        for (const nId of neighbors) {
          const targetProv = this.engine.provinces[nId];
          if (!targetProv) continue;
          let score = 20;

          // Terrain Check
          if (unit.type === "FLEET" && targetProv.type !== "SEA") continue;
          if (unit.type !== "FLEET" && targetProv.type === "SEA") continue;
          if (targetProv.owner && this.engine.sameFaction(countryName, targetProv.owner)) continue;

          if (targetProv.owner === null) score += 30; // Prioritize expansion
          if (targetProv.owner !== countryName && targetProv.owner !== null) {
            score += 50; // Prioritize attack
            // Rivalry bonus
            if (RIVALS[countryName]?.includes(targetProv.owner)) score += 30;
          }

          if (score > maxMoveUtility) {
            maxMoveUtility = score;
            bestMove = { unitId: unit.id, targetId: nId };
          }
        }
      }
    }

    // DECISION: commit-reveal through ActionManager
    if (maxBuildUtility >= maxMoveUtility && bestBuild) {
      console.log(`[Utility AI] ${countryName} decides to BUILD ${bestBuild}.`);
      await this.engine.submitAction(countryName, "BUILD", { type: bestBuild });
    } else if (bestMove) {
      console.log(`[Utility AI] ${countryName} decides to MOVE Unit ${bestMove.unitId} to ${this.engine.provinces[bestMove.targetId]?.name}.`);
      await this.engine.submitAction(countryName, "MOVE", bestMove);
    }

    // 3. Handle Trading and Battles
    await this.handleTrading(countryName);
    await this.handleBattles(countryName);
  }

  async handleTrading(countryName) {
    const country = this.engine.countries[countryName];
    const { OIL, STEEL, MANPOWER } = country.resources;
    const total = OIL + STEEL + MANPOWER;
    if (total < 100) return;
    const oilPct = OIL / total, steelPct = STEEL / total, manPct = MANPOWER / total;

    // Liquidity provision: countries with large surpluses deepen the pools
    if (OIL > 300 && STEEL > 200 && Math.random() < 0.25) {
      const oilAmt = Math.floor(OIL * 0.05);
      const steelAmt = Math.floor(STEEL * 0.05);
      this.engine.addDexLiquidity(countryName, "OIL", "STEEL", oilAmt, steelAmt);
    }
    if (OIL > 200 && MANPOWER > 800 && Math.random() < 0.25) {
      const oilAmt = Math.floor(OIL * 0.04);
      const manAmt = Math.floor(MANPOWER * 0.04);
      this.engine.addDexLiquidity(countryName, "OIL", "MANPOWER", oilAmt, manAmt);
    }

    // DEX swaps: rebalance toward ~25% OIL, ~35% STEEL, ~40% MANPOWER
    let swapped = false;
    if (oilPct > 0.35 && steelPct < 0.30) {
      const amt = Math.max(20, Math.floor(OIL * 0.12));
      swapped = this.engine.executeDexSwap(countryName, "OIL", "STEEL", amt);
    }
    if (!swapped && steelPct > 0.45 && oilPct < 0.20) {
      const amt = Math.max(20, Math.floor(STEEL * 0.10));
      swapped = this.engine.executeDexSwap(countryName, "STEEL", "OIL", amt);
    }
    if (!swapped && oilPct > 0.30 && manPct < 0.35) {
      const amt = Math.max(15, Math.floor(OIL * 0.08));
      swapped = this.engine.executeDexSwap(countryName, "OIL", "MANPOWER", amt);
    }
    if (!swapped && steelPct > 0.40 && manPct < 0.30) {
      const amt = Math.max(15, Math.floor(STEEL * 0.08));
      swapped = this.engine.executeDexSwap(countryName, "STEEL", "MANPOWER", amt);
    }
    if (!swapped && manPct > 0.55 && steelPct < 0.25) {
      const amt = Math.max(30, Math.floor(MANPOWER * 0.06));
      swapped = this.engine.executeDexSwap(countryName, "MANPOWER", "STEEL", amt);
    }
    if (!swapped && manPct > 0.50 && oilPct < 0.15) {
      const amt = Math.max(30, Math.floor(MANPOWER * 0.06));
      this.engine.executeDexSwap(countryName, "MANPOWER", "OIL", amt);
    }

    // Atomic swaps with faction allies — generous thresholds
    const faction = this.engine.getFaction(countryName);
    if (!faction) return;
    for (const [allyName, ally] of Object.entries(this.engine.countries)) {
      if (allyName === countryName || this.engine.getFaction(allyName) !== faction) continue;
      if (!ally.active) continue;
      const allyTotal = ally.resources.OIL + ally.resources.STEEL + ally.resources.MANPOWER;
      if (allyTotal < 50) continue;

      // Send surplus OIL for STEEL
      if (OIL > 150 && ally.resources.STEEL > 100 && oilPct > 0.30) {
        const give = Math.max(20, Math.floor(OIL * 0.08));
        const get = Math.max(10, Math.floor(ally.resources.STEEL * 0.06));
        this.engine.executeAtomicSwap(countryName, allyName, "OIL", give, "STEEL", get);
        return;
      }
      // Send surplus STEEL for MANPOWER
      if (STEEL > 200 && ally.resources.MANPOWER > 500 && steelPct > 0.35) {
        const give = Math.max(15, Math.floor(STEEL * 0.06));
        const get = Math.max(40, Math.floor(ally.resources.MANPOWER * 0.04));
        this.engine.executeAtomicSwap(countryName, allyName, "STEEL", give, "MANPOWER", get);
        return;
      }
      // Send surplus MANPOWER for OIL
      if (MANPOWER > 1000 && ally.resources.OIL > 50 && manPct > 0.45) {
        const give = Math.max(50, Math.floor(MANPOWER * 0.05));
        const get = Math.max(10, Math.floor(ally.resources.OIL * 0.06));
        this.engine.executeAtomicSwap(countryName, allyName, "MANPOWER", give, "OIL", get);
        return;
      }
    }
  }

  async handleBattles(countryName) {
    // Participate in commit-reveal for all active battles where the country is involved
    for (const [provinceId, battle] of Object.entries(this.engine.battles)) {
      if (battle.attacker === countryName || battle.defender === countryName) {
        const channel = this.engine.battleChannels[provinceId];
        if (channel && channel.active) {
          const secret = ethers.randomBytes(32);
          const hash = ethers.keccak256(secret);
          await this.engine.submitBattleCommitment(provinceId, countryName, hash);
          await this.engine.revealBattleSecret(provinceId, countryName, secret);
        }
      }
    }
  }
}

export { ACTIVE_POWERS };
