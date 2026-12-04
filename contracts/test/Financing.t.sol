// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ITeleporterMessenger} from "@teleporter/ITeleporterMessenger.sol";
import {IERC20TokenTransferrer} from "@ictt/interfaces/IERC20TokenTransferrer.sol";
import {OuroborosRegistry} from "../src/l1/OuroborosRegistry.sol";
import {OuroborosLedger} from "../src/l1/OuroborosLedger.sol";
import {OuroborosGateway} from "../src/l1/OuroborosGateway.sol";
import {OuroborosPool} from "../src/cchain/OuroborosPool.sol";
import {MockTRY} from "../src/cchain/MockTRY.sol";
import {OuroborosMessages} from "../src/shared/OuroborosMessages.sol";
import {MockTeleporter, MockTokenHome, MockTokenRemote} from "./mocks/CrossChainMocks.sol";

/// @notice L1 (registry, ledger, gateway) ve C-Chain (pool, MockTRY) tek EVM'de; ICM/ICTT kuyruklu mock'larla.
contract FinancingBase is Test {
    bytes32 constant L1 = keccak256("ouroboros-l1");
    bytes32 constant CC = keccak256("c-chain");

    MockTeleporter tp;
    MockTRY mtry; // C-Chain TL
    MockTokenHome home; // C-Chain ICTT home
    MockTokenRemote tl; // L1 TL (ICTT remote)
    OuroborosRegistry registry;
    OuroborosLedger ledger;
    OuroborosGateway gateway;
    OuroborosPool pool;

    address admin = makeAddr("admin");
    address attester = makeAddr("attester");
    address lp = makeAddr("lp-faktoring");
    address seller = makeAddr("satici-B");
    address buyer = makeAddr("alici-A");
    address fbC = makeAddr("fallback-C");
    address fbL1 = makeAddr("fallback-L1");
    address keeper = makeAddr("keeper");

    uint128 constant FACE = 100_000e18;
    uint256 constant LP_DEPOSIT = 1_000_000e18;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        tp = new MockTeleporter();
        vm.startPrank(admin);
        mtry = new MockTRY(admin);
        home = new MockTokenHome(IERC20(address(mtry)), CC);
        tl = new MockTokenRemote(home, L1);
        home.setRemote(tl);

        registry = new OuroborosRegistry(admin, address(0), address(0));
        ledger = new OuroborosLedger(admin, IERC20(address(tl)), registry);
        gateway = new OuroborosGateway(admin, ITeleporterMessenger(address(tp)), ledger, registry, IERC20(address(tl)));
        ledger.setGateway(address(gateway));
        registry.grantRole(registry.FLAGGER_ROLE(), address(ledger));
        ledger.grantRole(ledger.ATTESTER_ROLE(), attester);
        registry.onboard(seller, keccak256("vknB"), 2);
        registry.onboard(buyer, keccak256("vknA"), 2);

        pool = new OuroborosPool(admin, IERC20(address(mtry)), ITeleporterMessenger(address(tp)), IERC20TokenTransferrer(address(home)));
        gateway.configure(OuroborosGateway.Remote({cChainBlockchainID: CC, pool: address(pool), tokenHome: address(home), fallbackRecipientC: fbC}));
        pool.configure(OuroborosPool.Remote({l1BlockchainID: L1, gateway: address(gateway), tokenRemote: address(tl), fallbackRecipientL1: fbL1}));
        pool.grantRole(pool.LP_ROLE(), lp);
        mtry.mint(lp, LP_DEPOSIT);
        vm.stopPrank();

        tp.setChain(address(gateway), L1);
        tp.setChain(address(pool), CC);

        vm.startPrank(lp);
        mtry.approve(address(pool), LP_DEPOSIT);
        pool.deposit(LP_DEPOSIT, lp);
        vm.stopPrank();
    }

    function _attest(string memory ettn, uint64 dueDate) internal returns (bytes32 id) {
        id = keccak256(bytes(ettn));
        vm.prank(attester);
        ledger.attestInvoice(id, buyer, seller, FACE, dueDate);
    }

    function _request(bytes32 id) internal returns (bytes32 c) {
        vm.prank(seller);
        c = gateway.requestFinancing(id, keccak256("salt"));
    }

    /// @dev Firma tek bakiyesine C-Chain'den TL yükler (ICTT ile). L1 arzı daima köprü kilidiyle eşit kalır.
    function _topUp(address firm, uint256 amount) internal {
        vm.prank(admin);
        mtry.mint(firm, amount);
        vm.startPrank(firm);
        mtry.approve(address(home), amount);
        home.bridgeTo(firm, amount);
        vm.stopPrank();
    }

    function _status(bytes32 c) internal view returns (OuroborosGateway.FStatus s) {
        (,,,,,, s) = gateway.financings(c);
    }

    function _deal(bytes32 c) internal view returns (uint128 advance, uint128 fee, OuroborosPool.DStatus s) {
        (advance, fee,,, s) = pool.deals(c);
    }
}

