// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {Test, console2} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {OuroborosRegistry} from "../src/l1/OuroborosRegistry.sol";
import {OuroborosLedger} from "../src/l1/OuroborosLedger.sol";
import {MockERC20} from "./mocks/CrossChainMocks.sol";

/// @notice Rastgele fatura/mahsup/ödeme/temerrüt dizileri üreten handler.
contract LedgerHandler is Test {
    OuroborosLedger public ledger;
    OuroborosRegistry public registry;
    MockERC20 public usdc;
    address public attester;
    address[] public firms;
    bytes32[] public ids;

    bool public netNeutralBroken;
    uint256 public cyclesSettled;
    uint256 public attempts;
    bytes4 public lastErr;
    uint256 public defaults;
    uint256 public nonce;

    constructor(OuroborosLedger l, OuroborosRegistry r, MockERC20 t, address att, address[] memory f) {
        (ledger, registry, usdc, attester, firms) = (l, r, t, att, f);
    }

    function attest(uint256 d, uint256 c, uint128 amount, uint32 days_) external {
        address debtor = firms[d % firms.length];
        address creditor = firms[c % firms.length];
        if (debtor == creditor) creditor = firms[(c + 1) % firms.length];
        if (!registry.isActive(debtor) || !registry.isActive(creditor)) return;
        amount = uint128(bound(amount, 1, 1e24));
        uint64 due = uint64(block.timestamp + bound(days_, 1, 25) * 1 days);
        bytes32 id = keccak256(abi.encode("ettn", ++nonce));
        vm.prank(attester);
        ledger.attestInvoice(id, debtor, creditor, amount, due);
        ids.push(id);
    }

    /// @dev Var olan kenarlardan 2-4 uzunluklu kapalı döngü kurmaya çalışır.
    function settle(uint256 seed, uint8 len, uint256 frac) external {
        if (ids.length < 2) return;
        (bool ok, bytes32[] memory cyc, uint128 m) = _buildCycle(seed, uint8(bound(len, 2, 4)));
        if (!ok || m == 0) return;
        uint128 amt = uint128(bound(frac, 1, m));
        // akış: motor döngüyü bulur, alacaklılar uygulamada tek tıkla yeniden teyit eder (Stale birim testte)
        for (uint256 k; k < cyc.length; ++k) {
            vm.prank(ledger.getObligation(cyc[k]).creditor);
            ledger.reconfirm(cyc[k]);
        }
        int256[] memory before = new int256[](firms.length);
        for (uint256 i; i < firms.length; ++i) before[i] = ledger.netPosition(firms[i]);
        attempts++;
        try ledger.settleCycle(cyc, amt) {
            cyclesSettled++;
            for (uint256 i; i < firms.length; ++i) {
                if (ledger.netPosition(firms[i]) != before[i]) netNeutralBroken = true;
            }
        } catch (bytes memory err) {
            lastErr = bytes4(err);
        }
    }

    function _buildCycle(uint256 seed, uint8 len) private view returns (bool ok, bytes32[] memory cyc, uint128 m) {
        cyc = new bytes32[](len);
        (ok, cyc[0]) = _firstActive(seed);
        if (!ok) return (false, cyc, 0);
        address start = ledger.getObligation(cyc[0]).debtor;
        address cur = ledger.getObligation(cyc[0]).creditor;
        m = ledger.getObligation(cyc[0]).remaining;
        for (uint256 k = 1; k < len; ++k) {
            uint128 rem;
            (ok, cyc[k], cur, rem) = _nextHop(seed + k, cur, k == len - 1 ? start : address(0));
            if (!ok) return (false, cyc, 0);
            if (rem < m) m = rem;
        }
    }

    function _nextHop(uint256 seed, address from, address mustEnd)
        private
        view
        returns (bool, bytes32, address, uint128)
    {
        uint256 n = ids.length;
        for (uint256 j; j < n; ++j) {
            bytes32 cand = ids[(seed + j) % n];
            OuroborosLedger.Obligation memory o = ledger.getObligation(cand);
            if (o.debtor == from && o.status == OuroborosLedger.Status.Active && (mustEnd == address(0) || o.creditor == mustEnd)) {
                return (true, cand, o.creditor, o.remaining);
            }
        }
        return (false, bytes32(0), address(0), 0);
    }

    function _firstActive(uint256 seed) private view returns (bool, bytes32) {
        uint256 n = ids.length;
        for (uint256 j; j < n; ++j) {
            bytes32 id = ids[(seed + j) % n];
            if (ledger.getObligation(id).status == OuroborosLedger.Status.Active) return (true, id);
        }
        return (false, bytes32(0));
    }

    function pay(uint256 i) external {
        if (ids.length == 0) return;
        bytes32 id = ids[i % ids.length];
        OuroborosLedger.Obligation memory o = ledger.getObligation(id);
        if (o.status != OuroborosLedger.Status.Active) return;
        if (block.timestamp < o.dueDate) vm.warp(o.dueDate);
        usdc.mint(o.debtor, o.remaining);
        vm.prank(o.debtor);
        usdc.approve(address(ledger), o.remaining);
        ledger.payDue(id);
    }

    /// @dev Temerrüt borçluyu kalıcı bayraklar ve mahsuptan çıkarır; değişmezlerin boş geçmemesi için seyrek tutulur.
    function defaultEdge(uint256 i) external {
        if (ids.length == 0 || defaults >= 1) return;
        bytes32 id = ids[i % ids.length];
        OuroborosLedger.Obligation memory o = ledger.getObligation(id);
        if (o.status != OuroborosLedger.Status.Active) return;
        vm.warp(uint256(o.dueDate) + 8 days);
        ledger.markDefault(id);
        defaults++;
    }

    function reconfirmAll() external {
        for (uint256 i; i < ids.length; ++i) {
            OuroborosLedger.Obligation memory o = ledger.getObligation(ids[i]);
            if (o.status == OuroborosLedger.Status.Active) {
                vm.prank(o.creditor);
                ledger.reconfirm(ids[i]);
            }
        }
    }

    function idsLength() external view returns (uint256) {
        return ids.length;
    }

    function firmsLength() external view returns (uint256) {
        return firms.length;
    }
}

