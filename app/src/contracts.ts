import { parseAbi } from "viem";

export const CHAIN_ID = 84532; // Base Sepolia
export const EXPLORER = "https://sepolia.basescan.org";
export const REPO_URL = "https://github.com/0xAmirsadegh/atrium-dao";

const ZERO = "0x0000000000000000000000000000000000000000";

type Address = `0x${string}`;

/** Base Sepolia deployment (see the README's Deployments table). */
export const ADDRESSES: Record<"token" | "timelock" | "governor" | "airdrop" | "faucet", Address> = {
  token: "0xdB03A6078117bee60F44DAA369AF2EFbe9860466",
  timelock: "0xD2401BBC3768669a40Bb68B928D21463d68D203b",
  governor: "0x2462CaA5a6d9e0365d30e5cA38e2563134fd3168",
  airdrop: "0x319AA395403FfE1a5bC3031461204e46d7c023a5",
  faucet: "0x9363b3f06f21637e3f6BFb4aD0C7B31A3aff9DB0",
};

export const DEPLOYED = ADDRESSES.governor !== ZERO;

export const tokenAbi = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function getVotes(address account) view returns (uint256)",
  "function getPastVotes(address account, uint256 timepoint) view returns (uint256)",
  "function delegates(address account) view returns (address)",
  "function nonces(address owner) view returns (uint256)",
  "function delegate(address delegatee)",
]);

export const governorAbi = parseAbi([
  "function proposalCount() view returns (uint256)",
  "function proposalDetailsAt(uint256 index) view returns (uint256 proposalId, address[] targets, uint256[] values, bytes[] calldatas, bytes32 descriptionHash)",
  "function state(uint256 proposalId) view returns (uint8)",
  "function proposalVotes(uint256 proposalId) view returns (uint256 againstVotes, uint256 forVotes, uint256 abstainVotes)",
  "function proposalSnapshot(uint256 proposalId) view returns (uint256)",
  "function proposalDeadline(uint256 proposalId) view returns (uint256)",
  "function proposalEta(uint256 proposalId) view returns (uint256)",
  "function proposalProposer(uint256 proposalId) view returns (address)",
  "function descriptionOf(uint256 proposalId) view returns (string)",
  "function hasVoted(uint256 proposalId, address account) view returns (bool)",
  "function quorumNumerator() view returns (uint256)",
  "function quorumDenominator() view returns (uint256)",
  "function votingDelay() view returns (uint256)",
  "function votingPeriod() view returns (uint256)",
  "function proposalThreshold() view returns (uint256)",
  "function propose(address[] targets, uint256[] values, bytes[] calldatas, string description) returns (uint256)",
  "function castVote(uint256 proposalId, uint8 support) returns (uint256)",
  "function queue(uint256 proposalId) returns (uint256)",
  "function execute(uint256 proposalId) payable returns (uint256)",
]);

export const timelockAbi = parseAbi(["function getMinDelay() view returns (uint256)"]);

export const airdropAbi = parseAbi([
  "function claimed(address account) view returns (bool)",
  "function totalClaimed() view returns (uint256)",
  "function claimCount() view returns (uint256)",
  "function claimDeadline() view returns (uint256)",
  "function merkleRoot() view returns (bytes32)",
  "function claim(address account, uint256 amount, bytes32[] proof)",
  "function claimAndDelegate(address account, uint256 amount, bytes32[] proof, address delegatee, uint256 nonce, uint256 expiry, uint8 v, bytes32 r, bytes32 s)",
]);

export const faucetAbi = parseAbi([
  "function tokenAmount() view returns (uint256)",
  "function ethAmount() view returns (uint256)",
  "function nextClaimAt(address account) view returns (uint256)",
  "function claimFor(address recipient)",
]);

export const token = { address: ADDRESSES.token, abi: tokenAbi } as const;
export const governor = { address: ADDRESSES.governor, abi: governorAbi } as const;
export const timelock = { address: ADDRESSES.timelock, abi: timelockAbi } as const;
export const airdrop = { address: ADDRESSES.airdrop, abi: airdropAbi } as const;
export const faucet = { address: ADDRESSES.faucet, abi: faucetAbi } as const;

/** IGovernor.ProposalState, in order. */
export const STATES = ["Pending", "Active", "Canceled", "Defeated", "Succeeded", "Queued", "Expired", "Executed"] as const;
export type ProposalStateName = (typeof STATES)[number];

export const SUPPORT = { against: 0, for: 1, abstain: 2 } as const;
