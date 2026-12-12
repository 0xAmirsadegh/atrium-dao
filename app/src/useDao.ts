import { useQuery } from "@tanstack/react-query";
import { decodeFunctionData, erc20Abi, type Hex } from "viem";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { ADDRESSES, DEPLOYED, STATES, airdrop, faucet, governor, timelock, token, type ProposalStateName } from "./contracts";

type Address = `0x${string}`;
const REFRESH = 8_000;

/** DAO-wide settings and balances. */
export function useDao() {
  const { data } = useReadContracts({
    contracts: [
      { ...token, functionName: "totalSupply" },
      { ...token, functionName: "balanceOf", args: [ADDRESSES.timelock] },
      { ...governor, functionName: "quorumNumerator" },
      { ...governor, functionName: "quorumDenominator" },
      { ...governor, functionName: "votingDelay" },
      { ...governor, functionName: "votingPeriod" },
      { ...governor, functionName: "proposalThreshold" },
      { ...governor, functionName: "proposalCount" },
      { ...timelock, functionName: "getMinDelay" },
      { ...token, functionName: "balanceOf", args: [ADDRESSES.faucet] },
      { ...faucet, functionName: "tokenAmount" },
    ],
    query: { enabled: DEPLOYED, refetchInterval: REFRESH },
  });
  const r = (i: number) => (data?.[i]?.result as bigint | undefined) ?? 0n;
  const supply = r(0);
  const numerator = r(2);
  const denominator = r(3) || 1n;
  return {
    loaded: data?.[0]?.status === "success",
    supply,
    treasury: r(1),
    quorum: (supply * numerator) / denominator,
    quorumPct: Number((numerator * 10_000n) / denominator) / 100,
    votingDelay: Number(r(4)),
    votingPeriod: Number(r(5)),
    threshold: r(6),
    proposalCount: Number(r(7)),
    timelockDelay: Number(r(8)),
    faucetBalance: r(9),
    faucetAmount: r(10),
  };
}

export type Dao = ReturnType<typeof useDao>;

/** The connected wallet's tokens, voting power and faucet status. */
export function useMember() {
  const { address } = useAccount();
  const args = address ? ([address] as const) : undefined;
  const { data } = useReadContracts({
    contracts: [
      { ...token, functionName: "balanceOf", args },
      { ...token, functionName: "getVotes", args },
      { ...token, functionName: "delegates", args },
      { ...faucet, functionName: "nextClaimAt", args },
      { ...airdrop, functionName: "claimed", args },
    ],
    query: { enabled: DEPLOYED && !!address, refetchInterval: REFRESH },
  });
  const delegate = data?.[2]?.result as Address | undefined;
  return {
    address,
    loaded: data?.[0]?.status === "success",
    balance: (data?.[0]?.result as bigint | undefined) ?? 0n,
    votes: (data?.[1]?.result as bigint | undefined) ?? 0n,
    delegate,
    selfDelegated: !!address && !!delegate && delegate.toLowerCase() === address.toLowerCase(),
    nextFaucetAt: Number((data?.[3]?.result as bigint | undefined) ?? 0n),
    airdropClaimed: (data?.[4]?.result as boolean | undefined) ?? false,
  };
}

export type Action =
  | { kind: "transfer"; to: Address; amount: bigint; toLabel: string }
  | { kind: "signal" }
  | { kind: "other"; target: Address };

export type Proposal = {
  id: bigint;
  title: string;
  body: string;
  state: ProposalStateName;
  proposer: Address;
  againstVotes: bigint;
  forVotes: bigint;
  abstainVotes: bigint;
  snapshot: number;
  deadline: number;
  eta: number;
  actions: Action[];
  hasVoted: boolean;
  /** The connected wallet's voting power at the snapshot; undefined until the snapshot has passed. */
  myPower?: bigint;
};

const LABELS: Record<string, string> = {
  [ADDRESSES.faucet.toLowerCase()]: "the visitor faucet",
  [ADDRESSES.timelock.toLowerCase()]: "the treasury",
};

function describeAction(target: Address, value: bigint, calldata: Hex): Action {
  if (target.toLowerCase() === ADDRESSES.timelock.toLowerCase() && (calldata === "0x" || calldata.length <= 2) && value === 0n) {
    return { kind: "signal" };
  }
  if (target.toLowerCase() === ADDRESSES.token.toLowerCase()) {
    try {
      const decoded = decodeFunctionData({ abi: erc20Abi, data: calldata });
      if (decoded.functionName === "transfer") {
        const [to, amount] = decoded.args as readonly [Address, bigint];
        return { kind: "transfer", to, amount, toLabel: LABELS[to.toLowerCase()] ?? "" };
      }
    } catch {
      /* fall through */
    }
  }
  return { kind: "other", target };
}

