// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ITeleporterMessenger, TeleporterMessageInput} from "@teleporter/ITeleporterMessenger.sol";
import {ITeleporterReceiver} from "@teleporter/ITeleporterReceiver.sol";
import {IERC20SendAndCallReceiver} from "@ictt/interfaces/IERC20SendAndCallReceiver.sol";
import {SendAndCallInput, SendTokensInput} from "@ictt/interfaces/ITokenTransferrer.sol";

/// @notice Basit ERC20 (L1 tarafı testlerinde stabil coin).
contract MockERC20 is ERC20 {
    constructor(string memory n, string memory s) ERC20(n, s) {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Tek EVM'de iki zinciri taklit eden Teleporter. Mesajlar kuyruğa alınır, test `deliverNext` ile teslim eder.
contract MockTeleporter {
    struct Pending {
        bytes32 sourceBlockchainID;
        address origin;
        address destination;
        bytes message;
    }

    mapping(address => bytes32) public chainOf; // gönderici kontrat -> hangi "zincirde"
    Pending[] public queue;
    uint256 public head;
    uint256 public nonce;

    function setChain(address sender, bytes32 chainId) external {
        chainOf[sender] = chainId;
    }

    function sendCrossChainMessage(TeleporterMessageInput calldata input) external returns (bytes32) {
        queue.push(Pending(chainOf[msg.sender], msg.sender, input.destinationAddress, input.message));
        return bytes32(++nonce);
    }

    function pendingCount() external view returns (uint256) {
        return queue.length - head;
    }

    function deliverNext() external {
        Pending memory p = queue[head++];
        ITeleporterReceiver(p.destination).receiveTeleporterMessage(p.sourceBlockchainID, p.origin, p.message);
    }
}

/// @notice ICTT köprüsünün iki ucu (Home: C-Chain'de varlığı kilitler, Remote: L1'de temsil token'ı basar).
///         sendAndCall akışı gerçek ICTT ile aynıdır: alıcıya onay verilir, alıcı transferFrom ile çeker.
contract MockTokenHome {
    struct Pending {
        bytes32 sourceBlockchainID;
        address originSender;
        address recipientContract;
        uint256 amount;
        bytes payload;
    }

    IERC20 public immutable asset;
    MockTokenRemote public remote;
    bytes32 public immutable homeChain;
    Pending[] public outbound; // home -> remote
    uint256 public outHead;

    constructor(IERC20 asset_, bytes32 homeChain_) {
        asset = asset_;
        homeChain = homeChain_;
    }

    function setRemote(MockTokenRemote r) external {
        remote = r;
    }

    function sendAndCall(SendAndCallInput calldata input, uint256 amount) external {
        asset.transferFrom(msg.sender, address(this), amount); // kilitle
        outbound.push(Pending(homeChain, msg.sender, input.recipientContract, amount, input.recipientPayload));
    }

    function send(SendTokensInput calldata, uint256) external pure {
        revert("not used");
    }

    /// @notice Basit köprüleme (ICTT `send`): C-Chain USDC kilitlenir, L1'de aynı miktar basılır.
    ///         Firmaların "tek bakiye"ye para yatırması bu yoldan olur. Anında teslim (test kolaylığı).
    function bridgeTo(address to, uint256 amount) external {
        asset.transferFrom(msg.sender, address(this), amount);
        remote.mintTo(to, amount);
    }

    function pendingOut() external view returns (uint256) {
        return outbound.length - outHead;
    }

    /// @notice Home -> Remote teslimatı: remote'ta token basılır ve alıcı çağrılır.
    function deliverOut() external {
        Pending memory p = outbound[outHead++];
        remote.mintAndCall(p.sourceBlockchainID, address(this), p.originSender, p.recipientContract, p.amount, p.payload);
    }

    /// @notice Remote -> Home teslimatı (remote çağırır): kilitli varlık alıcıya onaylanır, alıcı çağrılır.
    function releaseAndCall(
        bytes32 sourceBlockchainID,
        address originTransferrer,
        address originSender,
        address recipient,
        uint256 amount,
        bytes calldata payload
    ) external {
        require(msg.sender == address(remote), "only remote");
        asset.approve(recipient, amount);
        IERC20SendAndCallReceiver(recipient).receiveTokens(
            sourceBlockchainID, originTransferrer, originSender, address(asset), amount, payload
        );
        uint256 left = asset.allowance(address(this), recipient);
        asset.approve(recipient, 0);
        require(left == 0, "recipient did not pull");
    }
}

contract MockTokenRemote is ERC20 {
    struct Pending {
        address originSender;
        address recipientContract;
        uint256 amount;
        bytes payload;
    }

    MockTokenHome public immutable home;
    bytes32 public immutable remoteChain;
    Pending[] public outbound; // remote -> home
    uint256 public outHead;

    constructor(MockTokenHome home_, bytes32 remoteChain_) ERC20("Ouroboros USDC (L1)", "USDC.d") {
        home = home_;
        remoteChain = remoteChain_;
    }

    function mintAndCall(
        bytes32 sourceBlockchainID,
        address originTransferrer,
        address originSender,
        address recipient,
        uint256 amount,
        bytes calldata payload
    ) external {
        require(msg.sender == address(home), "only home");
        _mint(address(this), amount);
        _approve(address(this), recipient, amount);
        IERC20SendAndCallReceiver(recipient).receiveTokens(
            sourceBlockchainID, originTransferrer, originSender, address(this), amount, payload
        );
        require(allowance(address(this), recipient) == 0, "recipient did not pull");
    }

    /// @notice Gerçek ERC20TokenRemote gibi: gönderen, token kontratının kendisine onay verir.
    function sendAndCall(SendAndCallInput calldata input, uint256 amount) external {
        _spendAllowance(msg.sender, address(this), amount);
        _burn(msg.sender, amount);
        outbound.push(Pending(msg.sender, input.recipientContract, amount, input.recipientPayload));
    }

    function pendingOut() external view returns (uint256) {
        return outbound.length - outHead;
    }

    function deliverOut() external {
        Pending memory p = outbound[outHead++];
        home.releaseAndCall(remoteChain, address(this), p.originSender, p.recipientContract, p.amount, p.payload);
    }

    function mintTo(address to, uint256 amount) external {
        require(msg.sender == address(home), "only home");
        _mint(to, amount);
    }

    /// @notice Testlerde firmalara L1 USDC.d bakiyesi vermek için. UYARI: köprü kilidini atlar,
    ///         "L1 arzı == C kilidi" değişmezini bozar; yalnızca köprüden bağımsız ledger testlerinde kullanın.
    function testMint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
