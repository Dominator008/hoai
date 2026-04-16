// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @title ActionManager — on-chain commitment anchor for agent actions.
/// @notice Agents commit a hash of (actionType, params, secret). The trusted
///         referee verifies the preimage off-chain and executes. In the future
///         the referee is replaced by agent-side zkVM proving with private input.
contract ActionManager is Ownable {
    mapping(address => mapping(uint256 => bytes32)) public commitments;
    mapping(address => uint256) public nextNonce;

    event ActionCommitted(address indexed agent, uint256 indexed nonce, bytes32 hash);

    constructor() Ownable(msg.sender) {}

    /// @notice Store a commitment hash. Returns the nonce assigned.
    function commitAction(bytes32 hash) external returns (uint256) {
        uint256 nonce = nextNonce[msg.sender]++;
        commitments[msg.sender][nonce] = hash;
        emit ActionCommitted(msg.sender, nonce, hash);
        return nonce;
    }
}