function splitDescription(text: string): { title: string; body: string } {
  const lines = text.split("\n");
  const title = (lines[0] ?? "").replace(/^#+\s*/, "").trim() || "Untitled proposal";
  return { title, body: lines.slice(1).join("\n").trim() };
}

/** The latest proposals, newest first, read straight from the governor (no indexer needed). */
export function useProposals(limit = 12) {
  const { address } = useAccount();
  const { data: countData } = useReadContract({
    ...governor,
    functionName: "proposalCount",
    query: { enabled: DEPLOYED, refetchInterval: REFRESH },
  });
  const count = Number(countData ?? 0n);
  const indexes = Array.from({ length: Math.min(limit, count) }, (_, i) => BigInt(count - 1 - i));

  const { data: details } = useReadContracts({
    contracts: indexes.map((i) => ({ ...governor, functionName: "proposalDetailsAt", args: [i] }) as const),
    query: { enabled: indexes.length > 0 },
  });
  const ids = (details ?? [])
    .map((d) => (d.result as readonly [bigint, readonly Address[], readonly bigint[], readonly Hex[], Hex] | undefined))
    .filter((d): d is readonly [bigint, readonly Address[], readonly bigint[], readonly Hex[], Hex] => !!d);

  const PER = 8;
  const { data: info, isLoading } = useReadContracts({
    contracts: ids.flatMap(([id]) => [
      { ...governor, functionName: "state", args: [id] },
      { ...governor, functionName: "proposalVotes", args: [id] },
      { ...governor, functionName: "proposalSnapshot", args: [id] },
      { ...governor, functionName: "proposalDeadline", args: [id] },
      { ...governor, functionName: "proposalEta", args: [id] },
      { ...governor, functionName: "proposalProposer", args: [id] },
      { ...governor, functionName: "descriptionOf", args: [id] },
      { ...governor, functionName: "hasVoted", args: [id, address ?? "0x0000000000000000000000000000000000000000"] },
    ]),
    query: { enabled: ids.length > 0, refetchInterval: REFRESH },
  });

  const now = Math.floor(Date.now() / 1000);
  const snapshots = ids.map((_, i) => Number((info?.[i * PER + 2]?.result as bigint | undefined) ?? 0n));
  // Past votes can only be read once the snapshot is in the past.
  const { data: powers } = useReadContracts({
    contracts: ids.map((_, i) => ({
      ...token,
      functionName: "getPastVotes",
      args: [address ?? "0x0000000000000000000000000000000000000000", BigInt(snapshots[i])],
    })),
    query: { enabled: !!address && ids.length > 0 && snapshots.some((s) => s > 0 && s < now), refetchInterval: REFRESH },
  });

  const proposals: Proposal[] = ids.map(([id, targets, values, calldatas], i) => {
    const get = (k: number) => info?.[i * PER + k]?.result;
    const votes = (get(1) as readonly [bigint, bigint, bigint] | undefined) ?? [0n, 0n, 0n];
    const { title, body } = splitDescription((get(6) as string | undefined) ?? "");
    const snapshot = snapshots[i];
    return {
      id,
      title,
      body,
      state: STATES[Number((get(0) as number | bigint | undefined) ?? 0)] ?? "Pending",
      proposer: ((get(5) as Address | undefined) ?? "0x0000000000000000000000000000000000000000") as Address,
      againstVotes: votes[0],
      forVotes: votes[1],
      abstainVotes: votes[2],
      snapshot,
      deadline: Number((get(3) as bigint | undefined) ?? 0n),
      eta: Number((get(4) as bigint | undefined) ?? 0n),
      actions: targets.map((t, k) => describeAction(t, values[k], calldatas[k])),
      hasVoted: (get(7) as boolean | undefined) ?? false,
      myPower: snapshot > 0 && snapshot < now ? ((powers?.[i]?.result as bigint | undefined) ?? undefined) : undefined,
    };
  });

  return { proposals, count, loading: count > 0 && isLoading };
}

export type AirdropEntry = { amount: string; proof: Hex[] };
export type AirdropFile = { root: Hex; total: string; count: number; claims: Record<string, AirdropEntry> };

/** The published airdrop list (amounts and proofs), served with the site. */
export function useAirdropList() {
  return useQuery({
    queryKey: ["atrium-airdrop-list"],
    staleTime: Infinity,
    meta: { static: true },
    queryFn: async () => {
      const res = await fetch("/airdrop.json");
      if (!res.ok) throw new Error("Airdrop list unavailable");
      return (await res.json()) as AirdropFile;
    },
  });
}

/** On-chain airdrop progress. */
export function useAirdropStats() {
  const { data } = useReadContracts({
    contracts: [
      { ...airdrop, functionName: "totalClaimed" },
      { ...airdrop, functionName: "claimCount" },
      { ...airdrop, functionName: "claimDeadline" },
      { ...airdrop, functionName: "merkleRoot" },
      { ...token, functionName: "balanceOf", args: [ADDRESSES.airdrop] },
    ],
    query: { enabled: DEPLOYED, refetchInterval: REFRESH },
  });
  return {
    totalClaimed: (data?.[0]?.result as bigint | undefined) ?? 0n,
    claimCount: Number((data?.[1]?.result as bigint | undefined) ?? 0n),
    deadline: Number((data?.[2]?.result as bigint | undefined) ?? 0n),
    root: data?.[3]?.result as Hex | undefined,
    remaining: (data?.[4]?.result as bigint | undefined) ?? 0n,
  };
}
