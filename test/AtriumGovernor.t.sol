// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AtriumToken} from "../src/AtriumToken.sol";
import {AtriumGovernor} from "../src/AtriumGovernor.sol";

contract AtriumGovernorTest is Test {
    AtriumToken internal token;
    TimelockController internal timelock;
    AtriumGovernor internal governor;

    address internal deployer = makeAddr("deployer");
    address internal alice = makeAddr("alice"); // 2,000 ATR
    address internal bob = makeAddr("bob"); // 1,000 ATR
    address internal carol = makeAddr("carol"); // 600 ATR
    address internal eve = makeAddr("eve"); // 100 ATR, below the proposal threshold
    address internal dave = makeAddr("dave"); // grant recipient, no tokens

    uint256 internal constant SUPPLY = 1_000_000 ether;
    uint256 internal constant TREASURY = 500_000 ether;
    uint48 internal constant VOTING_DELAY = 60;
    uint32 internal constant VOTING_PERIOD = 600;
    uint256 internal constant THRESHOLD = 500 ether;
    uint256 internal constant QUORUM_PER_MILLE = 1; // 0.1% of supply = 1,000 ATR
    uint256 internal constant TIMELOCK_DELAY = 120;

    uint8 internal constant AGAINST = 0;
    uint8 internal constant FOR = 1;
    uint8 internal constant ABSTAIN = 2;

    function setUp() public {
        vm.warp(1_700_000_000);

        vm.startPrank(deployer);
        token = new AtriumToken(deployer, SUPPLY);

        address[] memory none = new address[](0);
        address[] memory anyone = new address[](1); // address(0) = anyone may execute
        timelock = new TimelockController(TIMELOCK_DELAY, none, anyone, deployer);
        governor = new AtriumGovernor(token, timelock, VOTING_DELAY, VOTING_PERIOD, THRESHOLD, QUORUM_PER_MILLE);

        timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);

        token.transfer(address(timelock), TREASURY);
        token.transfer(alice, 2_000 ether);
        token.transfer(bob, 1_000 ether);
        token.transfer(carol, 600 ether);
        token.transfer(eve, 100 ether);
        vm.stopPrank();

        _selfDelegate(alice);
        _selfDelegate(bob);
        _selfDelegate(carol);
        _selfDelegate(eve);

        vm.warp(block.timestamp + 1); // delegations are now in the past
    }

    // ----------------------------------------------------------------------
    // Helpers
    // ----------------------------------------------------------------------

    function _selfDelegate(address account) internal {
        vm.prank(account);
        token.delegate(account);
    }

    function _grant(address recipient, uint256 amount)
        internal
        view
        returns (address[] memory targets, uint256[] memory values, bytes[] memory calldatas)
    {
        targets = new address[](1);
        values = new uint256[](1);
        calldatas = new bytes[](1);
        targets[0] = address(token);
        calldatas[0] = abi.encodeCall(IERC20.transfer, (recipient, amount));
    }

    function _propose(address proposer, address recipient, uint256 amount, string memory description)
        internal
        returns (uint256 id)
    {
        (address[] memory targets, uint256[] memory values, bytes[] memory calldatas) = _grant(recipient, amount);
        vm.prank(proposer);
        id = governor.propose(targets, values, calldatas, description);
    }

    function _vote(address voter, uint256 id, uint8 support) internal {
        vm.prank(voter);
        governor.castVote(id, support);
    }

    function _toActive(uint256 id) internal {
        vm.warp(governor.proposalSnapshot(id) + 1);
    }

    function _toEnd(uint256 id) internal {
        vm.warp(governor.proposalDeadline(id) + 1);
    }

    function _state(uint256 id) internal view returns (IGovernor.ProposalState) {
        return governor.state(id);
    }

    // ----------------------------------------------------------------------
    // Setup
    // ----------------------------------------------------------------------

    function test_Settings() public view {
        assertEq(governor.name(), "Atrium Governor");
        assertEq(governor.votingDelay(), VOTING_DELAY);
        assertEq(governor.votingPeriod(), VOTING_PERIOD);
        assertEq(governor.proposalThreshold(), THRESHOLD);
        assertEq(governor.quorumDenominator(), 1_000);
        assertEq(governor.quorum(block.timestamp - 1), 1_000 ether);
        assertEq(governor.CLOCK_MODE(), "mode=timestamp");
        assertEq(governor.clock(), block.timestamp);
        assertEq(governor.timelock(), address(timelock));
    }

    function test_TimelockRoles() public view {
        assertTrue(timelock.hasRole(timelock.PROPOSER_ROLE(), address(governor)));
        assertTrue(timelock.hasRole(timelock.CANCELLER_ROLE(), address(governor)));
        assertTrue(timelock.hasRole(timelock.EXECUTOR_ROLE(), address(0))); // anyone can execute
        assertFalse(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), deployer)); // no backdoor
        assertEq(token.balanceOf(address(timelock)), TREASURY);
    }

    // ----------------------------------------------------------------------
    // Full lifecycle
    // ----------------------------------------------------------------------

    function test_Lifecycle_GrantFromTreasury() public {
        uint256 id = _propose(alice, dave, 1_000 ether, "# Grant\n\nPay dave 1,000 ATR.");
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Pending));

        _toActive(id);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Active));
        _vote(alice, id, FOR);

        _toEnd(id);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Succeeded));

        governor.queue(id); // anyone can queue a passed proposal
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Queued));
        assertEq(governor.proposalEta(id), block.timestamp + TIMELOCK_DELAY);

        vm.expectRevert(); // the timelock delay hasn't passed
        governor.execute(id);

        vm.warp(block.timestamp + TIMELOCK_DELAY);
        governor.execute(id); // anyone can execute
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Executed));
        assertEq(token.balanceOf(dave), 1_000 ether);
        assertEq(token.balanceOf(address(timelock)), TREASURY - 1_000 ether);
    }

    function test_SignalProposal_ExecutesAsNoOp() public {
        address[] memory targets = new address[](1);
        uint256[] memory values = new uint256[](1);
        bytes[] memory calldatas = new bytes[](1);
        targets[0] = address(timelock);
        calldatas[0] = "";

        vm.prank(alice);
        uint256 id = governor.propose(targets, values, calldatas, "# Signal\n\nAdopt the community charter.");
        _toActive(id);
        _vote(alice, id, FOR);
        _toEnd(id);
        governor.queue(id);
        vm.warp(block.timestamp + TIMELOCK_DELAY);
        governor.execute(id);

        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Executed));
        assertEq(token.balanceOf(address(timelock)), TREASURY);
    }

    // ----------------------------------------------------------------------
    // Proposing
    // ----------------------------------------------------------------------

    function test_RevertWhen_BelowProposalThreshold() public {
        (address[] memory targets, uint256[] memory values, bytes[] memory calldatas) = _grant(eve, 1 ether);
        vm.prank(eve);
        vm.expectRevert(
            abi.encodeWithSelector(IGovernor.GovernorInsufficientProposerVotes.selector, eve, 100 ether, THRESHOLD)
        );
        governor.propose(targets, values, calldatas, "too small");
    }

    function test_ProposalsAreEnumerableWithText() public {
        string memory text = "# Grant\n\nFund the docs sprint.";
        uint256 id = _propose(alice, dave, 10 ether, text);

        assertEq(governor.proposalCount(), 1);
        (uint256 storedId,,,,) = governor.proposalDetailsAt(0);
        assertEq(storedId, id);
        assertEq(governor.descriptionOf(id), text);
        assertEq(governor.proposalProposer(id), alice);
    }

    function test_ProposerCanCancelWhilePending() public {
        uint256 id = _propose(alice, dave, 10 ether, "cancel me");
        vm.prank(alice);
        governor.cancel(id);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Canceled));
    }

    function test_RevertWhen_OthersCancel() public {
        uint256 id = _propose(alice, dave, 10 ether, "not yours");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyProposer.selector, bob));
        governor.cancel(id);
    }

    // ----------------------------------------------------------------------
    // Voting
    // ----------------------------------------------------------------------

    function test_DefeatedWithoutQuorum() public {
        uint256 id = _propose(carol, dave, 10 ether, "small turnout");
        _toActive(id);
        _vote(carol, id, FOR); // 600 < 1,000 quorum
        _toEnd(id);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Defeated));
    }

    function test_DefeatedWhenAgainstWins() public {
        uint256 id = _propose(bob, dave, 10 ether, "contested");
        _toActive(id);
        _vote(bob, id, FOR); // 1,000
        _vote(alice, id, AGAINST); // 2,000
        _toEnd(id);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Defeated));
    }

    function test_AbstainCountsTowardQuorum() public {
        uint256 id = _propose(carol, dave, 10 ether, "abstain helps quorum");
        _toActive(id);
        _vote(carol, id, FOR); // 600
        _vote(bob, id, ABSTAIN); // +1,000 toward quorum, not toward the result
        _toEnd(id);

        (uint256 against, uint256 forVotes, uint256 abstain) = governor.proposalVotes(id);
        assertEq(against, 0);
        assertEq(forVotes, 600 ether);
        assertEq(abstain, 1_000 ether);
        assertEq(uint8(_state(id)), uint8(IGovernor.ProposalState.Succeeded));
    }

    function test_VotesUseTheSnapshot() public {
        uint256 id = _propose(alice, dave, 10 ether, "snapshot");
        _toActive(id);

        // Tokens moved after the snapshot carry no weight for this proposal.
        address frank = makeAddr("frank");
        vm.prank(alice);
        token.transfer(frank, 2_000 ether);
        _selfDelegate(frank);

        _vote(frank, id, AGAINST);
        _vote(alice, id, FOR);
        (uint256 against, uint256 forVotes,) = governor.proposalVotes(id);
        assertEq(against, 0);
        assertEq(forVotes, 2_000 ether);
    }

    function test_RevertWhen_VotingTwice() public {
        uint256 id = _propose(alice, dave, 10 ether, "once");
        _toActive(id);
        _vote(alice, id, FOR);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorAlreadyCastVote.selector, alice));
        governor.castVote(id, AGAINST);
    }

    function test_RevertWhen_VotingBeforeStart() public {
        uint256 id = _propose(alice, dave, 10 ether, "too early");
        vm.prank(alice);
        vm.expectRevert();
        governor.castVote(id, FOR);
    }

    function test_RevertWhen_VotingAfterEnd() public {
        uint256 id = _propose(alice, dave, 10 ether, "too late");
        _toEnd(id);
        vm.prank(alice);
        vm.expectRevert();
        governor.castVote(id, FOR);
    }

    function test_RevertWhen_QueueingADefeatedProposal() public {
        uint256 id = _propose(alice, dave, 10 ether, "nobody voted");
        _toEnd(id);
        vm.expectRevert();
        governor.queue(id);
    }

    // ----------------------------------------------------------------------
    // Self-governance
    // ----------------------------------------------------------------------

    function test_RevertWhen_SettingsChangedDirectly() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, alice));
        governor.setVotingPeriod(1_200);
    }

    function test_GovernanceCanChangeItsOwnSettings() public {
        address[] memory targets = new address[](1);
        uint256[] memory values = new uint256[](1);
        bytes[] memory calldatas = new bytes[](1);
        targets[0] = address(governor);
        calldatas[0] = abi.encodeCall(governor.setVotingPeriod, (1_200));

        vm.prank(alice);
        uint256 id = governor.propose(targets, values, calldatas, "# Longer votes");
        _toActive(id);
        _vote(alice, id, FOR);
        _toEnd(id);
        governor.queue(id);
        vm.warp(block.timestamp + TIMELOCK_DELAY);
        governor.execute(id);

        assertEq(governor.votingPeriod(), 1_200);
    }

    function test_RevertWhen_TreasuryMovedWithoutAVote() public {
        vm.prank(deployer);
        vm.expectRevert();
        timelock.schedule(address(token), 0, abi.encodeCall(IERC20.transfer, (deployer, 1 ether)), 0, 0, 120);
    }

    // ----------------------------------------------------------------------
    // Fuzz
    // ----------------------------------------------------------------------

    function testFuzz_GrantPaysExactAmount(uint256 amount) public {
        amount = bound(amount, 1, TREASURY);
        uint256 id = _propose(alice, dave, amount, "fuzzed grant");
        _toActive(id);
        _vote(alice, id, FOR);
        _toEnd(id);
        governor.queue(id);
        vm.warp(block.timestamp + TIMELOCK_DELAY);
        governor.execute(id);

        assertEq(token.balanceOf(dave), amount);
        assertEq(token.balanceOf(address(timelock)) + amount, TREASURY);
    }
}
