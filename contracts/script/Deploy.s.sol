// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ITeleporterMessenger} from "@teleporter/ITeleporterMessenger.sol";
import {IERC20TokenTransferrer} from "@ictt/interfaces/IERC20TokenTransferrer.sol";
import {ERC20TokenHome} from "@ictt/TokenHome/ERC20TokenHome.sol";
import {ERC20TokenRemote} from "@ictt/TokenRemote/ERC20TokenRemote.sol";
import {TokenRemoteSettings} from "@ictt/TokenRemote/interfaces/ITokenRemote.sol";
import {TeleporterFeeInfo} from "@teleporter/ITeleporterMessenger.sol";
import {MockTRY} from "../src/cchain/MockTRY.sol";
import {OuroborosPool} from "../src/cchain/OuroborosPool.sol";
import {OuroborosRegistry} from "../src/l1/OuroborosRegistry.sol";
import {OuroborosLedger} from "../src/l1/OuroborosLedger.sol";
import {OuroborosGateway} from "../src/l1/OuroborosGateway.sol";
import {IAllowList, AvalanchePrecompiles} from "../src/shared/IAvalanchePrecompiles.sol";

/// @dev Foundry'nin yerel EVM'inde (revm) Avalanche precompile'ları yoktur. Simülasyonda bunları taklit ederiz;
///      vm.etch/vm.store yayınlanmaz, gerçek tx'ler zincirde gerçek precompile'larla çalışır.
///      Bu yüzden betikler `--skip-simulation` ile çalıştırılır (gaz tahmini düğümden gelir).
contract WarpMock {
    bytes32 public id; // slot 0

    function getBlockchainID() external view returns (bytes32) {
        return id;
    }

    function sendWarpMessage(bytes calldata m) external pure returns (bytes32) {
        return keccak256(m);
    }
}

contract AllowListMock {
    mapping(address => uint256) public roles;

    function setAdmin(address a) external { roles[a] = 2; }
    function setEnabled(address a) external { roles[a] = 1; }
    function setManager(address a) external { roles[a] = 3; }
    function setNone(address a) external { roles[a] = 0; }
    function readAllowList(address a) external view returns (uint256) { return roles[a]; }
    function mintNativeCoin(address, uint256) external {}
}

/// Ortak: Teleporter her zincirde aynı adreste (Nick yöntemi, v1.0.0).
abstract contract Base is Script {
    address constant TELEPORTER = 0x253b2784c75e510dD0fF1da844684a1aC0aa5fcf;
    address constant WARP = 0x0200000000000000000000000000000000000005;

    /// Gerçek blockchainID'yi RPC'den okur ve simülasyon için Warp/allowlist precompile'larını taklit eder.
    function _prepare(bool l1Precompiles) internal returns (bytes32 id) {
        bytes memory r = vm.rpc("eth_call", '[{"to":"0x0200000000000000000000000000000000000005","data":"0x4213cf78"},"latest"]');
        id = abi.decode(r, (bytes32));
        require(id != bytes32(0), "blockchainID okunamadi");
        vm.etch(WARP, type(WarpMock).runtimeCode);
        vm.store(WARP, bytes32(0), id);
        if (l1Precompiles) {
            vm.etch(AvalanchePrecompiles.TX_ALLOW_LIST, type(AllowListMock).runtimeCode);
            vm.etch(AvalanchePrecompiles.NATIVE_MINTER, type(AllowListMock).runtimeCode);
        }
    }
}

/// 1) C-Chain (Fuji): MockTRY + ICTT ERC20TokenHome + OuroborosPool
///    DEPLOYER_PK=0x.. TELEPORTER_REGISTRY_C=0xF86Cb19Ad8405AEFa7d09C778215D2Cb6eBfB228 \
///    forge script script/Deploy.s.sol:DeployCChain --rpc-url fuji --broadcast --skip-simulation --slow
contract DeployCChain is Base {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address me = vm.addr(pk);
        address registry = vm.envOr("TELEPORTER_REGISTRY_C", address(0xF86Cb19Ad8405AEFa7d09C778215D2Cb6eBfB228));
        bytes32 cId = _prepare(false);
        vm.startBroadcast(pk);
        MockTRY mtry = new MockTRY(me);
        ERC20TokenHome home = new ERC20TokenHome(registry, me, 1, address(mtry), 18);
        OuroborosPool pool = new OuroborosPool(me, IERC20(address(mtry)), ITeleporterMessenger(TELEPORTER), IERC20TokenTransferrer(address(home)));
        vm.stopBroadcast();

        string memory k = "c";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeBytes32(k, "blockchainID", cId);
        vm.serializeAddress(k, "MockTRY", address(mtry));
        vm.serializeAddress(k, "ERC20TokenHome", address(home));
        string memory j = vm.serializeAddress(k, "OuroborosPool", address(pool));
        vm.writeJson(j, string.concat("deployments/cchain-", vm.toString(block.chainid), ".json"));
        console2.log("MockTRY", address(mtry));
        console2.log("ERC20TokenHome", address(home));
        console2.log("OuroborosPool", address(pool));
    }
}

