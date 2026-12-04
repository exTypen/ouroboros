// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ITeleporterMessenger, TeleporterMessageInput, TeleporterFeeInfo} from "@teleporter/ITeleporterMessenger.sol";
import {ITeleporterReceiver} from "@teleporter/ITeleporterReceiver.sol";
import {IERC20SendAndCallReceiver} from "@ictt/interfaces/IERC20SendAndCallReceiver.sol";
import {IERC20TokenTransferrer} from "@ictt/interfaces/IERC20TokenTransferrer.sol";
import {SendAndCallInput} from "@ictt/interfaces/ITokenTransferrer.sol";
import {OuroborosMessages} from "../shared/OuroborosMessages.sol";

/// @title OuroborosPool (C-Chain)
/// @notice Lisanslı finansörlerin (faktoring/banka) TL token yatırdığı ERC-4626 havuz.
///         Ouroboros L1'inden ICM ile gelen talepleri risk kurallarına göre otomatik onaylar,
///         avansı ICTT sendAndCall ile L1'deki geçide gönderir; geri ödemeyi ICTT ile alır.
/// @dev Havuz fatura/firma görmez: yalnızca taahhüt, tutar, vade ve risk sınıfı.
///      Fiyat oracle'ı yoktur (tek varlık: TL token). Risk sınıfı L1 konsorsiyumundan gelir (güven varsayımı).
contract OuroborosPool is ERC4626, AccessControl, ReentrancyGuard, ITeleporterReceiver, IERC20SendAndCallReceiver {
    using SafeERC20 for IERC20;
    using Math for uint256;

    bytes32 public constant LP_ROLE = keccak256("LP_ROLE"); // KYB'li finansör
    bytes32 public constant RISK_ROLE = keccak256("RISK_ROLE");

    enum DStatus {
        None,
        Funded,
        Repaid,
        Defaulted
    }

    struct Deal {
        uint128 advance;
        uint128 fee;
        uint64 dueDate;
        uint8 tier;
        DStatus status;
    }

    struct Remote {
        bytes32 l1BlockchainID;
        address gateway; // OuroborosGateway (L1)
        address tokenRemote; // ICTT ERC20TokenRemote (L1)
        address fallbackRecipientL1; // L1'de başarısız çağrı fonları (operatör multisig)
    }

    struct RiskParams {
        uint16 advanceRateBps; // fatura tutarının avans oranı (örn. 9000 = %90)
        uint16 maxUtilizationBps; // havuzun en fazla bu oranı dışarıda olabilir
        uint32 maxTenorDays;
        uint128 maxPerRequest;
        uint128 maxOutstanding; // ağ başına maruziyet tavanı
    }

    uint256 public constant BPS = 10_000;

    ITeleporterMessenger public immutable teleporter;
    IERC20TokenTransferrer public immutable tokenHome;

    Remote public remote;
    bool public configured;
    RiskParams public risk;
    /// @notice Risk sınıfına göre yıllık iskonto oranı (bps). 0 = bu sınıf finanse edilmez.
    uint16[6] public aprBps;

    uint256 public outstanding; // dışarıdaki anapara (avans)
    uint256 public totalFeesEarned;
    uint256 public totalLosses;
    mapping(bytes32 commitment => Deal) public deals;

    event DealFunded(bytes32 indexed commitment, uint256 face, uint256 advance, uint256 fee, uint8 tier, uint64 dueDate);
    event DealRejected(bytes32 indexed commitment, string reason);
    event DealRepaid(bytes32 indexed commitment, uint256 received, int256 pnl);
    event DealDefaulted(bytes32 indexed commitment, uint256 loss);
    event RiskParamsSet(RiskParams p);

    error NotConfigured();
    error AlreadyConfigured();
    error Unauthorized();
    error WrongStatus();
    error NotLP();
    error BadParams();

    constructor(
        address admin,
        IERC20 asset_,
        ITeleporterMessenger teleporter_,
        IERC20TokenTransferrer tokenHome_
    ) ERC4626(asset_) ERC20("Ouroboros Pool Share", "oUSDC-LP") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RISK_ROLE, admin);
        _grantRole(LP_ROLE, admin);
        teleporter = teleporter_;
        tokenHome = tokenHome_;
        risk = RiskParams({
            advanceRateBps: 9000,
            maxUtilizationBps: 9000,
            maxTenorDays: 120,
            maxPerRequest: type(uint128).max,
            maxOutstanding: type(uint128).max
        });
        // Varsayılan yıllık oranlar (TL): sınıf 1 %35 ... sınıf 5 %75. Sınıf 0 finanse edilmez.
        aprBps = [uint16(0), 3500, 4500, 5500, 6500, 7500];
    }

    // ================================================================ yönetim

    function configure(Remote calldata r) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (configured) revert AlreadyConfigured();
        remote = r;
        configured = true;
    }

    function setRiskParams(RiskParams calldata p) external onlyRole(RISK_ROLE) {
        if (p.advanceRateBps > BPS || p.maxUtilizationBps > BPS || p.maxTenorDays == 0) revert BadParams();
        risk = p;
        emit RiskParamsSet(p);
    }

    function setApr(uint8 tier, uint16 bps) external onlyRole(RISK_ROLE) {
        if (tier == 0 || tier > 5 || bps > BPS) revert BadParams();
        aprBps[tier] = bps;
    }

    // ================================================================ ERC-4626

    /// @notice Havuz varlığı = boştaki TL + dışarıdaki avanslar. Temerrüt zararı paylara yansır.
    function totalAssets() public view override returns (uint256) {
        return IERC20(asset()).balanceOf(address(this)) + outstanding;
    }

    function idle() public view returns (uint256) {
        return IERC20(asset()).balanceOf(address(this));
    }

    /// @dev İlk yatıran (share inflation) saldırısına karşı sanal pay ofseti.
    function _decimalsOffset() internal pure override returns (uint8) {
        return 6;
    }

    /// @notice Çekim, boştaki likiditeyle sınırlıdır (avansta olan para çekilemez).
    function maxWithdraw(address owner) public view override returns (uint256) {
        return Math.min(super.maxWithdraw(owner), idle());
    }

    function maxRedeem(address owner) public view override returns (uint256) {
        return Math.min(super.maxRedeem(owner), convertToShares(idle()));
    }

    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override nonReentrant {
        if (!hasRole(LP_ROLE, receiver)) revert NotLP();
        super._deposit(caller, receiver, assets, shares);
    }

    function _withdraw(address caller, address receiver, address owner, uint256 assets, uint256 shares)
        internal
        override
        nonReentrant
    {
        super._withdraw(caller, receiver, owner, assets, shares);
    }

    /// @dev Havuz payları yalnızca KYB'li finansörler arasında dolaşabilir.
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && !hasRole(LP_ROLE, to)) revert NotLP();
        super._update(from, to, value);
    }

    // ================================================================ L1 -> C (ICM)

    function receiveTeleporterMessage(bytes32 sourceBlockchainID, address originSenderAddress, bytes calldata message)
        external
        nonReentrant
    {
        if (msg.sender != address(teleporter)) revert Unauthorized();
        if (!configured || sourceBlockchainID != remote.l1BlockchainID || originSenderAddress != remote.gateway) {
            revert Unauthorized();
        }
        (OuroborosMessages.MsgType t, bytes memory body) = OuroborosMessages.decodeType(message);
        if (t == OuroborosMessages.MsgType.REQUEST) {
            (bytes32 commitment, uint256 face, uint64 dueDate, uint8 tier) =
                abi.decode(body, (bytes32, uint256, uint64, uint8));
            _decide(commitment, face, dueDate, tier);
        } else if (t == OuroborosMessages.MsgType.DEFAULT) {
            bytes32 commitment = abi.decode(body, (bytes32));
            Deal storage d = deals[commitment];
            if (d.status != DStatus.Funded) revert WrongStatus();
            d.status = DStatus.Defaulted;
            outstanding -= d.advance;
            totalLosses += d.advance;
            emit DealDefaulted(commitment, d.advance);
        } else {
            revert Unauthorized();
        }
    }

    /// @notice Otomatik kredi kararı. Reddedilen talep ICM ile L1'e bildirilir.
    function _decide(bytes32 commitment, uint256 face, uint64 dueDate, uint8 tier) private {
        if (deals[commitment].status != DStatus.None) return _reject(commitment, "duplicate");
        if (tier == 0 || tier > 5 || aprBps[tier] == 0) return _reject(commitment, "tier");
        if (dueDate <= block.timestamp) return _reject(commitment, "due");
        uint256 tenor = dueDate - block.timestamp;
        if (tenor > uint256(risk.maxTenorDays) * 1 days) return _reject(commitment, "tenor");
        if (face > risk.maxPerRequest) return _reject(commitment, "size");

        uint256 advance = face.mulDiv(risk.advanceRateBps, BPS);
        // ücret yukarı yuvarlanır (havuz lehine)
        uint256 fee = face.mulDiv(uint256(aprBps[tier]) * tenor, BPS * 365 days, Math.Rounding.Ceil);
        if (advance == 0 || advance + fee > face) return _reject(commitment, "terms");
        if (advance > idle()) return _reject(commitment, "liquidity");
        if (outstanding + advance > risk.maxOutstanding) return _reject(commitment, "exposure");
        if ((outstanding + advance) * BPS > uint256(risk.maxUtilizationBps) * totalAssets()) {
            return _reject(commitment, "utilization");
        }

        deals[commitment] = Deal({
            advance: uint128(advance),
            fee: uint128(fee),
            dueDate: dueDate,
            tier: tier,
            status: DStatus.Funded
        });
        outstanding += advance;
        emit DealFunded(commitment, face, advance, fee, tier, dueDate);

        IERC20(asset()).forceApprove(address(tokenHome), advance);
        tokenHome.sendAndCall(
            SendAndCallInput({
                destinationBlockchainID: remote.l1BlockchainID,
                destinationTokenTransferrerAddress: remote.tokenRemote,
                recipientContract: remote.gateway,
                recipientPayload: OuroborosMessages.encodeFund(commitment, advance, fee),
                requiredGasLimit: 500_000,
                recipientGasLimit: 300_000,
                multiHopFallback: address(0),
                fallbackRecipient: remote.fallbackRecipientL1,
                primaryFeeTokenAddress: asset(),
                primaryFee: 0,
                secondaryFee: 0
            }),
            advance
        );
    }

    function _reject(bytes32 commitment, string memory reason) private {
        emit DealRejected(commitment, reason);
        teleporter.sendCrossChainMessage(
            TeleporterMessageInput({
                destinationBlockchainID: remote.l1BlockchainID,
                destinationAddress: remote.gateway,
                feeInfo: TeleporterFeeInfo({feeTokenAddress: asset(), amount: 0}),
                requiredGasLimit: 200_000,
                allowedRelayerAddresses: new address[](0),
                message: OuroborosMessages.encodeSimple(OuroborosMessages.MsgType.REJECT, commitment)
            })
        );
    }

    // ================================================================ L1 -> C : geri ödeme (ICTT sendAndCall)

    function receiveTokens(
        bytes32 sourceBlockchainID,
        address originTokenTransferrerAddress,
        address originSenderAddress,
        address token_,
        uint256 amount,
        bytes calldata payload
    ) external nonReentrant {
        if (msg.sender != address(tokenHome) || token_ != asset()) revert Unauthorized();
        if (
            sourceBlockchainID != remote.l1BlockchainID || originTokenTransferrerAddress != remote.tokenRemote
                || originSenderAddress != remote.gateway
        ) revert Unauthorized();
        (OuroborosMessages.MsgType t, bytes memory body) = OuroborosMessages.decodeType(payload);
        if (t != OuroborosMessages.MsgType.REPAY) revert Unauthorized();
        bytes32 commitment = abi.decode(body, (bytes32));
        Deal storage d = deals[commitment];
        if (d.status != DStatus.Funded) revert WrongStatus();

        d.status = DStatus.Repaid;
        outstanding -= d.advance;
        IERC20(asset()).safeTransferFrom(msg.sender, address(this), amount);
        int256 pnl = int256(amount) - int256(uint256(d.advance));
        if (pnl > 0) totalFeesEarned += uint256(pnl);
        else if (pnl < 0) totalLosses += uint256(-pnl);
        emit DealRepaid(commitment, amount, pnl);
    }

    // ================================================================ ERC165

    function supportsInterface(bytes4 interfaceId) public view override(AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
