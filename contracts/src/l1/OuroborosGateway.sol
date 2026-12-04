// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ITeleporterMessenger, TeleporterMessageInput, TeleporterFeeInfo} from "@teleporter/ITeleporterMessenger.sol";
import {ITeleporterReceiver} from "@teleporter/ITeleporterReceiver.sol";
import {IERC20SendAndCallReceiver} from "@ictt/interfaces/IERC20SendAndCallReceiver.sol";
import {IERC20TokenTransferrer} from "@ictt/interfaces/IERC20TokenTransferrer.sol";
import {SendAndCallInput} from "@ictt/interfaces/ITokenTransferrer.sol";
import {OuroborosLedger, IOuroborosGatewayHooks} from "./OuroborosLedger.sol";
import {OuroborosRegistry} from "./OuroborosRegistry.sol";
import {OuroborosMessages} from "../shared/OuroborosMessages.sol";

/// @title OuroborosGateway (L1)
/// @notice Özel L1'deki faturayı C-Chain'deki likidite havuzuna bağlar.
///         Talep ICM (Teleporter) ile, para ICTT (sendAndCall) ile taşınır.
///         C-Chain'e yalnızca tuzlanmış taahhüt + tutar + vade + risk sınıfı çıkar; fatura ve firma bilgisi L1'de kalır.
contract OuroborosGateway is AccessControl, ReentrancyGuard, ITeleporterReceiver, IERC20SendAndCallReceiver, IOuroborosGatewayHooks {
    using SafeERC20 for IERC20;

    enum FStatus {
        None,
        Requested,
        Funded,
        Repaid,
        Defaulted,
        Rejected,
        Cancelled // borç avans gelmeden kapandı; gelen avans havuza iade edilir
    }

    struct Financing {
        bytes32 obligationId;
        address seller;
        uint128 face;
        uint128 advance;
        uint128 fee;
        uint64 dueDate;
        FStatus status;
    }

    struct Remote {
        bytes32 cChainBlockchainID;
        address pool; // OuroborosPool (C-Chain)
        address tokenHome; // ICTT ERC20TokenHome (C-Chain)
        address fallbackRecipientC; // C-Chain'de başarısız çağrılar için (operatör multisig)
    }

    ITeleporterMessenger public immutable teleporter;
    OuroborosLedger public immutable ledger;
    OuroborosRegistry public immutable registry;
    /// @notice L1'deki TL token = ICTT ERC20TokenRemote (token ve transferrer aynı kontrat).
    IERC20 public immutable token;

    Remote public remote;
    bool public configured;
    uint256 public requestGasLimit = 700_000; // havuz kararı + ICTT gönderimi
    uint256 public repayRequiredGasLimit = 450_000;
    uint256 public repayRecipientGasLimit = 250_000;

    mapping(bytes32 commitment => Financing) public financings;
    mapping(bytes32 obligationId => bytes32 commitment) public commitmentOf;

    event FinancingRequested(bytes32 indexed obligationId, bytes32 indexed commitment, uint256 face, uint8 riskTier, bytes32 teleporterMessageId);
    event FinancingRejected(bytes32 indexed commitment);
    event FinancingFunded(bytes32 indexed commitment, address indexed seller, uint256 advance, uint256 fee);
    event FinancingRepaid(bytes32 indexed commitment, uint256 toPool, uint256 holdbackToSeller);
    event FinancingDefaulted(bytes32 indexed commitment);
    event FinancingCancelled(bytes32 indexed commitment, uint256 refundedToPool);

    error NotConfigured();
    error AlreadyConfigured();
    error NotCreditor();
    error Unrated();
    error UnknownCommitment();
    error WrongStatus();
    error Unauthorized();
    error BadTerms();
    error AmountMismatch();

    constructor(address admin, ITeleporterMessenger teleporter_, OuroborosLedger ledger_, OuroborosRegistry registry_, IERC20 token_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        teleporter = teleporter_;
        ledger = ledger_;
        registry = registry_;
        token = token_;
    }

    function configure(Remote calldata r) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (configured) revert AlreadyConfigured();
        remote = r;
        configured = true;
    }

    function setGasLimits(uint256 request_, uint256 repayRequired_, uint256 repayRecipient_)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        requestGasLimit = request_;
        repayRequiredGasLimit = repayRequired_;
        repayRecipientGasLimit = repayRecipient_;
    }

    // ================================================================ L1 -> C : talep

    /// @notice Alacaklı, açık ve teyitli faturasının erken ödenmesini talep eder.
    /// @param salt Taahhüdü tahmin edilemez kılan rastgele değer (istemci üretir, L1'de saklanır).
    function requestFinancing(bytes32 obligationId, bytes32 salt) external nonReentrant returns (bytes32 commitment) {
        if (!configured) revert NotConfigured();
        OuroborosLedger.Obligation memory o = ledger.getObligation(obligationId);
        if (msg.sender != o.creditor) revert NotCreditor();
        uint8 tier = registry.riskTierOf(o.debtor);
        if (tier == 0) revert Unrated();

        ledger.assignToGateway(obligationId); // durum/güncellik/vade kontrolleri ledger'da

        commitment = keccak256(abi.encode(obligationId, salt, address(this), block.chainid));
        financings[commitment] = Financing({
            obligationId: obligationId,
            seller: o.creditor,
            face: o.remaining,
            advance: 0,
            fee: 0,
            dueDate: o.dueDate,
            status: FStatus.Requested
        });
        commitmentOf[obligationId] = commitment;

        bytes32 msgId = teleporter.sendCrossChainMessage(
            TeleporterMessageInput({
                destinationBlockchainID: remote.cChainBlockchainID,
                destinationAddress: remote.pool,
                feeInfo: TeleporterFeeInfo({feeTokenAddress: address(token), amount: 0}),
                requiredGasLimit: requestGasLimit,
                allowedRelayerAddresses: new address[](0),
                message: OuroborosMessages.encodeRequest(commitment, o.remaining, o.dueDate, tier)
            })
        );
        emit FinancingRequested(obligationId, commitment, o.remaining, tier, msgId);
    }

    // ================================================================ C -> L1 : ret (ICM)

    function receiveTeleporterMessage(bytes32 sourceBlockchainID, address originSenderAddress, bytes calldata message)
        external
        nonReentrant
    {
        if (msg.sender != address(teleporter)) revert Unauthorized();
        if (sourceBlockchainID != remote.cChainBlockchainID || originSenderAddress != remote.pool) revert Unauthorized();
        (OuroborosMessages.MsgType t, bytes memory body) = OuroborosMessages.decodeType(message);
        if (t != OuroborosMessages.MsgType.REJECT) revert Unauthorized();
        bytes32 commitment = abi.decode(body, (bytes32));
        Financing storage f = financings[commitment];
        if (f.status != FStatus.Requested) revert WrongStatus();
        f.status = FStatus.Rejected;
        ledger.unassignFromGateway(f.obligationId);
        emit FinancingRejected(commitment);
    }

    // ================================================================ C -> L1 : avans (ICTT sendAndCall)

    function receiveTokens(
        bytes32 sourceBlockchainID,
        address originTokenTransferrerAddress,
        address originSenderAddress,
        address token_,
        uint256 amount,
        bytes calldata payload
    ) external nonReentrant {
        if (msg.sender != address(token) || token_ != address(token)) revert Unauthorized();
        if (
            sourceBlockchainID != remote.cChainBlockchainID || originTokenTransferrerAddress != remote.tokenHome
                || originSenderAddress != remote.pool
        ) revert Unauthorized();

        (OuroborosMessages.MsgType t, bytes memory body) = OuroborosMessages.decodeType(payload);
        if (t != OuroborosMessages.MsgType.FUND) revert Unauthorized();
        (bytes32 commitment, uint256 advance, uint256 fee) = abi.decode(body, (bytes32, uint256, uint256));
        if (amount != advance) revert AmountMismatch();
        Financing storage f = financings[commitment];

        token.safeTransferFrom(msg.sender, address(this), amount);

        if (f.status == FStatus.Requested) {
            if (advance + fee > f.face || advance == 0) revert BadTerms();
            f.advance = uint128(advance);
            f.fee = uint128(fee);
            f.status = FStatus.Funded;
            token.safeTransfer(f.seller, advance);
            emit FinancingFunded(commitment, f.seller, advance, fee);
        } else if (f.status == FStatus.Cancelled) {
            // borç avans yolda iken kapandı: avansı ücretsiz olarak havuza geri gönder
            f.advance = uint128(advance);
            _sendToPool(commitment, amount);
            emit FinancingCancelled(commitment, amount);
        } else {
            revert WrongStatus(); // ICTT tutarı fallbackRecipient'a yönlendirir
        }
    }

    // ================================================================ ledger kancaları

    /// @notice Ledger, finanse edilmiş kenarın tamamı ödendiğinde çağırır (tutar geçide aktarılmıştır).
    function onRepaid(bytes32 obligationId, uint256 amount) external nonReentrant {
        if (msg.sender != address(ledger)) revert Unauthorized();
        bytes32 commitment = commitmentOf[obligationId];
        Financing storage f = financings[commitment];
        if (f.status == FStatus.Funded) {
            uint256 toPool = uint256(f.advance) + f.fee;
            uint256 holdback = amount - toPool; // advance + fee <= face == amount (receiveTokens'ta kontrol)
            f.status = FStatus.Repaid;
            if (holdback > 0) token.safeTransfer(f.seller, holdback);
            _sendToPool(commitment, toPool);
            emit FinancingRepaid(commitment, toPool, holdback);
        } else if (f.status == FStatus.Requested) {
            // avans henüz gelmedi: tutar satıcıya, gelecek avans havuza iade edilecek
            f.status = FStatus.Cancelled;
            token.safeTransfer(f.seller, amount);
            emit FinancingCancelled(commitment, 0);
        } else {
            revert WrongStatus();
        }
    }

    /// @notice Ledger, finanse edilmiş kenar temerrüde düştüğünde veya uyuşmazlıkla iptal edildiğinde çağırır.
    function onDefault(bytes32 obligationId) external nonReentrant {
        if (msg.sender != address(ledger)) revert Unauthorized();
        bytes32 commitment = commitmentOf[obligationId];
        Financing storage f = financings[commitment];
        if (f.status == FStatus.Funded) {
            f.status = FStatus.Defaulted;
            teleporter.sendCrossChainMessage(
                TeleporterMessageInput({
                    destinationBlockchainID: remote.cChainBlockchainID,
                    destinationAddress: remote.pool,
                    feeInfo: TeleporterFeeInfo({feeTokenAddress: address(token), amount: 0}),
                    requiredGasLimit: 200_000,
                    allowedRelayerAddresses: new address[](0),
                    message: OuroborosMessages.encodeSimple(OuroborosMessages.MsgType.DEFAULT, commitment)
                })
            );
            emit FinancingDefaulted(commitment);
        } else if (f.status == FStatus.Requested) {
            f.status = FStatus.Cancelled;
            emit FinancingCancelled(commitment, 0);
        } else {
            revert WrongStatus();
        }
    }

    // ================================================================ internal

    function _sendToPool(bytes32 commitment, uint256 amount) private {
        token.forceApprove(address(token), amount);
        IERC20TokenTransferrer(address(token)).sendAndCall(
            SendAndCallInput({
                destinationBlockchainID: remote.cChainBlockchainID,
                destinationTokenTransferrerAddress: remote.tokenHome,
                recipientContract: remote.pool,
                recipientPayload: OuroborosMessages.encodeSimple(OuroborosMessages.MsgType.REPAY, commitment),
                requiredGasLimit: repayRequiredGasLimit,
                recipientGasLimit: repayRecipientGasLimit,
                multiHopFallback: address(0),
                fallbackRecipient: remote.fallbackRecipientC,
                primaryFeeTokenAddress: address(token),
                primaryFee: 0,
                secondaryFee: 0
            }),
            amount
        );
    }
}
