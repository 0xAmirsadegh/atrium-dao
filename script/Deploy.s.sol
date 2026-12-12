// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {AtriumToken} from "../src/AtriumToken.sol";
import {AtriumGovernor} from "../src/AtriumGovernor.sol";
import {MerkleAirdrop} from "../src/MerkleAirdrop.sol";
import {AtriumFaucet} from "../src/AtriumFaucet.sol";

/// @notice Deploys the Atrium DAO for the live demo.
/// @dev Required env: RELAYER_ADDRESS, MERKLE_ROOT and AIRDROP_TOTAL (both printed by `npm run airdrop`).
///      Optional env: FAUCET_ETH [0.1 ether].
///
///      Governance timings are shortened so a visitor can take a proposal from idea to execution in
///      about 15 minutes. A production DAO would use days (for example a 1-day delay, a 5-day vote
///      and a 2-day timelock); only the constants below change.
///
///      Supply: 1,000,000 ATR. Treasury (timelock) 500,000 · visitor faucet 300,000 ·
///      genesis airdrop AIRDROP_TOTAL · the rest stays with the deployer.
contract Deploy is Script {
    uint256 internal constant SUPPLY = 1_000_000 ether;
    uint256 internal constant TREASURY = 500_000 ether;
    uint256 internal constant FAUCET_TOKENS = 300_000 ether;

    uint48 internal constant VOTING_DELAY = 1 minutes;
    uint32 internal constant VOTING_PERIOD = 10 minutes;
    uint256 internal constant PROPOSAL_THRESHOLD = 500 ether;
    uint256 internal constant QUORUM_PER_MILLE = 1; // 0.1% of supply = 1,000 ATR
    uint256 internal constant TIMELOCK_DELAY = 2 minutes;
    uint256 internal constant CLAIM_WINDOW = 90 days;

    uint256 internal constant FAUCET_ATR_PER_CLAIM = 2_000 ether;
    uint256 internal constant FAUCET_GAS_DRIP = 0.0002 ether;

    AtriumToken public token;
    TimelockController public timelock;
    AtriumGovernor public governor;
    MerkleAirdrop public airdrop;
    AtriumFaucet public faucet;

    function run() external {
        address deployer = msg.sender;
        address relayer = vm.envAddress("RELAYER_ADDRESS");
        bytes32 merkleRoot = vm.envBytes32("MERKLE_ROOT");
        uint256 airdropTotal = vm.envUint("AIRDROP_TOTAL");
        uint256 faucetEth = vm.envOr("FAUCET_ETH", uint256(0.1 ether));
        require(TREASURY + FAUCET_TOKENS + airdropTotal <= SUPPLY, "allocations exceed supply");

        vm.startBroadcast();

        token = new AtriumToken(deployer, SUPPLY);
        _deployGovernance(deployer);

        airdrop = new MerkleAirdrop(token, merkleRoot, block.timestamp + CLAIM_WINDOW, address(timelock));
        faucet = new AtriumFaucet(token, FAUCET_ATR_PER_CLAIM, FAUCET_GAS_DRIP, 1 days, deployer);
        faucet.setRelayer(relayer, true);

        token.transfer(address(timelock), TREASURY);
        token.transfer(address(airdrop), airdropTotal);
        token.transfer(address(faucet), FAUCET_TOKENS);
        (bool funded,) = address(faucet).call{value: faucetEth}("");
        require(funded, "faucet funding failed");

        token.delegate(deployer);

        vm.stopBroadcast();

        console2.log("AtriumToken       :", address(token));
        console2.log("TimelockController:", address(timelock));
        console2.log("AtriumGovernor    :", address(governor));
        console2.log("MerkleAirdrop     :", address(airdrop));
        console2.log("AtriumFaucet      :", address(faucet));
    }

    /// @dev The timelock holds the treasury. Only the governor may schedule or cancel, anyone may
    ///      execute once the delay has passed, and the deployer gives up its admin role at the end.
    function _deployGovernance(address deployer) internal {
        address[] memory proposers = new address[](0);
        address[] memory executors = new address[](1); // address(0): anyone can execute
        timelock = new TimelockController(TIMELOCK_DELAY, proposers, executors, deployer);

        governor =
            new AtriumGovernor(token, timelock, VOTING_DELAY, VOTING_PERIOD, PROPOSAL_THRESHOLD, QUORUM_PER_MILLE);

        timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);
    }
}