contract LedgerInvariantTest is StdInvariant, Test {
    OuroborosLedger ledger;
    OuroborosRegistry registry;
    MockERC20 usdc;
    LedgerHandler handler;
    address admin = makeAddr("admin");
    address attester = makeAddr("attester");

    function setUp() public {
        vm.warp(1_800_000_000);
        usdc = new MockERC20("USDC", "USDC");
        address[] memory f = new address[](4);
        vm.startPrank(admin);
        registry = new OuroborosRegistry(admin, address(0), address(0));
        ledger = new OuroborosLedger(admin, usdc, registry);
        registry.grantRole(registry.FLAGGER_ROLE(), address(ledger));
        ledger.grantRole(ledger.ATTESTER_ROLE(), attester);
        for (uint256 i; i < 4; ++i) {
            f[i] = address(uint160(0xF1A0 + i));
            registry.onboard(f[i], bytes32(i), 2);
        }
        vm.stopPrank();
        for (uint256 i; i < 4; ++i) {
            vm.prank(f[i]);
            registry.setNettingPolicy(true, 30);
        }
        handler = new LedgerHandler(ledger, registry, usdc, attester, f);
        targetContract(address(handler));
        // Temerrüt borçluyu kalıcı olarak mahsuptan çıkarır; bu suite'te değer-nötrlüğü zorlamak için
        // hedef dışı. Temerrüt yolu birim testlerde ve Financing suite'inde.
        bytes4[] memory sel = new bytes4[](4);
        sel[0] = LedgerHandler.attest.selector;
        sel[1] = LedgerHandler.settle.selector;
        sel[2] = LedgerHandler.pay.selector;
        sel[3] = LedgerHandler.reconfirmAll.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sel}));
    }

    /// @notice Toplam açık alacak == toplam açık borç (çift taraflı kayıt).
    function invariant_DoubleEntry() public view {
        uint256 r;
        uint256 p;
        int256 net;
        for (uint256 i; i < handler.firmsLength(); ++i) {
            address f = handler.firms(i);
            r += ledger.openReceivable(f);
            p += ledger.openPayable(f);
            net += ledger.netPosition(f);
        }
        assertEq(r, p);
        assertEq(net, 0);
    }

    /// @notice Firma başına açık borç == aktif/donmuş kenarların kalan tutarları toplamı.
    function invariant_AggregatesMatchEdges() public view {
        uint256 nf = handler.firmsLength();
        uint256[] memory pay_ = new uint256[](nf);
        for (uint256 k; k < handler.idsLength(); ++k) {
            OuroborosLedger.Obligation memory o = ledger.getObligation(handler.ids(k));
            if (o.status == OuroborosLedger.Status.Active || o.status == OuroborosLedger.Status.Frozen) {
                for (uint256 i; i < nf; ++i) {
                    if (handler.firms(i) == o.debtor) pay_[i] += o.remaining;
                }
            }
        }
        for (uint256 i; i < nf; ++i) {
            assertEq(ledger.openPayable(handler.firms(i)), pay_[i]);
        }
    }

    /// @notice Mahsup hiçbir firmanın net pozisyonunu değiştirmez.
    function invariant_NettingIsValueNeutral() public view {
        assertFalse(handler.netNeutralBroken());
    }

    /// @notice Ledger hiçbir zaman token tutmaz (ödemeler doğrudan borçludan alacaklıya).
    function invariant_LedgerHoldsNoFunds() public view {
        assertEq(usdc.balanceOf(address(ledger)), 0);
    }

    /// @dev İstatistik: her koşuda gerçekten kaç döngü mahsup edildi (değişmezlerin boş geçmediğini gösterir).
    function afterInvariant() external {
        if (vm.envOr("OUROBOROS_STATS", false)) {
            vm.writeLine("deployments/invariant-stats.txt", vm.toString(handler.cyclesSettled()));
        }
        console2.log("cyclesSettled", handler.cyclesSettled(), handler.attempts());
        console2.logBytes4(handler.lastErr());
    }
}
