// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockTRY (MOCK)
/// @notice Lisanslı bir e-para kuruluşunun TL karşılıklı token'ının yerine geçen TEST token'ı.
///         Gerçek üründe bu token lisanslı ortak tarafından ihraç edilir. README §13 ve hackathon.json → mocked.
contract MockTRY is ERC20, ERC20Permit, Ownable {
    uint256 public constant FAUCET_AMOUNT = 1_000_000 ether; // demo: 1 milyon TL
    uint256 public constant FAUCET_COOLDOWN = 1 hours;
    mapping(address => uint256) public lastFaucet;

    error FaucetCooldown();

    constructor(address owner_) ERC20("Ouroboros Test TL (MOCK)", "mTRY") ERC20Permit("Ouroboros Test TL (MOCK)") Ownable(owner_) {}

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// @notice Jüri ve demo kullanıcıları için test bakiyesi.
    function faucet() external {
        if (block.timestamp < lastFaucet[msg.sender] + FAUCET_COOLDOWN) revert FaucetCooldown();
        lastFaucet[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
