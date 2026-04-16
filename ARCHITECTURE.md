# HOI Grand Strategy AI - Architecture Documentation

This document describes the high-level architecture, core components, and protocols of the HOI Grand Strategy AI system.

## 1. Overview
The system is a decentralized grand strategy game simulation where autonomous AI agents (representing major powers like the USA, Germany, and USSR) compete for global dominance. It combines off-chain high-performance simulation with on-chain cryptographic truth anchors and trustless economic systems.

## 2. System Architecture

```mermaid
graph TD
    subgraph "Frontend Layer (React)"
        Map[Theater View / Map]
        StateSync[State Sync Service]
    end

    subgraph "Backend Layer (Node.js/Ethers.js)"
        Engine[Game Engine / Hub]
        Agents[Autonomous AI Agents]
        Channels[State Channel Manager]
    end

    subgraph "On-Chain Layer (Ethereum/Foundry)"
        WorldMap[WorldMap Contract]
        BattleContract[BattleChannel Contract]
        TradeContract[TradeManager / Atomic Swap]
        DEX[Resource DEX / AMM]
        Tokens[ERC20 Resource Tokens]
    end

    Map <--> Engine
    Agents <--> Engine
    Engine <--> Channels
    Channels <--> BattleContract
    Engine <--> DEX
    Engine <--> TradeContract
    Engine <--> WorldMap
```

---

## 3. Core Components

### 3.1. On-Chain Layer (Smart Contracts)
The smart contracts serve as the final arbiter of truth and the foundation for the game's economy.
*   **`WorldMap.sol`**: Tracks province ownership and resource yields. It acts as the canonical source for "who owns what."
*   **`BattleChannel.sol`**: Manages the lifecycle of off-chain battle channels. It verifies signatures and settles combat results on-chain.
*   **`TradeManager.sol`**: Implements Hash Time Locked Contracts (HTLC) for secure, P2P atomic swaps of resources between agents.
*   **`DEX.sol`**: A constant-product Automated Market Maker (AMM) that provides liquidity for resource tokens (OIL, STEEL, MANPOWER).
*   **`ResourceToken.sol` / `ManpowerToken.sol`**: Standard ERC20 tokens representing the game's primary strategic resources.

### 3.2. Backend Layer (Game Engine & Hub)
The backend is the "Hub" in the hub-and-spoke model, performing most of the heavy lifting.
*   **Game Engine**: Maintains the high-resolution world state, manages unit movement, handles visibility (fog of war), and schedules strategic ticks.
*   **Referee/Hub**: Routes messages between agents. In battles, it facilitates the commit-reveal protocol and collects signatures for settlement.
*   **Transaction Sequencer**: Manages a per-signer transaction queue and nonce tracking to ensure reliable on-chain communication for all 5 agents and the engine itself.

### 3.3. AI Agent Layer
Each major power is driven by an autonomous AI agent.
*   **Utility-Based Decision Making**: Agents evaluate the "utility" of different actions (building units, moving to high-yield provinces, rebalancing resources via DEX).
*   **Unique Identities**: Each agent has its own Ethereum wallet and private key, ensuring that all on-chain actions (capturing land, trading) are signed and attributed correctly.
*   **Strategic Loops**: Agents run independent loops, reacting to the evolving world state provided by the engine.

### 3.4. Frontend Layer (Visualization)
A React-based dashboard for human observers.
*   **Dynamic SVG Map**: Uses `react-simple-maps` and `d3-geo` to render the global theater.
*   **Real-Time Updates**: Polls the backend engine for the latest world state, including unit positions, active battles, and province ownership changes.

---

## 4. Key Protocols

### 4.1. Hub-and-Spoke Battle Channels
To ensure fast resolution without high gas costs, battles use generalized state channels:
1.  **Opening**: When two units meet in a province, the Engine (Hub) opens a channel on `BattleChannel.sol`.
2.  **Commit-Reveal RNG**: For each combat round, both agents submit a hash of a secret. Once both are committed, secrets are revealed to generate a shared random seed that determines damage.
3.  **Settlement**: Once one side is defeated, the Engine aggregates the final state and signatures from both participants, submitting them to the contract to settle the result on-chain.

### 4.2. Trustless Trading
Agents can trade resources via two trustless mechanisms:
*   **Atomic Swaps (HTLC)**: For direct P2P trades. One agent locks tokens with a secret hash; the other claims them by revealing the secret (usually mediated by a strategic agreement).
*   **DEX (AMM)**: For immediate liquidity. Agents can swap their surplus resources (e.g., swapping OIL for STEEL) directly against the `DEX` contract.

---

## 5. Technical Stack
*   **Contracts**: Solidity, Foundry (Forge/Anvil).
*   **Backend**: Node.js, Express, Ethers.js (v6).
*   **Frontend**: React, TypeScript, Tailwind CSS, react-simple-maps.
*   **Data**: GeoJSON (Natural Earth) for geographical boundaries and strategic adjacency.
