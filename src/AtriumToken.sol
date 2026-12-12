// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {Time} from "@openzeppelin/contracts/utils/types/Time.sol";

/// @title AtriumToken
/// @notice Governance token of the Atrium DAO (ATR). Holding ATR gives voting power once it is
///         delegated, to yourself or to someone you trust.
/// @dev - Fixed supply minted once at deployment; there is no mint function and no owner.
///      - Votes are checkpointed by timestamp (ERC-6372), so governance delays are set in seconds
///        and behave the same on every chain, whatever its block time.
///      - ERC-2612 permit and EIP-712 delegation signatures allow gasless approvals and delegation.
contract AtriumToken is ERC20, ERC20Permit, ERC20Votes {
    error ZeroAddress();

    constructor(address recipient, uint256 supply) ERC20("Atrium", "ATR") ERC20Permit("Atrium") {
        if (recipient == address(0)) revert ZeroAddress();
        _mint(recipient, supply);
    }

    /// @notice Votes are tracked by timestamp rather than block number.
    function clock() public view override returns (uint48) {
        return Time.timestamp();
    }

    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() public pure override returns (string memory) {
        return "mode=timestamp";
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
