// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {Test} from "forge-std/Test.sol";
import {OuroborosRegistry} from "../src/l1/OuroborosRegistry.sol";
import {OuroborosLedger} from "../src/l1/OuroborosLedger.sol";
import {MockERC20} from "./mocks/CrossChainMocks.sol";

/// @notice Mahsup motorunun (engine/, TypeScript) demo planını gerçek OuroborosLedger'da yürütür.
///         Motorun ürettiği her döngü zincirde kabul edilmeli ve kalan tutarlar motorun hesabıyla aynı olmalı.
///         Fikstürü yenilemek için: cd engine && npx tsx src/export-fixture.ts
contract EngineFixtureTest is Test {
    uint256 nFirms;
    uint256[4][] edges; // [borçlu idx, alacaklı idx, tutar, vade gün]
    uint256[][] cycles;
    uint256[] cycleAmounts;
    uint256[] expectedRemaining;

    OuroborosRegistry registry;
    OuroborosLedger ledger;
    address[] firms;
    bytes32[] ids;
    address admin = makeAddr("admin");

    function setUp() public {
        vm.warp(1_800_000_000);
        (nFirms, edges, cycles, cycleAmounts, expectedRemaining) = abi.decode(
            vm.parseBytes(vm.readFile("test/fixtures/demo-plan.hex")), (uint256, uint256[4][], uint256[][], uint256[], uint256[])
        );
        vm.startPrank(admin);
        registry = new OuroborosRegistry(admin, address(0), address(0));
        ledger = new OuroborosLedger(admin, new MockERC20("USDC", "USDC"), registry);
        ledger.grantRole(ledger.ATTESTER_ROLE(), admin);
        for (uint256 i; i < nFirms; ++i) {
            firms.push(address(uint160(0xD0A0 + i)));
            registry.onboard(firms[i], bytes32(i), 2);
        }
        for (uint256 k; k < edges.length; ++k) {
            uint256[4] memory e = edges[k];
            ids.push(keccak256(abi.encode("fixture", k)));
            ledger.attestInvoice(ids[k], firms[e[0]], firms[e[1]], uint128(e[2]), uint64(block.timestamp + e[3] * 1 days));
        }
        vm.stopPrank();
        for (uint256 i; i < nFirms; ++i) {
            vm.prank(firms[i]);
            registry.setNettingPolicy(true, 30);
        }
    }

    function test_EnginePlan_ExecutesOnChain() public {
        int256[] memory before = new int256[](nFirms);
        for (uint256 i; i < nFirms; ++i) before[i] = ledger.netPosition(firms[i]);
        assertGt(cycles.length, 0);
        for (uint256 c; c < cycles.length; ++c) {
            bytes32[] memory cyc = new bytes32[](cycles[c].length);
            for (uint256 j; j < cyc.length; ++j) cyc[j] = ids[cycles[c][j]];
            ledger.settleCycle(cyc, uint128(cycleAmounts[c]));
        }
        for (uint256 k; k < edges.length; ++k) {
            assertEq(ledger.getObligation(ids[k]).remaining, expectedRemaining[k], "motor ve zincir ayni kalani gormeli");
        }
        for (uint256 i; i < nFirms; ++i) assertEq(ledger.netPosition(firms[i]), before[i]);
        assertEq(ledger.cycleCount(), cycles.length);
    }
}
