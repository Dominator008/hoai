import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { GameEngine } from './engine.js';
import { AgentManager, ACTIVE_POWERS } from './agents.js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// Unified Contract Addresses
const OIL_ADDR = process.env.OIL_ADDR;
const STEEL_ADDR = process.env.STEEL_ADDR;
const MANPOWER_ADDR = process.env.MANPOWER_ADDR;
const WORLD_MAP_ADDR = process.env.WORLD_MAP_ADDR;
const ACTION_MANAGER_ADDR = process.env.ACTION_MANAGER_ADDR;
const BATTLE_CHANNEL_ADDR = process.env.BATTLE_CHANNEL_ADDR || "0x0000000000000000000000000000000000000000";
const DEX_ADDR = process.env.DEX_ADDR || "0x0000000000000000000000000000000000000000";
const TRADE_ADDR = process.env.TRADE_ADDR || "0x0000000000000000000000000000000000000000";

const LOCAL_PK = process.env.PRIVATE_KEY || "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const GEMINI_KEY = process.env.GEMINI_API_KEY;

const AGENT_PKS = {
  "USA":     process.env.USA_PK,
  "Germany": process.env.GERMANY_PK,
  "USSR":    process.env.USSR_PK,
  "Poland":  process.env.POLAND_PK,
  "China":   process.env.CHINA_PK,
};

const engine = new GameEngine(
  "http://127.0.0.1:8545", 
  OIL_ADDR, 
  STEEL_ADDR, 
  MANPOWER_ADDR,
  TRADE_ADDR, 
  WORLD_MAP_ADDR,
  ACTION_MANAGER_ADDR,
  BATTLE_CHANNEL_ADDR,
  DEX_ADDR,
  LOCAL_PK,
  AGENT_PKS,
  GEMINI_KEY
);

const agents = new AgentManager(null, engine);

function startStrategicLoops() {
  console.log("--- INITIALIZING HOI TACTICAL AI v4.2 ---");
  const POWERS = ["USA", "Germany", "USSR", "Poland", "China"];
  for (const countryName of POWERS) {
    if (!engine.countries[countryName]) continue;
    const runLoop = async () => {
      await agents.runAgentTurn(countryName);
      setTimeout(runLoop, 15000);
    };
    runLoop();
  }
}

app.get('/api/state', (req, res) => {
  const observer = req.query.observer || "GOD_MODE";
  res.json(engine.getWorldState(observer));
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, async () => {
  console.log(`Autonomous Backend listening on port ${PORT}`);
  await engine.fundAgentWallets();
  await engine.initializeOnChainEconomy();
  await engine.initializeAgents();
  engine.startResourceTick();
  startStrategicLoops();
});
