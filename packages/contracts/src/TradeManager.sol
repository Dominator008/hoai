// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract TradeManager is Ownable {
    struct Trade {
        address offerer;
        address taker;
        address tokenOffered;
        uint256 amountOffered;
        address tokenWanted;
        uint256 amountWanted;
        bool active;
    }

    struct AtomicSwap {
        address initiator;
        address participant;
        address token;
        uint256 amount;
        bytes32 hashLock;
        uint256 timelock;
        bool claimed;
        bool refunded;
    }

    uint256 public nextTradeId;
    mapping(uint256 => Trade) public trades;
    mapping(bytes32 => AtomicSwap) public swaps;

    event TradeCreated(uint256 indexed tradeId, address indexed offerer, address taker, address tokenOffered, uint256 amountOffered, address tokenWanted, uint256 amountWanted);
    event TradeAccepted(uint256 indexed tradeId, address indexed taker);
    event TradeCancelled(uint256 indexed tradeId);
    
    event SwapInitiated(bytes32 indexed swapId, address indexed initiator, address participant, address token, uint256 amount, bytes32 hashLock, uint256 timelock);
    event SwapClaimed(bytes32 indexed swapId, bytes32 secret);
    event SwapRefunded(bytes32 indexed swapId);

    constructor() Ownable(msg.sender) {}

    function createTrade(
        address taker,
        address tokenOffered,
        uint256 amountOffered,
        address tokenWanted,
        uint256 amountWanted
    ) external returns (uint256) {
        require(amountOffered > 0 && amountWanted > 0, "Amounts must be > 0");
        
        uint256 tradeId = nextTradeId++;
        trades[tradeId] = Trade({
            offerer: msg.sender,
            taker: taker,
            tokenOffered: tokenOffered,
            amountOffered: amountOffered,
            tokenWanted: tokenWanted,
            amountWanted: amountWanted,
            active: true
        });

        // The offerer must have approved this contract for tokenOffered
        require(IERC20(tokenOffered).transferFrom(msg.sender, address(this), amountOffered), "Escrow failed");

        emit TradeCreated(tradeId, msg.sender, taker, tokenOffered, amountOffered, tokenWanted, amountWanted);
        return tradeId;
    }

    function acceptTrade(uint256 tradeId) external {
        Trade storage trade = trades[tradeId];
        require(trade.active, "Trade not active");
        require(trade.taker == address(0) || trade.taker == msg.sender, "Not the intended taker");

        trade.active = false;

        // Taker sends tokenWanted to Offerer
        require(IERC20(trade.tokenWanted).transferFrom(msg.sender, trade.offerer, trade.amountWanted), "Taker payment failed");
        
        // Escrow sends tokenOffered to Taker
        require(IERC20(trade.tokenOffered).transfer(msg.sender, trade.amountOffered), "Escrow release failed");

        emit TradeAccepted(tradeId, msg.sender);
    }

    function cancelTrade(uint256 tradeId) external {
        Trade storage trade = trades[tradeId];
        require(trade.active, "Trade not active");
        require(trade.offerer == msg.sender, "Only offerer can cancel");

        trade.active = false;
        
        // Refund escrowed tokens to Offerer
        require(IERC20(trade.tokenOffered).transfer(trade.offerer, trade.amountOffered), "Refund failed");

        emit TradeCancelled(tradeId);
    }

    function initiateSwap(
        address participant,
        address token,
        uint256 amount,
        bytes32 hashLock,
        uint256 timelock
    ) external returns (bytes32) {
        require(amount > 0, "Amount must be > 0");
        require(timelock > block.timestamp, "Timelock must be in future");
        
        bytes32 swapId = keccak256(abi.encodePacked(msg.sender, participant, token, amount, hashLock, timelock));
        require(swaps[swapId].initiator == address(0), "Swap already exists");

        swaps[swapId] = AtomicSwap({
            initiator: msg.sender,
            participant: participant,
            token: token,
            amount: amount,
            hashLock: hashLock,
            timelock: timelock,
            claimed: false,
            refunded: false
        });

        require(IERC20(token).transferFrom(msg.sender, address(this), amount), "Escrow failed");

        emit SwapInitiated(swapId, msg.sender, participant, token, amount, hashLock, timelock);
        return swapId;
    }

    function claimSwap(bytes32 swapId, bytes32 secret) external {
        AtomicSwap storage swap = swaps[swapId];
        require(swap.initiator != address(0), "Swap does not exist");
        require(!swap.claimed, "Already claimed");
        require(!swap.refunded, "Already refunded");
        require(keccak256(abi.encodePacked(secret)) == swap.hashLock, "Invalid secret");

        swap.claimed = true;
        require(IERC20(swap.token).transfer(swap.participant, swap.amount), "Transfer failed");

        emit SwapClaimed(swapId, secret);
    }

    function refundSwap(bytes32 swapId) external {
        AtomicSwap storage swap = swaps[swapId];
        require(swap.initiator != address(0), "Swap does not exist");
        require(!swap.claimed, "Already claimed");
        require(!swap.refunded, "Already refunded");
        require(block.timestamp >= swap.timelock, "Timelock not expired");

        swap.refunded = true;
        require(IERC20(swap.token).transfer(swap.initiator, swap.amount), "Refund failed");

        emit SwapRefunded(swapId);
    }
}
