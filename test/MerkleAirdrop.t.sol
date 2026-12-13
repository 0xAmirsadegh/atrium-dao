// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AtriumToken} from "../src/AtriumToken.sol";
import {MerkleAirdrop} from "../src/MerkleAirdrop.sol";

contract MerkleAirdropTest is Test {
    AtriumToken internal token;
    MerkleAirdrop internal airdrop;

    address internal deployer = makeAddr("deployer");
    address internal treasury = makeAddr("treasury");
    address internal alice;
    uint256 internal aliceKey;
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant ALICE_AMOUNT = 2_500 ether;
    uint256 internal constant BOB_AMOUNT = 1_000 ether;
    uint256 internal constant CAROL_AMOUNT = 750 ether;
    uint256 internal constant DAVE_AMOUNT = 1_250 ether;
    uint256 internal constant TOTAL = ALICE_AMOUNT + BOB_AMOUNT + CAROL_AMOUNT + DAVE_AMOUNT;
    uint256 internal constant WINDOW = 90 days;

    bytes32 internal constant DELEGATION_TYPEHASH =
        keccak256("Delegation(address delegatee,uint256 nonce,uint256 expiry)");

    bytes32[4] internal leaves;
    bytes32 internal root;

    function setUp() public {
        vm.warp(1_700_000_000);
        (alice, aliceKey) = makeAddrAndKey("alice");

        // A four-leaf tree built the same way as OpenZeppelin's StandardMerkleTree.
        leaves[0] = _leaf(alice, ALICE_AMOUNT);
        leaves[1] = _leaf(bob, BOB_AMOUNT);
        leaves[2] = _leaf(carol, CAROL_AMOUNT);
        leaves[3] = _leaf(dave, DAVE_AMOUNT);
        root = _hashPair(_hashPair(leaves[0], leaves[1]), _hashPair(leaves[2], leaves[3]));

        vm.startPrank(deployer);
        token = new AtriumToken(deployer, 1_000_000 ether);
        airdrop = new MerkleAirdrop(token, root, block.timestamp + WINDOW, treasury);
        token.transfer(address(airdrop), TOTAL);
        vm.stopPrank();
    }

    // ----------------------------------------------------------------------
    // Helpers
    // ----------------------------------------------------------------------

    function _leaf(address account, uint256 amount) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(account, amount))));
    }

    function _hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function _proof(uint256 index) internal view returns (bytes32[] memory proof) {
        proof = new bytes32[](2);
        proof[0] = leaves[index ^ 1];
        proof[1] = index < 2 ? _hashPair(leaves[2], leaves[3]) : _hashPair(leaves[0], leaves[1]);
    }

    function _delegationSig(uint256 key, address delegatee, uint256 nonce, uint256 expiry)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 structHash = keccak256(abi.encode(DELEGATION_TYPEHASH, delegatee, nonce, expiry));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(key, digest);
    }

    // ----------------------------------------------------------------------
    // Deployment
    // ----------------------------------------------------------------------

    function test_Deployment() public view {
        assertEq(address(airdrop.token()), address(token));
        assertEq(airdrop.merkleRoot(), root);
        assertEq(airdrop.claimDeadline(), block.timestamp + WINDOW);
        assertEq(airdrop.treasury(), treasury);
        assertEq(token.balanceOf(address(airdrop)), TOTAL);
    }

    function test_RevertWhen_BadConstructorArgs() public {
        vm.expectRevert(MerkleAirdrop.DeadlineInPast.selector);
        new MerkleAirdrop(token, root, block.timestamp, treasury);

        vm.expectRevert(MerkleAirdrop.ZeroAddress.selector);
        new MerkleAirdrop(token, root, block.timestamp + 1, address(0));
    }

    // ----------------------------------------------------------------------
    // Claims
    // ----------------------------------------------------------------------

    function test_Claim() public {
        vm.prank(bob);
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));

        assertEq(token.balanceOf(bob), BOB_AMOUNT);
        assertTrue(airdrop.claimed(bob));
        assertEq(airdrop.totalClaimed(), BOB_AMOUNT);
        assertEq(airdrop.claimCount(), 1);
    }

    function test_AnyoneCanClaimOnBehalf() public {
        vm.prank(stranger); // e.g. a relayer paying the gas
        airdrop.claim(carol, CAROL_AMOUNT, _proof(2));

        assertEq(token.balanceOf(carol), CAROL_AMOUNT); // tokens always go to the listed account
        assertEq(token.balanceOf(stranger), 0);
    }

    function test_EveryListedAccountCanClaim() public {
        airdrop.claim(alice, ALICE_AMOUNT, _proof(0));
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
        airdrop.claim(carol, CAROL_AMOUNT, _proof(2));
        airdrop.claim(dave, DAVE_AMOUNT, _proof(3));

        assertEq(airdrop.totalClaimed(), TOTAL);
        assertEq(token.balanceOf(address(airdrop)), 0);
    }

    function test_RevertWhen_ClaimingTwice() public {
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
        vm.expectRevert(MerkleAirdrop.AlreadyClaimed.selector);
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
    }

    function test_RevertWhen_WrongAmount() public {
        vm.expectRevert(MerkleAirdrop.InvalidProof.selector);
        airdrop.claim(bob, BOB_AMOUNT + 1, _proof(1));
    }

    function test_RevertWhen_NotOnTheList() public {
        vm.expectRevert(MerkleAirdrop.InvalidProof.selector);
        airdrop.claim(stranger, BOB_AMOUNT, _proof(1));
    }

    function test_IsEligible() public view {
        assertTrue(airdrop.isEligible(dave, DAVE_AMOUNT, _proof(3)));
        assertFalse(airdrop.isEligible(dave, DAVE_AMOUNT, _proof(2)));
    }

    // ----------------------------------------------------------------------
    // Claim and delegate
    // ----------------------------------------------------------------------

    function test_ClaimAndDelegate_ActivatesVotingPower() public {
        uint256 expiry = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _delegationSig(aliceKey, alice, token.nonces(alice), expiry);

        vm.prank(stranger); // a relayer can submit it, so alice needs no gas at all
        airdrop.claimAndDelegate(alice, ALICE_AMOUNT, _proof(0), alice, 0, expiry, v, r, s);

        assertEq(token.balanceOf(alice), ALICE_AMOUNT);
        assertEq(token.delegates(alice), alice);
        assertEq(token.getVotes(alice), ALICE_AMOUNT);
    }

    function test_ClaimAndDelegate_ToSomeoneElse() public {
        uint256 expiry = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _delegationSig(aliceKey, bob, 0, expiry);

        airdrop.claimAndDelegate(alice, ALICE_AMOUNT, _proof(0), bob, 0, expiry, v, r, s);
        assertEq(token.getVotes(bob), ALICE_AMOUNT);
        assertEq(token.getVotes(alice), 0);
    }

    function test_ClaimAndDelegate_ClaimSurvivesAFrontRunSignature() public {
        uint256 expiry = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _delegationSig(aliceKey, alice, 0, expiry);

        // Someone submits alice's signature to the token first; the nonce is now used.
        token.delegateBySig(alice, 0, expiry, v, r, s);

        airdrop.claimAndDelegate(alice, ALICE_AMOUNT, _proof(0), alice, 0, expiry, v, r, s);
        assertEq(token.balanceOf(alice), ALICE_AMOUNT);
        assertEq(token.getVotes(alice), ALICE_AMOUNT);
    }

    function test_ClaimAndDelegate_ExpiredSignatureStillClaims() public {
        uint256 expiry = block.timestamp - 1;
        (uint8 v, bytes32 r, bytes32 s) = _delegationSig(aliceKey, alice, 0, expiry);

        airdrop.claimAndDelegate(alice, ALICE_AMOUNT, _proof(0), alice, 0, expiry, v, r, s);
        assertEq(token.balanceOf(alice), ALICE_AMOUNT);
        assertEq(token.delegates(alice), address(0)); // delegation skipped, claim kept
    }

    // ----------------------------------------------------------------------
    // Deadline and sweep
    // ----------------------------------------------------------------------

    function test_RevertWhen_ClaimingAfterDeadline() public {
        vm.warp(block.timestamp + WINDOW + 1);
        vm.expectRevert(MerkleAirdrop.ClaimWindowClosed.selector);
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
    }

    function test_ClaimOnTheDeadlineIsAllowed() public {
        vm.warp(airdrop.claimDeadline());
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
        assertEq(token.balanceOf(bob), BOB_AMOUNT);
    }

    function test_RevertWhen_SweepingEarly() public {
        vm.expectRevert(MerkleAirdrop.ClaimWindowOpen.selector);
        airdrop.sweep();
    }

    function test_SweepReturnsUnclaimedToTreasury() public {
        airdrop.claim(bob, BOB_AMOUNT, _proof(1));
        vm.warp(block.timestamp + WINDOW + 1);

        vm.prank(stranger); // anyone can trigger it; the destination is fixed
        airdrop.sweep();

        assertEq(token.balanceOf(treasury), TOTAL - BOB_AMOUNT);
        assertEq(token.balanceOf(address(airdrop)), 0);

        vm.expectRevert(MerkleAirdrop.NothingToSweep.selector);
        airdrop.sweep();
    }

    // ----------------------------------------------------------------------
    // Fuzz
    // ----------------------------------------------------------------------

    function testFuzz_OnlyTheExactAllocationVerifies(address account, uint256 amount) public view {
        vm.assume(!(account == bob && amount == BOB_AMOUNT));
        assertFalse(airdrop.isEligible(account, amount, _proof(1)));
    }
}
