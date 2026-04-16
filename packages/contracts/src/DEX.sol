// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract DEX is Ownable {
    mapping(address => uint256) public reserves;
    address public baseToken; // OIL is used as the base token for liquidity

    event LiquidityAdded(address indexed provider, address token, uint256 amount, uint256 baseAmount);
    event LiquidityRemoved(address indexed provider, address token, uint256 amount, uint256 baseAmount);
    event TokenSwapped(address indexed user, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut);

    constructor(address _baseToken) Ownable(msg.sender) {
        baseToken = _baseToken;
    }

    function addLiquidity(address token, uint256 amount, uint256 baseAmount) external {
        require(token != baseToken, "Cannot add liquidity with baseToken as pair");
        require(amount > 0 && baseAmount > 0, "Amounts must be > 0");

        require(IERC20(token).transferFrom(msg.sender, address(this), amount), "Transfer failed");
        require(IERC20(baseToken).transferFrom(msg.sender, address(this), baseAmount), "Base transfer failed");

        reserves[token] += amount;
        reserves[baseToken] += baseAmount;

        emit LiquidityAdded(msg.sender, token, amount, baseAmount);
    }

    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) public pure returns (uint256) {
        require(amountIn > 0, "In amount must be > 0");
        require(reserveIn > 0 && reserveOut > 0, "Reserves must be > 0");
        
        uint256 amountInWithFee = amountIn * 997; // 0.3% fee
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = (reserveIn * 1000) + amountInWithFee;
        return numerator / denominator;
    }

    function swap(address tokenIn, address tokenOut, uint256 amountIn) external {
        require(tokenIn == baseToken || tokenOut == baseToken, "Swap must involve baseToken");
        require(amountIn > 0, "Amount must be > 0");

        uint256 amountOut = getAmountOut(amountIn, reserves[tokenIn], reserves[tokenOut]);

        require(IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn), "Transfer failed");
        require(IERC20(tokenOut).transfer(msg.sender, amountOut), "Transfer failed");

        reserves[tokenIn] += amountIn;
        reserves[tokenOut] -= amountOut;

        emit TokenSwapped(msg.sender, tokenIn, tokenOut, amountIn, amountOut);
    }
}
