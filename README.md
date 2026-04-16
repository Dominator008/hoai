# HOI Grand Strategy AI - Demo Instructions

This project is a decentralized grand strategy game engine with AI-driven agents. It utilizes Foundry for smart contracts, an Express/ethers.js backend, and a React frontend.

## Prerequisites

- [Foundry](https://book.getfoundry.sh/getting-started/installation) (forge, anvil)
- [Node.js](https://nodejs.org/) (v18+)
- [npm](https://www.npmjs.com/)

## Step 1: Start the Local Blockchain

Open a terminal and start a local Ethereum node using Anvil:

```bash
cd packages/contracts
anvil --port 8545
```

Keep this terminal running.

## Step 2: Deploy Smart Contracts

In a new terminal, deploy the contracts and initialize the world state:

```bash
cd packages/contracts
# Use the default Anvil private key for the first account
export PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
forge script script/Deploy.s.sol:DeployScript --rpc-url http://127.0.0.1:8545 --broadcast
```

**Note:** After deployment, the script will log several contract addresses (WORLD_MAP_ADDR, OIL_ADDR, etc.). These have been pre-configured in the `packages/backend/.env` file for the default Anvil deployment order. If your addresses differ, update `packages/backend/.env` accordingly.

## Step 3: Start the Backend Engine

In another terminal, start the backend server which runs the Game Engine and AI Agents:

```bash
cd packages/backend
npm install
# Ensure .env is configured with the addresses from Step 2
npm start
```

The backend will initialize the agents and start the strategic loops (resource accrual, movement, and battles).

## Step 4: Start the Frontend Map

Finally, start the React frontend to visualize the global theater:

```bash
cd packages/frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser to see the live map.

## Step 5: Visualize Blockchain Activity (Otterscan)

To see the on-chain transactions, state channel settlements, and DEX swaps in real-time, you can use Otterscan.

### Option A: Via Docker (Recommended)
Run the following command in your terminal:
```bash
docker run --rm -p 5100:80 --name otterscan -e ERIGON_URL=http://localhost:8545 otterscan/otterscan:latest
```
Then open [http://localhost:5100](http://localhost:5100) in your browser.

### Option B: Via Web-hosted Otterscan
1. Open [https://otterscan.io](https://otterscan.io)
2. Click the **Settings** (gear icon) in the top right.
3. Set the **RPC URL** to `http://localhost:8545`.
4. The explorer will now show your local Anvil blocks and transactions.

## Key Features in this Demo

1.  **State Channel Battles**: Battles are resolved off-chain via per-battle state channels. Participants use commit-reveal RNG to determine damage, with the final outcome settled on-chain in `BattleChannel.sol`.
2.  **Resource Trading**:
    *   **DEX**: Agents automatically swap resources (e.g., OIL for STEEL) on an AMM-based DEX when needed.
    *   **Atomic Swaps**: Secure, trustless peer-to-peer trades using HTLCs in `TradeManager.sol`.
3.  **AI Utility Agents**: Each major power (USA, Germany, USSR, etc.) runs an autonomous utility-based AI that makes strategic decisions on building units, moving to capture provinces, and trading resources.
