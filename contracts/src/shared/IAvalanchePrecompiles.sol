// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

/// @notice Subnet-EVM AllowList arayüzü (TxAllowList 0x0200..02, ContractDeployerAllowList 0x0200..00,
///         NativeMinter 0x0200..01, FeeManager 0x0200..03, RewardManager 0x0200..04 hepsi bunu uygular).
/// @dev Roller: 0 = None, 1 = Enabled, 2 = Admin, 3 = Manager.
interface IAllowList {
    function setAdmin(address addr) external;
    function setEnabled(address addr) external;
    function setManager(address addr) external;
    function setNone(address addr) external;
    function readAllowList(address addr) external view returns (uint256 role);
}

/// @notice Subnet-EVM NativeMinter precompile (0x0200000000000000000000000000000000000001).
interface INativeMinter is IAllowList {
    function mintNativeCoin(address addr, uint256 amount) external;
}

library AvalanchePrecompiles {
    address internal constant CONTRACT_DEPLOYER_ALLOW_LIST = 0x0200000000000000000000000000000000000000;
    address internal constant NATIVE_MINTER = 0x0200000000000000000000000000000000000001;
    address internal constant TX_ALLOW_LIST = 0x0200000000000000000000000000000000000002;
    address internal constant FEE_MANAGER = 0x0200000000000000000000000000000000000003;
    address internal constant REWARD_MANAGER = 0x0200000000000000000000000000000000000004;
}
