// SPDX-License-Identifier: MIT
pragma solidity 0.8.25;

/// @notice L1 (Ouroboros Net) ile C-Chain (OuroborosPool) arasındaki mesaj tipleri.
/// @dev Gizlilik: C-Chain'e hiçbir zaman fatura numarası, firma adresi veya kenar kimliği gitmez.
///      Yalnızca tuzlanmış taahhüt (commitment), tutar, vade ve risk sınıfı gider.
library OuroborosMessages {
    enum MsgType {
        REQUEST, // L1 -> C (ICM):  finansman talebi
        REJECT, //  C -> L1 (ICM):  talep reddedildi
        FUND, //    C -> L1 (ICTT sendAndCall payload): avans gönderildi
        REPAY, //   L1 -> C (ICTT sendAndCall payload): anapara + ücret geri ödendi
        DEFAULT //  L1 -> C (ICM):  temerrüt, havuz zararı yazar
    }

    function encodeRequest(bytes32 commitment, uint256 face, uint64 dueDate, uint8 riskTier)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encode(MsgType.REQUEST, abi.encode(commitment, face, dueDate, riskTier));
    }

    function encodeSimple(MsgType t, bytes32 commitment) internal pure returns (bytes memory) {
        return abi.encode(t, abi.encode(commitment));
    }

    function encodeFund(bytes32 commitment, uint256 advance, uint256 fee) internal pure returns (bytes memory) {
        return abi.encode(MsgType.FUND, abi.encode(commitment, advance, fee));
    }

    function decodeType(bytes memory message) internal pure returns (MsgType t, bytes memory body) {
        (t, body) = abi.decode(message, (MsgType, bytes));
    }
}
