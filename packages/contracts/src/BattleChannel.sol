// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

contract BattleChannel is Ownable {
    using ECDSA for bytes32;

    struct Channel {
        address[] participants;
        bytes32 provinceId;
        bool active;
        uint256 nonce;
    }

    mapping(bytes32 => Channel) public channels;

    event ChannelOpened(bytes32 indexed channelId, address[] participants, bytes32 provinceId);
    event ChannelSettled(bytes32 indexed channelId, bytes finalState);

    constructor() Ownable(msg.sender) {}

    function openChannel(address[] calldata participants, bytes32 provinceId) external returns (bytes32) {
        bytes32 channelId = keccak256(abi.encodePacked(participants, provinceId, block.timestamp));
        require(!channels[channelId].active, "Channel already active");

        channels[channelId] = Channel({
            participants: participants,
            provinceId: provinceId,
            active: true,
            nonce: 0
        });

        emit ChannelOpened(channelId, participants, provinceId);
        return channelId;
    }

    function settleChannel(
        bytes32 channelId,
        bytes calldata finalState,
        bytes[] calldata signatures
    ) external {
        Channel storage channel = channels[channelId];
        require(channel.active, "Channel not active");
        require(signatures.length == channel.participants.length, "Invalid signature count");

        bytes32 messageHash = keccak256(abi.encodePacked(channelId, finalState));
        bytes32 ethSignedMessageHash = MessageHashUtils.toEthSignedMessageHash(messageHash);

        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = ethSignedMessageHash.recover(signatures[i]);
            require(signer == channel.participants[i], "Invalid signature");
        }

        channel.active = false;
        emit ChannelSettled(channelId, finalState);
    }
}