contract FinancingTest is FinancingBase {
    function test_HappyPath_RequestFundRepay() public {
        uint64 due = uint64(block.timestamp + 60 days);
        bytes32 id = _attest("INV-1", due);
        bytes32 c = _request(id);

        // L1 -> C : ICM talep; havuz otomatik karar verir ve ICTT ile avans gönderir
        assertEq(tp.pendingCount(), 1);
        tp.deliverNext();
        (uint128 advance, uint128 fee, OuroborosPool.DStatus ds) = _deal(c);
        assertEq(uint8(ds), uint8(OuroborosPool.DStatus.Funded));
        assertEq(advance, 90_000e18);
        // 100k * %45 * 60/365 = 7397.26... (yukarı yuvarlanır)
        assertApproxEqAbs(fee, 7_397_260_273_972_602_739_727, 1);
        assertEq(pool.outstanding(), advance);
        assertEq(pool.totalAssets(), LP_DEPOSIT, "avans cikinca toplam varlik degismez");

        // C -> L1 : ICTT avans teslimi; satıcı avansı L1 TL olarak alır
        home.deliverOut();
        assertEq(tl.balanceOf(seller), advance);
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Funded));
        assertTrue(ledger.getObligation(id).financed);

        // vadede alıcının tek bakiyesinden otomatik ödeme -> geçit -> havuz + holdback satıcıya
        _topUp(buyer, FACE);
        vm.prank(buyer);
        tl.approve(address(ledger), type(uint256).max);
        vm.warp(due);
        vm.prank(keeper);
        ledger.payDue(id);
        assertEq(tl.balanceOf(seller), FACE - fee, "satici: avans + holdback = face - fee");
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Repaid));

        tl.deliverOut(); // L1 -> C ICTT REPAY
        (,, ds) = _deal(c);
        assertEq(uint8(ds), uint8(OuroborosPool.DStatus.Repaid));
        assertEq(pool.outstanding(), 0);
        assertEq(pool.totalFeesEarned(), fee);
        assertEq(pool.totalAssets(), LP_DEPOSIT + fee, "LP kazanci = iskonto");
        assertEq(mtry.balanceOf(address(home)), tl.totalSupply(), "L1 arzi == C kilidi");
        assertEq(tl.totalSupply(), FACE - fee, "L1'de yalnizca saticinin bakiyesi kaldi");
    }

    function test_Request_RevertUnrated() public {
        vm.prank(admin);
        registry.setRiskTier(buyer, 0);
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 30 days));
        vm.prank(seller);
        vm.expectRevert(OuroborosGateway.Unrated.selector);
        gateway.requestFinancing(id, bytes32(0));
    }

    function test_Request_RevertNotCreditor() public {
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 30 days));
        vm.prank(buyer);
        vm.expectRevert(OuroborosGateway.NotCreditor.selector);
        gateway.requestFinancing(id, bytes32(0));
    }

    function test_FinancedEdge_ExcludedFromNetting_AndNoDoubleFinancing() public {
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 30 days));
        bytes32 back = keccak256("INV-2");
        vm.prank(attester);
        ledger.attestInvoice(back, seller, buyer, FACE, uint64(block.timestamp + 30 days));
        _request(id);
        bytes32[] memory ids = new bytes32[](2);
        (ids[0], ids[1]) = (id, back);
        vm.expectRevert(OuroborosLedger.IsFinanced.selector);
        ledger.settleCycle(ids, 1e18);
        vm.prank(seller);
        vm.expectRevert(OuroborosLedger.IsFinanced.selector);
        gateway.requestFinancing(id, keccak256("salt2"));
    }

    function test_PoolRejectsLongTenor_Unassigns() public {
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 150 days)); // > 120 gün
        bytes32 c = _request(id);
        vm.expectEmit(true, false, false, true, address(pool));
        emit OuroborosPool.DealRejected(c, "tenor");
        tp.deliverNext(); // havuz REJECT gönderir
        assertEq(tp.pendingCount(), 1);
        tp.deliverNext(); // geçit REJECT alır
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Rejected));
        assertFalse(ledger.getObligation(id).financed, "kenar yeniden mahsuba acik");
    }

    function test_PoolRejectsLiquidityAndUtilization() public {
        vm.startPrank(admin);
        pool.setRiskParams(OuroborosPool.RiskParams({advanceRateBps: 9000, maxUtilizationBps: 500, maxTenorDays: 120, maxPerRequest: type(uint128).max, maxOutstanding: type(uint128).max}));
        vm.stopPrank();
        bytes32 c = _request(_attest("INV-1", uint64(block.timestamp + 30 days)));
        vm.expectEmit(true, false, false, true, address(pool));
        emit OuroborosPool.DealRejected(c, "utilization"); // 90k > %5 * 1M
        tp.deliverNext();
    }

    function test_Default_WritesOffToLPs() public {
        uint64 due = uint64(block.timestamp + 30 days);
        bytes32 id = _attest("INV-1", due);
        bytes32 c = _request(id);
        tp.deliverNext();
        home.deliverOut();
        (uint128 advance,,) = _deal(c);
        vm.warp(due + 8 days);
        ledger.markDefault(id);
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Defaulted));
        assertEq(uint8(registry.flagOf(buyer)), uint8(OuroborosRegistry.Flag.Default));
        tp.deliverNext(); // ICM DEFAULT -> havuz
        assertEq(pool.outstanding(), 0);
        assertEq(pool.totalLosses(), advance);
        assertEq(pool.totalAssets(), LP_DEPOSIT - advance, "zarar paylara yansir");
    }

    function test_DisputeInvalidInvoice_OnFinancedEdge_Defaults() public {
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 30 days));
        bytes32 c = _request(id);
        tp.deliverNext();
        home.deliverOut();
        vm.prank(buyer);
        ledger.freeze(id);
        vm.prank(admin);
        ledger.resolveDispute(id, true);
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Defaulted));
    }

    function test_CancelledWhileAdvanceInFlight_RefundsPool() public {
        uint64 due = uint64(block.timestamp + 30 days);
        bytes32 id = _attest("INV-1", due);
        bytes32 c = _request(id);
        tp.deliverNext(); // havuz avansı ICTT kuyruğuna koydu, henüz teslim edilmedi
        // alıcı vadeden önce tam öder -> geçit tutarı satıcıya iletir, finansman iptal
        _topUp(buyer, FACE);
        vm.startPrank(buyer);
        tl.approve(address(ledger), FACE);
        ledger.payEarly(id, FACE);
        vm.stopPrank();
        assertEq(uint8(_status(c)), uint8(OuroborosGateway.FStatus.Cancelled));
        assertEq(tl.balanceOf(seller), FACE);
        home.deliverOut(); // geç gelen avans
        assertEq(tl.balanceOf(seller), FACE, "satici cift odeme almaz");
        tl.deliverOut(); // avans havuza iade
        // havuz REPAY'i advance kadar alır: pnl = 0
        (,, OuroborosPool.DStatus ds) = _deal(c);
        assertEq(uint8(ds), uint8(OuroborosPool.DStatus.Repaid));
        assertEq(pool.totalAssets(), LP_DEPOSIT);
        assertEq(pool.outstanding(), 0);
        assertEq(mtry.balanceOf(address(home)), tl.totalSupply(), "L1 arzi == C kilidi");
    }

    // ------------------------------------------------------------------ yetkisiz çağrılar

    function test_Gateway_RejectsSpoofedMessages() public {
        bytes memory rej = OuroborosMessages.encodeSimple(OuroborosMessages.MsgType.REJECT, bytes32(uint256(1)));
        vm.expectRevert(OuroborosGateway.Unauthorized.selector);
        gateway.receiveTeleporterMessage(CC, address(pool), rej); // teleporter değil
        vm.prank(address(tp));
        vm.expectRevert(OuroborosGateway.Unauthorized.selector);
        gateway.receiveTeleporterMessage(CC, makeAddr("evil"), rej); // yanlış kaynak
        vm.prank(address(tl));
        vm.expectRevert(OuroborosGateway.Unauthorized.selector);
        gateway.receiveTokens(CC, address(home), makeAddr("evil"), address(tl), 1, OuroborosMessages.encodeFund(bytes32(0), 1, 0));
        vm.expectRevert(OuroborosGateway.Unauthorized.selector);
        gateway.onRepaid(bytes32(0), 1);
        vm.expectRevert(OuroborosGateway.Unauthorized.selector);
        gateway.onDefault(bytes32(0));
    }

    function test_Pool_RejectsSpoofedMessages() public {
        bytes memory req = OuroborosMessages.encodeRequest(bytes32(uint256(1)), FACE, uint64(block.timestamp + 10 days), 1);
        vm.expectRevert(OuroborosPool.Unauthorized.selector);
        pool.receiveTeleporterMessage(L1, address(gateway), req);
        vm.prank(address(tp));
        vm.expectRevert(OuroborosPool.Unauthorized.selector);
        pool.receiveTeleporterMessage(keccak256("other-l1"), address(gateway), req);
        vm.prank(address(home));
        vm.expectRevert(OuroborosPool.Unauthorized.selector);
        pool.receiveTokens(L1, makeAddr("fake-remote"), address(gateway), address(mtry), 1, OuroborosMessages.encodeSimple(OuroborosMessages.MsgType.REPAY, bytes32(0)));
    }

    function test_Ledger_GatewayHooksOnlyGateway() public {
        bytes32 id = _attest("INV-1", uint64(block.timestamp + 30 days));
        vm.expectRevert(OuroborosLedger.NotGateway.selector);
        ledger.assignToGateway(id);
        vm.expectRevert(OuroborosLedger.GatewayAlreadySet.selector);
        vm.prank(admin);
        ledger.setGateway(address(1));
    }

    // ------------------------------------------------------------------ havuz / LP

    function test_LPGating_DepositAndShareTransfer() public {
        address rando = makeAddr("rando");
        vm.prank(admin);
        mtry.mint(rando, 10e18);
        vm.startPrank(rando);
        mtry.approve(address(pool), 10e18);
        vm.expectRevert(OuroborosPool.NotLP.selector);
        pool.deposit(10e18, rando);
        vm.stopPrank();
        uint256 shares = pool.balanceOf(lp);
        vm.prank(lp);
        vm.expectRevert(OuroborosPool.NotLP.selector);
        pool.transfer(rando, shares / 2);
    }

    function test_MaxWithdraw_CappedByIdle() public {
        bytes32 c = _request(_attest("INV-1", uint64(block.timestamp + 30 days)));
        tp.deliverNext();
        (uint128 advance,,) = _deal(c);
        assertEq(pool.maxWithdraw(lp), LP_DEPOSIT - advance);
        vm.prank(lp);
        vm.expectRevert();
        pool.withdraw(LP_DEPOSIT, lp, lp);
        vm.prank(lp);
        pool.withdraw(LP_DEPOSIT - advance, lp, lp);
    }

    /// @notice Klasik ERC-4626 enflasyon saldırısı: saldırgan 1 wei yatırıp büyük bağış yapar.
    function test_InflationAttack_Unprofitable() public {
        OuroborosPool fresh = new OuroborosPool(admin, IERC20(address(mtry)), ITeleporterMessenger(address(tp)), IERC20TokenTransferrer(address(home)));
        address attacker = makeAddr("attacker");
        address victim = makeAddr("victim");
        vm.startPrank(admin);
        fresh.grantRole(fresh.LP_ROLE(), attacker);
        fresh.grantRole(fresh.LP_ROLE(), victim);
        mtry.mint(attacker, 100_000e18 + 1);
        mtry.mint(victim, 100_000e18);
        vm.stopPrank();

        vm.startPrank(attacker);
        mtry.approve(address(fresh), type(uint256).max);
        fresh.deposit(1, attacker);
        mtry.transfer(address(fresh), 100_000e18); // bağış
        vm.stopPrank();

        vm.startPrank(victim);
        mtry.approve(address(fresh), type(uint256).max);
        uint256 vShares = fresh.deposit(100_000e18, victim);
        vm.stopPrank();
        assertGt(vShares, 0, "kurban pay alir");

        uint256 aShares = fresh.balanceOf(attacker);
        vm.prank(attacker);
        uint256 got = fresh.redeem(aShares, attacker, attacker);
        assertLt(got, 100_000e18 + 1, "saldirgan kar edemez");
        assertApproxEqRel(fresh.previewRedeem(fresh.balanceOf(victim)), 100_000e18, 1e15, "kurban ~tum parasini korur");
    }

    function test_MockTRY_FaucetCooldown() public {
        address u = makeAddr("u");
        vm.startPrank(u);
        mtry.faucet();
        vm.expectRevert(MockTRY.FaucetCooldown.selector);
        mtry.faucet();
        vm.warp(block.timestamp + 1 hours + 1);
        mtry.faucet();
        vm.stopPrank();
        assertEq(mtry.balanceOf(u), 2_000_000e18);
    }
}
