// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IAllowList, INativeMinter} from "../shared/IAvalanchePrecompiles.sol";

/// @title OuroborosRegistry
/// @notice Ouroboros ağına katılan firmaların kaydı (KYB'li), mahsup politikası ve risk bayrakları.
/// @dev Ouroboros L1'inde bu kontrat TxAllowList precompile'ında "Manager", NativeMinter'da "Enabled"
///      rolündedir. Böylece bir firmanın KYB onayı ile ağa erişimi (tx izni + gas token) tek işlemde açılır.
///      Yerel testlerde/C-Chain'de precompile adresleri address(0) verilerek bu kancalar kapatılır.
contract OuroborosRegistry is AccessControl {
    /// @notice KYB yapan operatör (üretimde platform + OSB konsorsiyum multisig'i).
    bytes32 public constant ONBOARDER_ROLE = keccak256("ONBOARDER_ROLE");
    /// @notice Bayrak koyabilen roller: OuroborosLedger (temerrüt) ve operatör (konkordato/iflas/haciz bildirimi).
    bytes32 public constant FLAGGER_ROLE = keccak256("FLAGGER_ROLE");

    enum Flag {
        None,
        Default, // ağda vadesi geçmiş ve ödenmemiş borç
        Konkordato, // konkordato/iflas süreci (İİK tercihli işlem riski)
        Seizure // alacaklarına haciz/temlik bildirimi
    }

    struct Firm {
        bool active;
        bool nettingOptIn; // firma mahsuba açıkça rıza vermiş mi
        uint32 maxMaturityGapDays; // aynı döngüde kabul ettiği en büyük vade farkı
        uint8 riskTier; // 0 = derecelendirilmemiş (finansman yok), 1 = en iyi ... 5
        Flag flag;
        bytes32 vknHash; // vergi kimlik no'nun tuzlanmış özeti (açık VKN zincire yazılmaz)
    }

    uint32 public constant DEFAULT_MAX_GAP_DAYS = 30;
    uint32 public constant MAX_ALLOWED_GAP_DAYS = 180;
    uint256 public constant ONBOARD_GAS_GRANT = 1 ether; // 1 ORB: firmanın ilk işlemleri için

    IAllowList public immutable txAllowList; // 0x0200...0002 veya address(0)
    INativeMinter public immutable nativeMinter; // 0x0200...0001 veya address(0)

    mapping(address => Firm) private _firms;
    uint256 public firmCount;

    event FirmOnboarded(address indexed firm, bytes32 vknHash, uint8 riskTier);
    event FirmDeactivated(address indexed firm);
    event NettingPolicySet(address indexed firm, bool optIn, uint32 maxGapDays);
    event RiskTierSet(address indexed firm, uint8 tier);
    event FlagSet(address indexed firm, Flag flag);
    event FlagCleared(address indexed firm);

    error AlreadyOnboarded();
    error NotActiveFirm();
    error GapTooLarge();
    error InvalidTier();
    error InvalidFlag();

    constructor(address admin, address txAllowList_, address nativeMinter_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ONBOARDER_ROLE, admin);
        txAllowList = IAllowList(txAllowList_);
        nativeMinter = INativeMinter(nativeMinter_);
    }

    // ---------------------------------------------------------------- onboarding

    /// @notice KYB'si tamamlanan firmayı ağa alır; L1'de tx iznini açar ve gas token basar.
    function onboard(address firm, bytes32 vknHash, uint8 riskTier) external onlyRole(ONBOARDER_ROLE) {
        if (_firms[firm].active) revert AlreadyOnboarded();
        if (riskTier > 5) revert InvalidTier();
        _firms[firm] = Firm({
            active: true,
            nettingOptIn: false,
            maxMaturityGapDays: DEFAULT_MAX_GAP_DAYS,
            riskTier: riskTier,
            flag: Flag.None,
            vknHash: vknHash
        });
        unchecked {
            ++firmCount;
        }
        if (address(txAllowList) != address(0)) txAllowList.setEnabled(firm);
        if (address(nativeMinter) != address(0)) nativeMinter.mintNativeCoin(firm, ONBOARD_GAS_GRANT);
        emit FirmOnboarded(firm, vknHash, riskTier);
    }

    /// @notice Firmayı ağdan çıkarır; L1'de tx izni kapanır.
    function deactivate(address firm) external onlyRole(ONBOARDER_ROLE) {
        if (!_firms[firm].active) revert NotActiveFirm();
        _firms[firm].active = false;
        if (address(txAllowList) != address(0)) txAllowList.setNone(firm);
        emit FirmDeactivated(firm);
    }

    function setRiskTier(address firm, uint8 tier) external onlyRole(ONBOARDER_ROLE) {
        if (!_firms[firm].active) revert NotActiveFirm();
        if (tier > 5) revert InvalidTier();
        _firms[firm].riskTier = tier;
        emit RiskTierSet(firm, tier);
    }

    // ---------------------------------------------------------------- firm self-service

    /// @notice Firma mahsuba rıza verir/geri çeker ve kabul ettiği maksimum vade farkını belirler.
    function setNettingPolicy(bool optIn, uint32 maxGapDays) external {
        Firm storage f = _firms[msg.sender];
        if (!f.active) revert NotActiveFirm();
        if (maxGapDays > MAX_ALLOWED_GAP_DAYS) revert GapTooLarge();
        f.nettingOptIn = optIn;
        f.maxMaturityGapDays = maxGapDays;
        emit NettingPolicySet(msg.sender, optIn, maxGapDays);
    }

    // ---------------------------------------------------------------- flags

    function setFlag(address firm, Flag flag) external onlyRole(FLAGGER_ROLE) {
        if (flag == Flag.None) revert InvalidFlag();
        _firms[firm].flag = flag;
        emit FlagSet(firm, flag);
    }

    /// @notice Bayrağı yalnızca admin kaldırır (örn. borç kapandı, konkordato bitti).
    function clearFlag(address firm) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _firms[firm].flag = Flag.None;
        emit FlagCleared(firm);
    }

    // ---------------------------------------------------------------- views

    function firmOf(address firm) external view returns (Firm memory) {
        return _firms[firm];
    }

    function isActive(address firm) external view returns (bool) {
        return _firms[firm].active;
    }

    /// @notice Firma mahsup döngüsüne girebilir mi: aktif, rıza vermiş, bayraksız.
    function isEligibleForNetting(address firm) external view returns (bool) {
        Firm storage f = _firms[firm];
        return f.active && f.nettingOptIn && f.flag == Flag.None;
    }

    function maxGapOf(address firm) external view returns (uint32) {
        return _firms[firm].maxMaturityGapDays;
    }

    function riskTierOf(address firm) external view returns (uint8) {
        return _firms[firm].riskTier;
    }

    function flagOf(address firm) external view returns (Flag) {
        return _firms[firm].flag;
    }
}
