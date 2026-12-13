# Atrium

**An on-chain DAO: a governance token, a Governor + Timelock that controls the treasury, and a Merkle airdrop with claim-and-delegate. Live dApp included: take a proposal from idea to execution in about 15 minutes with an empty wallet.**

![CI](https://github.com/0xAmirsadegh/atrium-dao/actions/workflows/test.yml/badge.svg)
![Solidity](https://img.shields.io/badge/Solidity-0.8.28-363636)
![License](https://img.shields.io/badge/license-MIT-green)

**Live demo: [atrium-dao.netlify.app](https://atrium-dao.netlify.app)**. Connect any browser wallet, get free ATR and gas (we pay the fee), then propose a treasury grant, vote on it, queue it and execute it.

> Demo project. Atrium is a fictional DAO deployed on Base Sepolia testnet for demonstration only. Not audited; do not use with real funds without an independent security review.

---

## What it does

| Contract | Purpose | Key features |
|---|---|---|
| [`AtriumToken`](src/AtriumToken.sol) | Governance token (ATR) | Fixed 1M supply, no mint, no owner · ERC20Votes delegation with timestamp checkpoints (ERC-6372) · ERC-2612 permit and EIP-712 delegation signatures |
| [`AtriumGovernor`](src/AtriumGovernor.sol) | Proposals and voting | OpenZeppelin Governor with settings, simple counting (For / Against / Abstain), snapshot voting, quorum as a fraction of supply, timelock control and on-chain proposal storage, including the full description text |
| `TimelockController` | Treasury and delay | Holds the treasury · only the Governor can schedule or cancel · anyone can execute once the delay passes · the deployer renounced its admin role |
| [`MerkleAirdrop`](src/MerkleAirdrop.sol) | Genesis distribution | One Merkle root for the whole list · OpenZeppelin StandardMerkleTree leaves · claim on someone's behalf · **claim + delegate in one transaction** via an EIP-712 signature · unclaimed tokens return to the treasury after the deadline, callable by anyone |
| [`AtriumFaucet`](src/AtriumFaucet.sol) | Onboarding for the demo | A backend relayer sends visitors 2,000 ATR plus a little gas, once a day per wallet, enforced on-chain |

## Proposal lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending: propose (≥ 500 votes)
    Pending --> Active: voting delay passes
    Active --> Defeated: quorum missed or Against wins
    Active --> Succeeded: quorum met and For wins
    Succeeded --> Queued: queue (anyone)
    Queued --> Executed: timelock delay passes, execute (anyone)
    Pending --> Canceled: proposer cancels
    Executed --> [*]
```

| Setting | Demo value | Typical production value |
|---|---|---|
| Voting delay | 1 minute | 1-2 days |
| Voting period | 10 minutes | 3-7 days |
| Timelock delay | 2 minutes | 2 days |
| Proposal threshold | 500 ATR | 0.1-1% of supply |
| Quorum | 0.1% of supply (For + Abstain) | 4% of supply |

Timings are shortened so visitors can finish a full cycle in one sitting. Only the deployment constants change; every value can later be updated by a passed proposal.

## Live demo dApp

The [`app/`](app) folder holds the front-end, deployed on Netlify.

- **Stack:** React, TypeScript, Vite, wagmi and viem. Browser wallets are discovered automatically through EIP-6963.
- **No indexer needed:** proposals, their text, states, tallies and the connected wallet's vote are read straight from the Governor (`GovernorStorage` + an on-chain description).
- **Full lifecycle in the browser:** get a vote, delegate, propose (treasury grant, faucet top-up or signal), vote For / Against / Abstain, queue and execute.
- **Claim and delegate from one signature:** the airdrop card asks the wallet for a free EIP-712 delegation signature, then claims and activates voting power in one transaction.
- **Honest snapshot UX:** if a wallet had no voting power when a vote opened, the dApp says so instead of letting it send a vote that counts zero.
- **Gasless onboarding:** a Netlify Function ([`app/netlify/functions/join.ts`](app/netlify/functions/join.ts)) relays `AtriumFaucet.claimFor`. The relayer key lives only in Netlify's environment variables.

## The airdrop list

`npm run airdrop` (in `app/`) builds the tree from [`airdrop/recipients.json`](airdrop/recipients.json) with OpenZeppelin's `@openzeppelin/merkle-tree`, then writes:

- `app/public/airdrop.json`: amounts and proofs that the dApp looks up for each wallet
- `airdrop/tree.json`: the full tree, so anyone can rebuild it and compare the root with the one on-chain

The list also includes 40 placeholder addresses derived from `keccak256("atrium-genesis-member-N")`. Nobody controls them, so their share stays unclaimed and shows the sweep back to the treasury after the deadline.

## Design decisions

- **Timelock holds the treasury, not the Governor.** Every action passes through a public waiting period, and the Governor can be upgraded by vote without moving funds.
- **No admin backdoor.** The deployer grants the Governor its roles, then renounces the timelock admin role. Only proposals can change settings or move tokens.
- **Snapshot voting.** Voting power is read at the proposal's snapshot, so tokens bought or borrowed mid-vote (flash loans included) can't change the result.
- **Timestamp clock.** Votes are checkpointed by time instead of block number, so governance delays mean the same thing on any chain.
- **Claims can be relayed safely.** Anyone may submit an airdrop claim, but tokens always go to the listed account. A front-run delegation signature can't block a claim.
- **No owner on the airdrop.** Root, deadline and treasury are fixed at deployment, and the sweep's destination can't be changed.

## Testing

```bash
forge test            # unit + fuzz tests
forge test --gas-report
```

66 tests, including:

- **Governor:** full lifecycle from proposal to treasury grant, signal proposals, threshold, quorum (with and without Abstain), Against majority, snapshot protection against tokens moved mid-vote, double voting, timing errors, cancel rules, self-governance (changing its own settings by vote), and proof that the treasury can't move without a vote
- **Airdrop:** valid and invalid proofs, claims on behalf, claim + delegate (including to a third party, with a front-run signature and with an expired signature), deadline edge, sweep
- **Token:** fixed supply, delegation, checkpointed past votes
- **Faucet:** cooldowns, relayer permissions, gas drip, re-entrancy
- **Fuzz:** any grant amount pays exactly that amount · only the exact allocation verifies

## Quick start

```bash
git clone https://github.com/0xAmirsadegh/atrium-dao.git
cd atrium-dao
forge install OpenZeppelin/openzeppelin-contracts@v5.1.0 foundry-rs/forge-std
forge build && forge test
```

## Deploy

```bash
cd app && npm install && npm run airdrop && cd ..   # prints MERKLE_ROOT and AIRDROP_TOTAL
cp .env.example .env && source .env
forge script script/Deploy.s.sol --rpc-url base_sepolia \
  --account deployer --sender <YOUR_ADDRESS> --broadcast --verify
```

## Deployments (Base Sepolia)

All contracts are verified on Basescan and Sourcify.

| Contract | Address |
|---|---|
| AtriumToken (ATR) | [`0xdB03A6078117bee60F44DAA369AF2EFbe9860466`](https://sepolia.basescan.org/address/0xdB03A6078117bee60F44DAA369AF2EFbe9860466#code) |
| TimelockController (treasury) | [`0xD2401BBC3768669a40Bb68B928D21463d68D203b`](https://sepolia.basescan.org/address/0xD2401BBC3768669a40Bb68B928D21463d68D203b#code) |
| AtriumGovernor | [`0x2462CaA5a6d9e0365d30e5cA38e2563134fd3168`](https://sepolia.basescan.org/address/0x2462CaA5a6d9e0365d30e5cA38e2563134fd3168#code) |
| MerkleAirdrop | [`0x319AA395403FfE1a5bC3031461204e46d7c023a5`](https://sepolia.basescan.org/address/0x319AA395403FfE1a5bC3031461204e46d7c023a5#code) |
| AtriumFaucet | [`0x9363b3f06f21637e3f6BFb4aD0C7B31A3aff9DB0`](https://sepolia.basescan.org/address/0x9363b3f06f21637e3f6BFb4aD0C7B31A3aff9DB0#code) |

Merkle root: `0xed0da69d71755aa29d7839742051d232ae807f49948b98f1cda2ad9d47b8e2ff` (44 accounts, 97,750 ATR). Claim window closes 90 days after deployment; anything unclaimed can then be swept to the treasury.

### Proposal #1 on-chain: from a new wallet to a treasury payout

A fresh wallet joined through the faucet, claimed its airdrop, passed a proposal and moved 1,000 ATR out of the treasury, in about 15 minutes:

| Step | Transaction |
|---|---|
| Claim airdrop + activate votes (one signature) | [`0x32199df2…69ec`](https://sepolia.basescan.org/tx/0x32199df25bd97e5f57138cb673c59e6e76febb76344f74ac1eb59b4ae8c669ec) |
| Propose "Fund community onboarding" | [`0xdafafe97…9e3b`](https://sepolia.basescan.org/tx/0xdafafe97b040672c52793f2c18a393a9db9487b1ed4836ac70921bfafaa09e3b) |
| Vote For (4,500 votes, quorum 1,000) | [`0x18f3cc26…b75e`](https://sepolia.basescan.org/tx/0x18f3cc26e07cc781aadc4a64ca67ef1b4c65021402d813d36992ef5c07dbb75e) |
| Queue in the timelock | [`0xf8d67ab9…4ecf`](https://sepolia.basescan.org/tx/0xf8d67ab97da72f4c313fcb5cde709c4c2360e2e35ca4591ef0a3fa4800434ecf) |
| Execute: 1,000 ATR from the timelock to the recipient | [`0x7ce63fd7…3f95`](https://sepolia.basescan.org/tx/0x7ce63fd73935b617ae24d25d5bd7fead237bfc1890d9c56af5b3be1ce5ae3f95) |

## Security notes

- Built on audited OpenZeppelin 5 governance modules (`Governor`, `GovernorTimelockControl`, `GovernorStorage`, `TimelockController`, `ERC20Votes`, `MerkleProof`).
- With the demo's low quorum and short delays, a large holder could pass proposals quickly. Production settings should use longer delays and a higher quorum.

## License

MIT