/// 2) Ouroboros L1: ICTT ERC20TokenRemote + Registry + Ledger + Gateway, precompile rolleri, ICTT kaydı.
///    Önkoşul: deployer L1 genesis'inde TxAllowList/NativeMinter/DeployerAllowList admin'i.
///    DEPLOYER_PK=0x.. L1_TELEPORTER_REGISTRY=0x.. C_DEPLOYMENTS=deployments/cchain-43113.json ATTESTER=0x.. \
///    forge script script/Deploy.s.sol:DeployL1 --rpc-url ouroboros_l1 --broadcast --skip-simulation --slow
contract DeployL1 is Base {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address me = vm.addr(pk);
        string memory c = vm.readFile(vm.envString("C_DEPLOYMENTS"));
        bytes32 cId = vm.parseJsonBytes32(c, ".blockchainID");
        address home = vm.parseJsonAddress(c, ".ERC20TokenHome");
        address pool = vm.parseJsonAddress(c, ".OuroborosPool");
        address registryL1 = vm.envAddress("L1_TELEPORTER_REGISTRY");
        address attester = vm.envOr("ATTESTER", me);
        address fallbackC = vm.envOr("FALLBACK_C", me);
        bytes32 lId = _prepare(true);

        vm.startBroadcast(pk);
        ERC20TokenRemote remote = new ERC20TokenRemote(
            TokenRemoteSettings({
                teleporterRegistryAddress: registryL1,
                teleporterManager: me,
                minTeleporterVersion: 1,
                tokenHomeBlockchainID: cId,
                tokenHomeAddress: home,
                tokenHomeDecimals: 18
            }),
            "Ouroboros TL (L1)",
            "TRY.d",
            18
        );
        OuroborosRegistry registry = new OuroborosRegistry(me, AvalanchePrecompiles.TX_ALLOW_LIST, AvalanchePrecompiles.NATIVE_MINTER);
        OuroborosLedger ledger = new OuroborosLedger(me, IERC20(address(remote)), registry);
        OuroborosGateway gateway = new OuroborosGateway(me, ITeleporterMessenger(TELEPORTER), ledger, registry, IERC20(address(remote)));

        ledger.setGateway(address(gateway));
        registry.grantRole(registry.FLAGGER_ROLE(), address(ledger));
        registry.grantRole(registry.FLAGGER_ROLE(), me); // operatör konsolu: konkordato/haciz bayrağı
        ledger.grantRole(ledger.ATTESTER_ROLE(), attester);
        gateway.configure(OuroborosGateway.Remote({cChainBlockchainID: cId, pool: pool, tokenHome: home, fallbackRecipientC: fallbackC}));

        // Registry onboard sırasında firmayı allowlist'e ekler ve 1 ORB gaz basar
        IAllowList(AvalanchePrecompiles.TX_ALLOW_LIST).setManager(address(registry));
        IAllowList(AvalanchePrecompiles.NATIVE_MINTER).setEnabled(address(registry));

        // ICTT: remote'u C-Chain'deki home'a kaydet (ICM mesajı; relayer teslim eder)
        remote.registerWithHome(TeleporterFeeInfo({feeTokenAddress: address(remote), amount: 0}));
        vm.stopBroadcast();

        string memory k = "l1";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeBytes32(k, "blockchainID", lId);
        vm.serializeAddress(k, "ERC20TokenRemote", address(remote));
        vm.serializeAddress(k, "OuroborosRegistry", address(registry));
        vm.serializeAddress(k, "OuroborosLedger", address(ledger));
        string memory j = vm.serializeAddress(k, "OuroborosGateway", address(gateway));
        vm.writeJson(j, string.concat("deployments/l1-", vm.toString(block.chainid), ".json"));
        console2.log("ERC20TokenRemote", address(remote));
        console2.log("OuroborosRegistry", address(registry));
        console2.log("OuroborosLedger", address(ledger));
        console2.log("OuroborosGateway", address(gateway));
    }
}

/// 3) C-Chain: havuzu L1 geçidine bağla.
///    DEPLOYER_PK=0x.. C_DEPLOYMENTS=.. L1_DEPLOYMENTS=deployments/l1-<id>.json forge script script/Deploy.s.sol:WireCChain --rpc-url fuji --broadcast
contract WireCChain is Base {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        string memory c = vm.readFile(vm.envString("C_DEPLOYMENTS"));
        string memory l = vm.readFile(vm.envString("L1_DEPLOYMENTS"));
        OuroborosPool pool = OuroborosPool(vm.parseJsonAddress(c, ".OuroborosPool"));
        vm.startBroadcast(pk);
        pool.configure(
            OuroborosPool.Remote({
                l1BlockchainID: vm.parseJsonBytes32(l, ".blockchainID"),
                gateway: vm.parseJsonAddress(l, ".OuroborosGateway"),
                tokenRemote: vm.parseJsonAddress(l, ".ERC20TokenRemote"),
                fallbackRecipientL1: vm.envOr("FALLBACK_L1", vm.addr(pk))
            })
        );
        vm.stopBroadcast();
    }
}
