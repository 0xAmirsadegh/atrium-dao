// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AtriumToken} from "../src/AtriumToken.sol";

contract AtriumTokenTest is Test {
    AtriumToken internal token;

    address internal deployer = makeAddr("deployer");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant SUPPLY = 1_000_000 ether;

    function setUp() public {
        vm.warp(1_700_000_000);
        token = new AtriumToken(deployer, SUPPLY);
    }

    function test_Metadata() public view {
        assertEq(token.name(), "Atrium");
        assertEq(token.symbol(), "ATR");
        assertEq(token.decimals(), 18);
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.balanceOf(deployer), SUPPLY);
    }

    function test_RevertWhen_ZeroRecipient() public {
        vm.expectRevert(AtriumToken.ZeroAddress.selector);
        new AtriumToken(address(0), SUPPLY);
    }

    function test_TimestampClock() public view {
        assertEq(token.CLOCK_MODE(), "mode=timestamp");
        assertEq(token.clock(), block.timestamp);
    }

    function test_NoVotingPowerUntilDelegated() public {
        vm.prank(deployer);
        token.transfer(alice, 100 ether);
        assertEq(token.getVotes(alice), 0);

        vm.prank(alice);
        token.delegate(alice);
        assertEq(token.getVotes(alice), 100 ether);
    }

    function test_VotesFollowTransfers() public {
        vm.prank(deployer);
        token.transfer(alice, 100 ether);
        vm.prank(alice);
        token.delegate(bob);
        assertEq(token.getVotes(bob), 100 ether);

        vm.prank(alice);
        token.transfer(deployer, 40 ether);
        assertEq(token.getVotes(bob), 60 ether);
    }

    function test_PastVotesAreCheckpointed() public {
        vm.prank(deployer);
        token.transfer(alice, 100 ether);
        vm.prank(alice);
        token.delegate(alice);
        uint256 then = vm.getBlockTimestamp();

        vm.warp(then + 10);
        vm.prank(alice);
        token.transfer(bob, 100 ether);

        vm.warp(then + 20);
        assertEq(token.getPastVotes(alice, then), 100 ether);
        assertEq(token.getPastVotes(alice, then + 10), 0);
        assertEq(token.getPastTotalSupply(then), SUPPLY);
    }

    function testFuzz_SupplyNeverChanges(uint256 amount) public {
        amount = bound(amount, 0, SUPPLY);
        vm.prank(deployer);
        token.transfer(alice, amount);
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.balanceOf(alice) + token.balanceOf(deployer), SUPPLY);
    }
}
