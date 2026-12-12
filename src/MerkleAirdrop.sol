// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";

/// @title MerkleAirdrop
/// @notice Distributes a fixed allocation of tokens to a list of addresses committed as a single
///         Merkle root. Each address proves its own allocation when it claims.
/// @dev - Leaves follow OpenZeppelin's StandardMerkleTree: keccak256(bytes.concat(keccak256(abi.encode(account, amount)))).
///        The double hash prevents second-preimage attacks with inner nodes.
///      - Anyone may submit a claim, but tokens always go to the listed account, so relayers or
///        friends can pay the gas safely.
///      - `claimAndDelegate` also activates the claimer's voting power in the same transaction using
///        an EIP-712 delegation signature.
///      - After the deadline, anyone can return unclaimed tokens to the treasury. There is no owner:
///        root, deadline and treasury are fixed at deployment.
contract MerkleAirdrop {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    bytes32 public immutable merkleRoot;
    /// @notice Last timestamp at which claims are accepted.
    uint256 public immutable claimDeadline;
    /// @notice Receives unclaimed tokens after the deadline.
    address public immutable treasury;

    mapping(address account => bool) public claimed;
    uint256 public totalClaimed;
    uint256 public claimCount;

    event Claimed(address indexed account, uint256 amount);
    event Swept(address indexed treasury, uint256 amount);

    error ZeroAddress();
    error DeadlineInPast();
    error ClaimWindowClosed();
    error ClaimWindowOpen();
    error AlreadyClaimed();
    error InvalidProof();
    error NothingToSweep();

    constructor(IERC20 token_, bytes32 merkleRoot_, uint256 claimDeadline_, address treasury_) {
        if (address(token_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (claimDeadline_ <= block.timestamp) revert DeadlineInPast();
        token = token_;
        merkleRoot = merkleRoot_;
        claimDeadline = claimDeadline_;
        treasury = treasury_;
    }

    /// @notice Claim `amount` tokens for `account`, proven by `proof`.
    function claim(address account, uint256 amount, bytes32[] calldata proof) public {
        if (block.timestamp > claimDeadline) revert ClaimWindowClosed();
        if (claimed[account]) revert AlreadyClaimed();
        if (!isEligible(account, amount, proof)) revert InvalidProof();

        claimed[account] = true;
        totalClaimed += amount;
        ++claimCount;

        token.safeTransfer(account, amount);
        emit Claimed(account, amount);
    }

    /// @notice Claim and delegate voting power in one transaction.
    /// @dev The delegation signature is produced off-chain by `account` (EIP-712 "Delegation").
    ///      If someone front-runs the signature on the token directly, the delegation already
    ///      happened, so a failure here is ignored and the claim still succeeds.
    function claimAndDelegate(
        address account,
        uint256 amount,
        bytes32[] calldata proof,
        address delegatee,
        uint256 nonce,
        uint256 expiry,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        claim(account, amount, proof);
        try IVotes(address(token)).delegateBySig(delegatee, nonce, expiry, v, r, s) {} catch {}
    }

    /// @notice Send everything left after the deadline to the treasury. Anyone can call it.
    function sweep() external {
        if (block.timestamp <= claimDeadline) revert ClaimWindowOpen();
        uint256 balance = token.balanceOf(address(this));
        if (balance == 0) revert NothingToSweep();
        token.safeTransfer(treasury, balance);
        emit Swept(treasury, balance);
    }

    /// @notice Whether `proof` shows `account` is entitled to `amount`.
    function isEligible(address account, uint256 amount, bytes32[] calldata proof) public view returns (bool) {
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(account, amount))));
        return MerkleProof.verifyCalldata(proof, merkleRoot, leaf);
    }
}
