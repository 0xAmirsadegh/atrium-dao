import { useState } from "react";
import { isAddress, parseSignature } from "viem";
import { useAccount, usePublicClient, useSignTypedData } from "wagmi";
import { ADDRESSES, airdrop, CHAIN_ID, token } from "../contracts";
import { date, fmt, shortAddress } from "../format";
import { useAirdropList, useAirdropStats, useMember } from "../useDao";
import { useTx } from "../useTx";
import { useWrite } from "../useWrite";
import { TxStatus } from "./TxStatus";

const DELEGATION_TYPES = {
  Delegation: [
    { name: "delegatee", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "expiry", type: "uint256" },
  ],
} as const;

export function AirdropCard({ ready }: { ready: boolean }) {
  const { address } = useAccount();
  const member = useMember();
  const list = useAirdropList();
  const stats = useAirdropStats();
  const client = usePublicClient();
  const { signTypedDataAsync } = useSignTypedData();
  const write = useWrite();
  const tx = useTx();
  const [lookup, setLookup] = useState("");
  const [showProof, setShowProof] = useState(false);

  const subject = (lookup.trim() && isAddress(lookup.trim()) ? lookup.trim() : address)?.toLowerCase();
  const entry = subject ? list.data?.claims[subject] : undefined;
  const isMe = !!address && subject === address.toLowerCase();
  const total = list.data ? BigInt(list.data.total) : 0n;
  const claimedPct = total > 0n ? Number((stats.totalClaimed * 10_000n) / total) / 100 : 0;
  const now = Math.floor(Date.now() / 1000);
  const open = stats.deadline === 0 || now <= stats.deadline;

  async function claim() {
    if (!address || !entry) return;
    await tx.run(async () => {
      // One signature (free) + one transaction: the airdrop claims and activates voting power together.
      const nonce = await client!.readContract({ ...token, functionName: "nonces", args: [address] });
      const expiry = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const signature = await signTypedDataAsync({
        domain: { name: "Atrium", version: "1", chainId: CHAIN_ID, verifyingContract: ADDRESSES.token },
        types: DELEGATION_TYPES,
        primaryType: "Delegation",
        message: { delegatee: address, nonce, expiry },
      });
      const { r, s, v, yParity } = parseSignature(signature);
      const vNum = v !== undefined ? Number(v) : yParity + 27;
      return write({
        ...airdrop,
        functionName: "claimAndDelegate",
        args: [address, BigInt(entry.amount), entry.proof, address, nonce, expiry, vNum, r, s],
      });
    });
  }

  return (
    <div className="airdrop-grid">
      <article className="card">
        <header className="card-head">
          <h3>Genesis airdrop</h3>
          <p className="muted">
            {list.data ? `${list.data.count} addresses` : "A list of addresses"} share {fmt(total, 0)} ATR. The whole
            list is committed on-chain as one 32-byte Merkle root; each wallet proves its own line when it claims.
          </p>
        </header>
        <div className="bar" role="img" aria-label={`${claimedPct}% claimed`}>
          <div style={{ width: `${Math.min(100, claimedPct)}%`, minWidth: stats.totalClaimed > 0n ? 6 : 0 }} />
        </div>
        <dl className="facts">
          <div>
            <dt>Claimed</dt>
            <dd>
              {fmt(stats.totalClaimed, 0)} ATR · {stats.claimCount} {stats.claimCount === 1 ? "wallet" : "wallets"}
            </dd>
          </div>
          <div>
            <dt>Claim by</dt>
            <dd>{stats.deadline ? date(stats.deadline) : "—"}</dd>
          </div>
          <div className="wide">
            <dt>Merkle root</dt>
            <dd className="mono small break">{stats.root ?? "—"}</dd>
          </div>
        </dl>
        <p className="muted small">
          After the deadline, anyone can send the unclaimed rest back to the treasury. No one, including the deployer,
          can change the list or take the tokens.
        </p>
      </article>

      <article className="card">
        <header className="card-head">
          <h3>Check a wallet</h3>
          <p className="muted">Your connected wallet by default, or paste any address.</p>
        </header>
        <label className="field">
          <span className="sr-only">Wallet address</span>
          <input
            className="text-input mono"
            placeholder={address ?? "0x…"}
            spellCheck={false}
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
          />
        </label>

        {!subject ? (
          <p className="muted">Connect a wallet or paste an address.</p>
        ) : list.isLoading ? (
          <p className="muted">Loading the list…</p>
        ) : !entry ? (
          <p className="result result-no">
            {isMe ? "Your wallet isn't" : `${shortAddress(subject)} isn't`} on the genesis list. You can still join
            governance with the faucet above.
          </p>
        ) : (
          <div className="result result-yes">
            <p className="result-amount">{fmt(BigInt(entry.amount), 0)} ATR</p>
            <p className="muted small">
              {isMe && member.airdropClaimed ? "Already claimed by this wallet." : "Eligible."} Proof: {entry.proof.length}{" "}
              hashes.{" "}
              <button type="button" className="link-btn inline" onClick={() => setShowProof(!showProof)}>
                {showProof ? "Hide" : "Show"}
              </button>
            </p>
            {showProof && (
              <ol className="proof mono">
                {entry.proof.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ol>
            )}
            {ready && isMe && !member.airdropClaimed && open && (
              <>
                <button className="btn btn-primary btn-block" onClick={claim} disabled={tx.busy}>
                  {tx.busy ? "Claiming…" : "Claim & activate votes"}
                </button>
                <p className="muted small">You'll sign a free delegation message, then confirm one transaction.</p>
              </>
            )}
            <TxStatus tx={tx} signingText="Sign the delegation, then confirm the claim…" doneText="Claimed, with voting power active." />
            {isMe && member.airdropClaimed && !tx.hash && (
              member.selfDelegated ? (
                <p className="tx tx-ok">Voting power active: {fmt(member.votes, 0)} votes, delegated to yourself.</p>
              ) : member.delegate && !/^0x0{40}$/.test(member.delegate) ? (
                <p className="tx tx-ok">Votes delegated to {shortAddress(member.delegate)}, who votes with them.</p>
              ) : (
                <p className="muted small">Votes not active yet: delegate in the Join card to start voting.</p>
              )
            )}
          </div>
        )}
      </article>
    </div>
  );
}
