// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {Test} from "forge-std/Test.sol";
import {OuroborosRegistry} from "../src/l1/OuroborosRegistry.sol";
import {OuroborosLedger} from "../src/l1/OuroborosLedger.sol";
import {MockERC20} from "./mocks/CrossChainMocks.sol";

contract LedgerBase is Test {
    OuroborosRegistry registry;
    OuroborosLedger ledger;
    MockERC20 usdc;

    address admin = makeAddr("admin");
    address attester = makeAddr("attester");
    address A = makeAddr("A-kumascilik");
    address B = makeAddr("B-konfeksiyon");
    address C = makeAddr("C-nakliye");
    address D = makeAddr("D-ambalaj");
    address outsider = makeAddr("outsider");

    uint64 due;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        due = uint64(block.timestamp + 30 days);
        usdc = new MockERC20("USDC", "USDC");
        vm.startPrank(admin);
        registry = new OuroborosRegistry(admin, address(0), address(0));
        ledger = new OuroborosLedger(admin, usdc, registry);
        registry.grantRole(registry.FLAGGER_ROLE(), address(ledger));
        ledger.grantRole(ledger.ATTESTER_ROLE(), attester);
        registry.onboard(A, keccak256("vknA"), 2);
        registry.onboard(B, keccak256("vknB"), 2);
        registry.onboard(C, keccak256("vknC"), 3);
        registry.onboard(D, keccak256("vknD"), 1);
        vm.stopPrank();
        address[4] memory firms = [A, B, C, D];
        for (uint256 i; i < 4; ++i) {
            vm.prank(firms[i]);
            registry.setNettingPolicy(true, 30);
        }
    }

    function _attest(string memory ettn, address debtor, address creditor, uint128 amount, uint64 dueDate)
        internal
        returns (bytes32 id)
    {
        id = keccak256(bytes(ettn));
        vm.prank(attester);
        ledger.attestInvoice(id, debtor, creditor, amount, dueDate);
    }

    function _ids(bytes32 a, bytes32 b, bytes32 c) internal pure returns (bytes32[] memory r) {
        r = new bytes32[](3);
        (r[0], r[1], r[2]) = (a, b, c);
    }
}

