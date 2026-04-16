// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import "../src/ResourceToken.sol";
import "../src/ManpowerToken.sol";
import "../src/WorldMap.sol";
import "../src/ActionManager.sol";
import "../src/BattleChannel.sol";
import "../src/TradeManager.sol";
import "../src/DEX.sol";

contract DeployScript is Script {
    function numericId(string memory stringId) public pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked(stringId))) / (2**192);
    }

    function run() external {
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);

        vm.startBroadcast(deployerPrivateKey);

        // 1. Deploy Resource Tokens
        ResourceToken oilToken = new ResourceToken("Oil", "OIL");
        ResourceToken steelToken = new ResourceToken("Steel", "STEEL");
        ManpowerToken manpowerToken = new ManpowerToken();

        // 2. Deploy Managers
        WorldMap worldMap = new WorldMap();
        ActionManager actionManager = new ActionManager();
        BattleChannel battleChannel = new BattleChannel();
        TradeManager tradeManager = new TradeManager();

        // 3. Deploy DEX
        DEX dex = new DEX(address(oilToken));

        // 4. Authorize agents on tokens
        address[5] memory agents = [
            0x70997970C51812dc3A010C7d01b50e0d17dc79C8, // USA
            0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC, // Germany
            0x90F79bf6EB2c4f870365E785982E1f101E93b906, // USSR
            0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65, // Poland
            0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc  // China
        ];
        
        for (uint i = 0; i < 5; i++) {
            oilToken.setAuthorized(agents[i], true);
            steelToken.setAuthorized(agents[i], true);
            manpowerToken.setAuthorized(agents[i], true);
        }

        // 5. Initialize provinces using a helper to save stack space
        initProvinces(worldMap, deployer);

        vm.stopBroadcast();

        console.log("WORLD_MAP_ADDR:", address(worldMap));
        console.log("ACTION_MANAGER_ADDR:", address(actionManager));
        console.log("BATTLE_CHANNEL_ADDR:", address(battleChannel));
        console.log("TRADE_ADDR:", address(tradeManager));
        console.log("DEX_ADDR:", address(dex));
        console.log("OIL_ADDR:", address(oilToken));
        console.log("STEEL_ADDR:", address(steelToken));
        console.log("MANPOWER_ADDR:", address(manpowerToken));
    }

    function initProvinces(WorldMap worldMap, address deployer) internal {
        string[10] memory keys = [
            "us-dc", "us-ny", "us-tx", "de-be", "de-nw", 
            "ru-mow", "ua-30", "sea-english-channel", "sea-north-sea", "sea-gulf-of-mexico"
        ];
        string[10] memory names = [
            "District of Columbia", "New York", "Texas", "Berlin", "Nordrhein-Westfalen",
            "Moscow", "Kyiv", "English Channel", "North Sea", "Gulf of Mexico"
        ];
        address[10] memory owners = [
            deployer, deployer, deployer, deployer, deployer,
            deployer, address(0), address(0), address(0), address(0)
        ];

        uint256[10] memory oys;
        oys[2] = 40; oys[9] = 5;
        
        uint256[10] memory sys;
        sys[0] = 5; sys[1] = 8; sys[2] = 6; sys[3] = 10; sys[4] = 18; sys[5] = 8; sys[6] = 4;
        
        uint256[10] memory mys;
        mys[0] = 12; mys[1] = 10; mys[2] = 8; mys[3] = 12; mys[4] = 8; mys[5] = 18; mys[6] = 8;

        for (uint i = 0; i < 10; i++) {
            worldMap.initializeProvince(numericId(keys[i]), names[i], owners[i], oys[i], sys[i], mys[i]);
        }
    }
}
