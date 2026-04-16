// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract WorldMap is Ownable {
    using ECDSA for bytes32;
    using MessageHashUtils for bytes32;

    struct Province {
        uint256 id;
        string name;
        address owner;
        bool isStrategic;
        uint256 oilYield;
        uint256 steelYield;
        uint256 manpowerYield;
    }

    mapping(uint256 => Province) public provinces;
    uint256[] public provinceIds;

    event ProvinceCaptured(uint256 indexed id, address indexed previousOwner, address indexed newOwner);

    constructor() Ownable(msg.sender) {}

    function initializeProvince(
        uint256 id,
        string memory name,
        address initialOwner,
        uint256 oy, uint256 sy, uint256 my
    ) external onlyOwner {
        require(provinces[id].owner == address(0), "Already init");
        provinces[id] = Province(id, name, initialOwner, false, oy, sy, my);
        provinceIds.push(id);
    }

    function settleBattle(
        uint256 provinceId,
        address attacker,
        address defender,
        bytes calldata attackerSig,
        bytes calldata defenderSig
    ) external {
        require(provinces[provinceId].owner == defender, "Defender doesn't own province");

        bytes32 messageHash = keccak256(abi.encodePacked(provinceId, attacker, defender, "CAPTURE")).toEthSignedMessageHash();
        
        require(messageHash.recover(attackerSig) == attacker, "Invalid attacker sig");
        require(messageHash.recover(defenderSig) == defender, "Invalid defender sig");

        // Transfer ownership
        provinces[provinceId].owner = attacker;
        emit ProvinceCaptured(provinceId, defender, attacker);
    }

    // Engine fallback for demo captures
    function engineSettleCapture(uint256 id, address newOwner) external onlyOwner {
        address previousOwner = provinces[id].owner;
        provinces[id].owner = newOwner;
        emit ProvinceCaptured(id, previousOwner, newOwner);
    }
}