contract OuroborosLedgerTest is LedgerBase {
    // ------------------------------------------------------------------ kayıt

    function test_Attest_RecordsActiveAndAggregates() public {
        bytes32 id = _attest("ETTN-1", A, B, 100e18, due);
        OuroborosLedger.Obligation memory o = ledger.getObligation(id);
        assertEq(uint8(o.status), uint8(OuroborosLedger.Status.Active));
        assertEq(o.remaining, 100e18);
        assertEq(ledger.openPayable(A), 100e18);
        assertEq(ledger.openReceivable(B), 100e18);
        assertEq(ledger.netPosition(A), -100e18);
    }

    function test_Attest_RevertDuplicateETTN() public {
        _attest("ETTN-1", A, B, 100e18, due);
        vm.prank(attester);
        vm.expectRevert(OuroborosLedger.AlreadyExists.selector);
        ledger.attestInvoice(keccak256("ETTN-1"), A, B, 50e18, due);
    }

    function test_Attest_RevertNotAttester() public {
        vm.prank(A);
        vm.expectRevert();
        ledger.attestInvoice(keccak256("X"), A, B, 1e18, due);
    }

    function test_Attest_RevertUnknownFirm() public {
        vm.prank(attester);
        vm.expectRevert(OuroborosLedger.InvalidParties.selector);
        ledger.attestInvoice(keccak256("X"), outsider, B, 1e18, due);
    }

    function test_Attest_RevertSelfAndZero() public {
        vm.startPrank(attester);
        vm.expectRevert(OuroborosLedger.InvalidParties.selector);
        ledger.attestInvoice(keccak256("X"), A, A, 1e18, due);
        vm.expectRevert(OuroborosLedger.InvalidAmount.selector);
        ledger.attestInvoice(keccak256("Y"), A, B, 0, due);
        vm.expectRevert(OuroborosLedger.InvalidDueDate.selector);
        ledger.attestInvoice(keccak256("Z"), A, B, 1e18, uint64(block.timestamp));
        vm.stopPrank();
    }

    function test_ProposeAccept_TemelFaturaYolu() public {
        bytes32 id = keccak256("TEMEL-1");
        vm.prank(B);
        ledger.proposeObligation(id, A, 40e18, due);
        assertEq(ledger.openPayable(A), 0, "onaysiz oneri borc sayilmaz");
        vm.prank(C);
        vm.expectRevert(OuroborosLedger.NotDebtor.selector);
        ledger.acceptObligation(id);
        vm.prank(A);
        ledger.acceptObligation(id);
        assertEq(ledger.openPayable(A), 40e18);
    }

    function test_RejectProposal() public {
        bytes32 id = keccak256("TEMEL-2");
        vm.prank(B);
        ledger.proposeObligation(id, A, 40e18, due);
        vm.prank(A);
        ledger.rejectProposal(id);
        assertEq(uint8(ledger.getObligation(id).status), uint8(OuroborosLedger.Status.Cancelled));
        vm.prank(A);
        vm.expectRevert(OuroborosLedger.WrongStatus.selector);
        ledger.acceptObligation(id);
    }

    // ------------------------------------------------------------------ mahsup

    /// @notice Dokümandaki örnek: A->B 100, B->C 80, C->A 120. 80'lik döngü silinir.
    function test_SettleCycle_UcFirmaOrnegi() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 ca = _attest("CA", C, A, 120e18, due);
        int256 nA = ledger.netPosition(A);
        int256 nB = ledger.netPosition(B);
        int256 nC = ledger.netPosition(C);

        vm.prank(outsider); // mahsup motoru herkes olabilir
        ledger.settleCycle(_ids(ab, bc, ca), 80e18);

        assertEq(ledger.getObligation(ab).remaining, 20e18);
        assertEq(ledger.getObligation(bc).remaining, 0);
        assertEq(uint8(ledger.getObligation(bc).status), uint8(OuroborosLedger.Status.Closed));
        assertEq(ledger.getObligation(ca).remaining, 40e18);
        assertEq(ledger.netPosition(A), nA, "A net degismez");
        assertEq(ledger.netPosition(B), nB, "B net degismez");
        assertEq(ledger.netPosition(C), nC, "C net degismez");
        assertEq(ledger.totalNetted(), 240e18);
    }

    function test_SettleCycle_RevertNotClosed() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 cd = _attest("CD", C, D, 80e18, due);
        vm.expectRevert(OuroborosLedger.NotClosed.selector);
        ledger.settleCycle(_ids(ab, bc, cd), 10e18);
    }

    function test_SettleCycle_RevertDuplicateEdge() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 ba = _attest("BA", B, A, 100e18, due);
        bytes32[] memory ids = new bytes32[](4);
        (ids[0], ids[1], ids[2], ids[3]) = (ab, ba, ab, ba);
        vm.expectRevert(OuroborosLedger.DuplicateEdge.selector);
        ledger.settleCycle(ids, 10e18);
    }

    function test_SettleCycle_IkiliMahsup() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 ba = _attest("BA", B, A, 30e18, due);
        bytes32[] memory ids = new bytes32[](2);
        (ids[0], ids[1]) = (ab, ba);
        ledger.settleCycle(ids, 30e18);
        assertEq(ledger.getObligation(ab).remaining, 70e18);
        assertEq(ledger.netPosition(A), -70e18);
    }

    function test_SettleCycle_RevertExceedsRemaining() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 ca = _attest("CA", C, A, 120e18, due);
        vm.expectRevert(OuroborosLedger.ExceedsRemaining.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 81e18);
    }

    function test_SettleCycle_RevertStaleEdge() public {
        bytes32 ab = _attest("AB", A, B, 100e18, uint64(block.timestamp + 40 days));
        bytes32 bc = _attest("BC", B, C, 80e18, uint64(block.timestamp + 40 days));
        bytes32 ca = _attest("CA", C, A, 120e18, uint64(block.timestamp + 40 days));
        vm.warp(block.timestamp + 8 days);
        vm.expectRevert(OuroborosLedger.Stale.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
        // alacaklılar yeniden teyit edince mahsup mümkün
        vm.prank(B);
        ledger.reconfirm(ab);
        vm.prank(C);
        ledger.reconfirm(bc);
        vm.prank(A);
        ledger.reconfirm(ca);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
    }

    function test_SettleCycle_RevertNotOptedIn() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 ca = _attest("CA", C, A, 120e18, due);
        vm.prank(B);
        registry.setNettingPolicy(false, 30);
        vm.expectRevert(OuroborosLedger.NotEligible.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
    }

    function test_SettleCycle_RevertFlaggedFirm() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 ca = _attest("CA", C, A, 120e18, due);
        vm.startPrank(admin);
        registry.grantRole(registry.FLAGGER_ROLE(), admin);
        registry.setFlag(C, OuroborosRegistry.Flag.Konkordato);
        vm.stopPrank();
        vm.expectRevert(OuroborosLedger.NotEligible.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
    }

    function test_SettleCycle_RevertMaturityGap() public {
        bytes32 ab = _attest("AB", A, B, 100e18, uint64(block.timestamp + 10 days));
        bytes32 bc = _attest("BC", B, C, 80e18, uint64(block.timestamp + 20 days));
        bytes32 ca = _attest("CA", C, A, 120e18, uint64(block.timestamp + 90 days)); // 80 gün fark
        vm.expectRevert(OuroborosLedger.MaturityGapTooLarge.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
        // en katı politika belirleyici: herkes 90 gün kabul etse bile biri 30 derse 30
        address[3] memory f = [A, B, C];
        for (uint256 i; i < 3; ++i) {
            vm.prank(f[i]);
            registry.setNettingPolicy(true, 90);
        }
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
    }

    function test_SettleCycle_RevertFrozenEdge() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 bc = _attest("BC", B, C, 80e18, due);
        bytes32 ca = _attest("CA", C, A, 120e18, due);
        vm.prank(B); // borçlu kalite itirazı açar
        ledger.freeze(bc);
        vm.expectRevert(OuroborosLedger.WrongStatus.selector);
        ledger.settleCycle(_ids(ab, bc, ca), 10e18);
    }

    function test_SettleCycle_RevertLengthBounds() public {
        bytes32[] memory one = new bytes32[](1);
        vm.expectRevert(OuroborosLedger.CycleTooShort.selector);
        ledger.settleCycle(one, 1);
        bytes32[] memory nine = new bytes32[](9);
        vm.expectRevert(OuroborosLedger.CycleTooLong.selector);
        ledger.settleCycle(nine, 1);
    }

    // ------------------------------------------------------------------ ödeme

    function test_PayDue_TekBakiyedenIkiAlacakliya() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        bytes32 ac = _attest("AC", A, C, 50e18, due);
        usdc.mint(A, 150e18);
        vm.prank(A);
        usdc.approve(address(ledger), type(uint256).max); // "vadede otomatik öde" yetkisi
        vm.expectRevert(OuroborosLedger.NotDue.selector);
        ledger.payDue(ab);
        vm.warp(due);
        vm.startPrank(outsider); // keeper
        ledger.payDue(ab);
        ledger.payDue(ac);
        vm.stopPrank();
        assertEq(usdc.balanceOf(B), 100e18);
        assertEq(usdc.balanceOf(C), 50e18);
        assertEq(usdc.balanceOf(A), 0);
        assertEq(ledger.openPayable(A), 0);
    }

    function test_PayDue_RevertInsufficientBalance() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        usdc.mint(A, 10e18);
        vm.prank(A);
        usdc.approve(address(ledger), type(uint256).max);
        vm.warp(due);
        vm.expectRevert();
        ledger.payDue(ab);
        assertEq(ledger.getObligation(ab).remaining, 100e18, "basarisiz odeme durumu degistirmez");
    }

    function test_PayEarly_Partial() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        usdc.mint(A, 100e18);
        vm.startPrank(A);
        usdc.approve(address(ledger), 30e18);
        ledger.payEarly(ab, 30e18);
        vm.stopPrank();
        assertEq(ledger.getObligation(ab).remaining, 70e18);
        assertEq(usdc.balanceOf(B), 30e18);
    }

    function test_MarkPaidOffchain_OnlyCreditor() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        vm.prank(A);
        vm.expectRevert(OuroborosLedger.NotCreditor.selector);
        ledger.markPaidOffchain(ab, 10e18);
        vm.prank(B);
        ledger.markPaidOffchain(ab, 100e18);
        assertEq(uint8(ledger.getObligation(ab).status), uint8(OuroborosLedger.Status.Closed));
    }

    // ------------------------------------------------------------------ temerrüt ve uyuşmazlık

    function test_MarkDefault_FlagsDebtor() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        vm.warp(due + 7 days);
        vm.expectRevert(OuroborosLedger.NotOverdue.selector);
        ledger.markDefault(ab);
        vm.warp(due + 7 days + 1);
        ledger.markDefault(ab);
        assertEq(uint8(registry.flagOf(A)), uint8(OuroborosRegistry.Flag.Default));
        assertFalse(registry.isEligibleForNetting(A));
        assertEq(ledger.openPayable(A), 0);
    }

    function test_Freeze_Unfreeze_OnlyFreezer() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        vm.prank(outsider);
        vm.expectRevert(OuroborosLedger.NotParty.selector);
        ledger.freeze(ab);
        vm.prank(A);
        ledger.freeze(ab);
        vm.prank(B);
        vm.expectRevert(OuroborosLedger.NotParty.selector);
        ledger.unfreeze(ab);
        vm.prank(A);
        ledger.unfreeze(ab);
        assertEq(uint8(ledger.getObligation(ab).status), uint8(OuroborosLedger.Status.Active));
    }

    function test_ResolveDispute_InvalidInvoiceCancels() public {
        bytes32 ab = _attest("AB", A, B, 100e18, due);
        vm.prank(A);
        ledger.freeze(ab);
        vm.prank(outsider);
        vm.expectRevert();
        ledger.resolveDispute(ab, true);
        vm.prank(admin);
        ledger.resolveDispute(ab, true);
        assertEq(uint8(ledger.getObligation(ab).status), uint8(OuroborosLedger.Status.Cancelled));
        assertEq(ledger.openPayable(A), 0);
        assertEq(ledger.openReceivable(B), 0);
    }

    function test_Registry_OnlyOnboarderAndGapLimit() public {
        vm.prank(A);
        vm.expectRevert();
        registry.onboard(outsider, bytes32(0), 1);
        vm.prank(A);
        vm.expectRevert(OuroborosRegistry.GapTooLarge.selector);
        registry.setNettingPolicy(true, 181);
        vm.prank(outsider);
        vm.expectRevert(OuroborosRegistry.NotActiveFirm.selector);
        registry.setNettingPolicy(true, 10);
    }

    // ------------------------------------------------------------------ fuzz: değer-nötrlük

    function testFuzz_SettleCycle_NetNeutral(uint128 x, uint128 y, uint128 z, uint128 w, uint128 cut) public {
        x = uint128(bound(x, 1, 1e30));
        y = uint128(bound(y, 1, 1e30));
        z = uint128(bound(z, 1, 1e30));
        w = uint128(bound(w, 1, 1e30));
        uint128 m = x;
        if (y < m) m = y;
        if (z < m) m = z;
        if (w < m) m = w;
        cut = uint128(bound(cut, 1, m));
        bytes32[] memory ids = new bytes32[](4);
        ids[0] = _attest("AB", A, B, x, due);
        ids[1] = _attest("BC", B, C, y, due);
        ids[2] = _attest("CD", C, D, z, due);
        ids[3] = _attest("DA", D, A, w, due);
        int256[4] memory before = [ledger.netPosition(A), ledger.netPosition(B), ledger.netPosition(C), ledger.netPosition(D)];
        ledger.settleCycle(ids, cut);
        assertEq(ledger.netPosition(A), before[0]);
        assertEq(ledger.netPosition(B), before[1]);
        assertEq(ledger.netPosition(C), before[2]);
        assertEq(ledger.netPosition(D), before[3]);
    }
}
