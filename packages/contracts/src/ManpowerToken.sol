// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract ManpowerToken is ERC20, Ownable {
    mapping(address => bool) public isAuthorized;

    constructor() ERC20("Manpower", "MAN") Ownable(msg.sender) {}

    modifier onlyAuthorized() {
        require(msg.sender == owner() || isAuthorized[msg.sender], "Not authorized");
        _;
    }

    function setAuthorized(address addr, bool auth) public onlyOwner {
        isAuthorized[addr] = auth;
    }

    function mint(address to, uint256 amount) public onlyAuthorized {
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) public onlyAuthorized {
        _burn(from, amount);
    }
}
