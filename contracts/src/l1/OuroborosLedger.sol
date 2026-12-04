// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {OuroborosRegistry} from "./OuroborosRegistry.sol";

interface IOuroborosGatewayHooks {
    function onRepaid(bytes32 obligationId, uint256 amount) external;
    function onDefault(bytes32 obligationId) external;
}

/// @title OuroborosLedger
/// @notice Firmalar arası borç kayıtları (her e-Fatura = bir kenar), çok taraflı döngü mahsubu,
///         vadede otomatik ödeme ("tek bakiye") ve temerrüt yönetimi.
/// @dev Temel değişmez: settleCycle hiçbir firmanın net pozisyonunu (alacak − borç) değiştirmez.
///      Kenar kimliği = ETTN özetidir; aynı fatura ikinci kez kaydedilemez.
contract OuroborosLedger is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice e-Fatura entegratörü oracle'ı (üretimde çoklu imzalı). Ticari e-Fatura KABUL'ünü kayda çevirir.
    bytes32 public constant ATTESTER_ROLE = keccak256("ATTESTER_ROLE");
    /// @notice Uyuşmazlık hakemi (üretimde konsorsiyumun bağımsız denetçisi).
    bytes32 public constant ARBITER_ROLE = keccak256("ARBITER_ROLE");

    uint64 public constant FRESHNESS_WINDOW = 7 days; // alacaklı teyidi bu süreden eskiyse kenar mahsuba girmez
    uint64 public constant GRACE_PERIOD = 7 days; // vadeden sonra temerrüt ilanına kadar tolerans
    uint256 public constant MAX_CYCLE_LENGTH = 8;

    enum Status {
        None,
        Proposed, // alacaklı önerdi, borçlu henüz onaylamadı (TEMEL fatura yolu)
        Active,
        Frozen, // uyuşmazlık: mahsuba ve ödemeye kapalı
        Closed, // tamamen ödendi veya mahsup edildi
        Defaulted,
        Cancelled // reddedildi veya uyuşmazlık sonucu iptal
    }

    struct Obligation {
        address debtor;
        address creditor;
        uint128 amount; // fatura tutarı (TL token birimi)
        uint128 remaining; // açık kalan tutar
        uint64 dueDate;
        uint64 confirmedAt; // son alacaklı teyidi (güncellik kontrolü)
        Status status;
        bool financed; // alacak finansman geçidine devredildi
        address frozenBy;
    }

    IERC20 public immutable settlementToken; // L1'de ICTT ile gelen TL token (lisanslı e-para ortağının token'ı)
    OuroborosRegistry public immutable registry;
    address public gateway;

    mapping(bytes32 => Obligation) private _obligations;
    /// @notice Açık (Active/Frozen) kenarların toplamları; net pozisyon = alacak − borç.
    mapping(address => uint256) public openReceivable;
    mapping(address => uint256) public openPayable;
    uint256 public cycleCount;
    uint256 public totalNetted;

    event ObligationRecorded(bytes32 indexed id, address indexed debtor, address indexed creditor, uint256 amount, uint64 dueDate, bool attested);
    event ObligationProposed(bytes32 indexed id, address indexed debtor, address indexed creditor, uint256 amount, uint64 dueDate);
    event ObligationRejected(bytes32 indexed id);
    event ObligationReconfirmed(bytes32 indexed id);
    event ObligationFrozen(bytes32 indexed id, address by);
    event ObligationUnfrozen(bytes32 indexed id);
    event DisputeResolved(bytes32 indexed id, bool invoiceInvalid);
    event PaidOffchain(bytes32 indexed id, uint256 amount, uint256 remaining);
    event Paid(bytes32 indexed id, address indexed payer, address indexed payee, uint256 amount, uint256 remaining);
    event CycleSettled(uint256 indexed cycleId, bytes32[] ids, uint256 amount);
    event Defaulted(bytes32 indexed id, address indexed debtor);
    event FinancingAssigned(bytes32 indexed id, bool assigned);
    event GatewaySet(address gateway);

    error InvalidParties();
    error InvalidAmount();
    error InvalidDueDate();
    error AlreadyExists();
    error WrongStatus();
    error NotDebtor();
    error NotCreditor();
    error NotParty();
    error NotGateway();
    error IsFinanced();
    error NotDue();
    error NotOverdue();
    error CycleTooShort();
    error CycleTooLong();
    error DuplicateEdge();
    error NotClosed();
    error Stale();
    error NotEligible();
    error MaturityGapTooLarge();
    error ExceedsRemaining();
    error GatewayAlreadySet();

    constructor(address admin, IERC20 settlementToken_, OuroborosRegistry registry_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ARBITER_ROLE, admin);
        settlementToken = settlementToken_;
        registry = registry_;
    }

    /// @notice Finansman geçidi bir kez bağlanır.
    function setGateway(address gateway_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (gateway != address(0)) revert GatewayAlreadySet();
        gateway = gateway_;
        emit GatewaySet(gateway_);
    }

    // ================================================================ kayıt

    /// @notice Ticari e-Fatura KABUL yanıtı alınmış faturayı borç kaydına çevirir (entegratör oracle'ı).
    function attestInvoice(bytes32 ettnHash, address debtor, address creditor, uint128 amount, uint64 dueDate)
        external
        onlyRole(ATTESTER_ROLE)
    {
        _validateNew(ettnHash, debtor, creditor, amount, dueDate);
        _obligations[ettnHash] = Obligation({
            debtor: debtor,
            creditor: creditor,
            amount: amount,
            remaining: amount,
            dueDate: dueDate,
            confirmedAt: uint64(block.timestamp),
            status: Status.Active,
            financed: false,
            frozenBy: address(0)
        });
        _addOpen(debtor, creditor, amount);
        emit ObligationRecorded(ettnHash, debtor, creditor, amount, dueDate, true);
    }

    /// @notice TEMEL fatura yolu: alacaklı önerir, borçlu uygulamada (passkey) onaylar.
    function proposeObligation(bytes32 ettnHash, address debtor, uint128 amount, uint64 dueDate) external {
        _validateNew(ettnHash, debtor, msg.sender, amount, dueDate);
        _obligations[ettnHash] = Obligation({
            debtor: debtor,
            creditor: msg.sender,
            amount: amount,
            remaining: amount,
            dueDate: dueDate,
            confirmedAt: uint64(block.timestamp),
            status: Status.Proposed,
            financed: false,
            frozenBy: address(0)
        });
        emit ObligationProposed(ettnHash, debtor, msg.sender, amount, dueDate);
    }

    function acceptObligation(bytes32 id) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Proposed) revert WrongStatus();
        if (msg.sender != o.debtor) revert NotDebtor();
        if (o.dueDate <= block.timestamp) revert InvalidDueDate();
        o.status = Status.Active;
        o.confirmedAt = uint64(block.timestamp);
        _addOpen(o.debtor, o.creditor, o.remaining);
        emit ObligationRecorded(id, o.debtor, o.creditor, o.amount, o.dueDate, false);
    }

    function rejectProposal(bytes32 id) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Proposed) revert WrongStatus();
        if (msg.sender != o.debtor) revert NotDebtor();
        o.status = Status.Cancelled;
        emit ObligationRejected(id);
    }

    // ================================================================ güncellik ve uyuşmazlık

    /// @notice Alacaklı, kaydın hâlâ geçerli ve zincir dışında ödenmemiş olduğunu teyit eder.
    function reconfirm(bytes32 id) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (msg.sender != o.creditor) revert NotCreditor();
        o.confirmedAt = uint64(block.timestamp);
        emit ObligationReconfirmed(id);
    }

    /// @notice Zincir dışında yapılan (kısmi) ödemeyi alacaklı kayda geçirir. Finanse edilmiş kenarda yasak.
    function markPaidOffchain(bytes32 id, uint128 amount) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active && o.status != Status.Frozen) revert WrongStatus();
        if (msg.sender != o.creditor) revert NotCreditor();
        if (o.financed) revert IsFinanced();
        if (amount == 0 || amount > o.remaining) revert InvalidAmount();
        o.remaining -= amount;
        _subOpen(o.debtor, o.creditor, amount);
        if (o.remaining == 0) o.status = Status.Closed;
        emit PaidOffchain(id, amount, o.remaining);
    }

    /// @notice Taraflardan biri uyuşmazlık açar (örn. kabul sonrası kalite sorunu). Kenar mahsuba ve ödemeye kapanır.
    function freeze(bytes32 id) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (msg.sender != o.debtor && msg.sender != o.creditor) revert NotParty();
        o.status = Status.Frozen;
        o.frozenBy = msg.sender;
        emit ObligationFrozen(id, msg.sender);
    }

    /// @notice Dondurmayı açan taraf geri alır.
    function unfreeze(bytes32 id) external {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Frozen) revert WrongStatus();
        if (msg.sender != o.frozenBy) revert NotParty();
        _reactivate(o);
        emit ObligationUnfrozen(id);
    }

    /// @notice Hakem uyuşmazlığı çözer. invoiceInvalid=true ise kayıt iptal edilir.
    function resolveDispute(bytes32 id, bool invoiceInvalid) external onlyRole(ARBITER_ROLE) nonReentrant {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Frozen) revert WrongStatus();
        if (invoiceInvalid) {
            uint128 rem = o.remaining;
            o.status = Status.Cancelled;
            o.remaining = 0;
            _subOpen(o.debtor, o.creditor, rem);
            emit DisputeResolved(id, true);
            if (o.financed) IOuroborosGatewayHooks(gateway).onDefault(id);
        } else {
            _reactivate(o);
            emit DisputeResolved(id, false);
        }
    }

    // ================================================================ döngü mahsubu

    /// @notice Kapalı bir borç döngüsünde her kenardan aynı tutarı atomik olarak düşer.
    /// @dev ids[i].creditor == ids[i+1].debtor ve son kenarın alacaklısı ilk kenarın borçlusu olmalı.
    ///      Herkes çağırabilir (mahsup motoru); tüm güvenlik kontrolleri zincir üstündedir ve işlem değer-nötrdür.
    function settleCycle(bytes32[] calldata ids, uint128 amount) external nonReentrant returns (uint256 cycleId) {
        uint256 n = ids.length;
        if (n < 2) revert CycleTooShort();
        if (n > MAX_CYCLE_LENGTH) revert CycleTooLong();
        if (amount == 0) revert InvalidAmount();

        uint64 minDue = type(uint64).max;
        uint64 maxDue = 0;
        uint32 gapLimitDays = type(uint32).max;

        for (uint256 i = 0; i < n; ++i) {
            for (uint256 j = 0; j < i; ++j) {
                if (ids[i] == ids[j]) revert DuplicateEdge();
            }
            Obligation storage o = _obligations[ids[i]];
            if (o.status != Status.Active) revert WrongStatus();
            if (o.financed) revert IsFinanced();
            if (block.timestamp - o.confirmedAt > FRESHNESS_WINDOW) revert Stale();
            if (amount > o.remaining) revert ExceedsRemaining();
            // zincir: bu kenarın alacaklısı bir sonrakinin borçlusu
            address nextDebtor = _obligations[ids[(i + 1) % n]].debtor;
            if (o.creditor != nextDebtor) revert NotClosed();
            // düğüm uygunluğu: rıza + bayraksız + aktif
            if (!registry.isEligibleForNetting(o.debtor)) revert NotEligible();
            uint32 g = registry.maxGapOf(o.debtor);
            if (g < gapLimitDays) gapLimitDays = g;
            if (o.dueDate < minDue) minDue = o.dueDate;
            if (o.dueDate > maxDue) maxDue = o.dueDate;
        }
        if (uint256(maxDue - minDue) > uint256(gapLimitDays) * 1 days) revert MaturityGapTooLarge();

        for (uint256 i = 0; i < n; ++i) {
            Obligation storage o = _obligations[ids[i]];
            o.remaining -= amount;
            _subOpen(o.debtor, o.creditor, amount);
            if (o.remaining == 0) o.status = Status.Closed;
        }
        cycleId = ++cycleCount;
        totalNetted += uint256(amount) * n;
        emit CycleSettled(cycleId, ids, amount);
    }

    // ================================================================ ödeme ("tek bakiye")

    /// @notice Vadesi gelen kenarı borçlunun tek bakiyesinden öder. Herkes (keeper) çağırabilir.
    /// @dev Borçlu, ledger'a TL token onayı (allowance) vermiştir. Ledger yalnızca vadesi gelmiş, aktif kenarı,
    ///      tam kalan tutar kadar ve doğru alacaklıya ödeyebilir; başka hiçbir harcama yetkisi yoktur.
    function payDue(bytes32 id) external nonReentrant {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (block.timestamp < o.dueDate) revert NotDue();
        _pay(id, o, o.remaining, o.debtor);
    }

    /// @notice Borçlu vadeden önce (kısmen) öder. Finanse edilmiş kenarda yalnızca tam ödeme.
    function payEarly(bytes32 id, uint128 amount) external nonReentrant {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (msg.sender != o.debtor) revert NotDebtor();
        if (amount == 0 || amount > o.remaining) revert InvalidAmount();
        if (o.financed && amount != o.remaining) revert IsFinanced();
        _pay(id, o, amount, msg.sender);
    }

    function _pay(bytes32 id, Obligation storage o, uint128 amount, address payer) private {
        address payee = o.financed ? gateway : o.creditor;
        o.remaining -= amount;
        _subOpen(o.debtor, o.creditor, amount);
        bool closed = o.remaining == 0;
        if (closed) o.status = Status.Closed;
        settlementToken.safeTransferFrom(payer, payee, amount);
        emit Paid(id, payer, payee, amount, o.remaining);
        if (closed && o.financed) IOuroborosGatewayHooks(gateway).onRepaid(id, amount);
    }

    /// @notice Vade + tolerans geçmiş ödenmemiş kenarı temerrüde düşürür; borçlu bayraklanır.
    function markDefault(bytes32 id) external nonReentrant {
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (block.timestamp <= uint256(o.dueDate) + GRACE_PERIOD) revert NotOverdue();
        o.status = Status.Defaulted;
        _subOpen(o.debtor, o.creditor, o.remaining);
        registry.setFlag(o.debtor, OuroborosRegistry.Flag.Default);
        emit Defaulted(id, o.debtor);
        if (o.financed) IOuroborosGatewayHooks(gateway).onDefault(id);
    }

    // ================================================================ finansman geçidi

    function assignToGateway(bytes32 id) external {
        if (msg.sender != gateway) revert NotGateway();
        Obligation storage o = _obligations[id];
        if (o.status != Status.Active) revert WrongStatus();
        if (o.financed) revert IsFinanced();
        if (block.timestamp - o.confirmedAt > FRESHNESS_WINDOW) revert Stale();
        if (o.dueDate <= block.timestamp) revert InvalidDueDate();
        o.financed = true;
        emit FinancingAssigned(id, true);
    }

    function unassignFromGateway(bytes32 id) external {
        if (msg.sender != gateway) revert NotGateway();
        Obligation storage o = _obligations[id];
        if (!o.financed) revert WrongStatus();
        o.financed = false;
        emit FinancingAssigned(id, false);
    }

    // ================================================================ views

    function getObligation(bytes32 id) external view returns (Obligation memory) {
        return _obligations[id];
    }

    function netPosition(address firm) external view returns (int256) {
        return int256(openReceivable[firm]) - int256(openPayable[firm]);
    }

    // ================================================================ internal

    function _validateNew(bytes32 id, address debtor, address creditor, uint128 amount, uint64 dueDate) private view {
        if (_obligations[id].status != Status.None) revert AlreadyExists();
        if (debtor == creditor || debtor == address(0) || creditor == address(0)) revert InvalidParties();
        if (!registry.isActive(debtor) || !registry.isActive(creditor)) revert InvalidParties();
        if (amount == 0) revert InvalidAmount();
        if (dueDate <= block.timestamp) revert InvalidDueDate();
    }

    function _reactivate(Obligation storage o) private {
        o.status = Status.Active;
        o.frozenBy = address(0);
        o.confirmedAt = uint64(block.timestamp);
    }

    function _addOpen(address debtor, address creditor, uint256 amount) private {
        openPayable[debtor] += amount;
        openReceivable[creditor] += amount;
    }

    function _subOpen(address debtor, address creditor, uint256 amount) private {
        openPayable[debtor] -= amount;
        openReceivable[creditor] -= amount;
    }
}
