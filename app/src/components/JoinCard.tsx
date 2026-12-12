import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { token } from "../contracts";
import { duration, fmt } from "../format";
import type { Dao } from "../useDao";
import { useMember } from "../useDao";
import { useNow } from "../useNow";
import { useTx } from "../useTx";
import { useWrite } from "../useWrite";
import { AddTokenButton } from "./AddTokenButton";
import { WalletButton } from "./Header";
import { TxStatus } from "./TxStatus";

type Hash = `0x${string}`;

/** Two steps to a seat at the table: get ATR (gas included), then activate voting power. */
export function JoinCard({ dao, ready }: { dao: Dao; ready: boolean }) {
  const { address } = useAccount();
  const member = useMember();
  const queryClient = useQueryClient();
  const write = useWrite();
  const joinTx = useTx();
  const delegateTx = useTx();
  const now = Math.floor(useNow(1000) / 1000);
  const wait = member.nextFaucetAt - now;

  async function join() {
    await joinTx.run(async () => {
      const call = () =>
        fetch("/api/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address }),
        });
      let res: Response;
      try {
        res = await call();
      } catch {
        await new Promise((r) => setTimeout(r, 1500));
        try {
          res = await call();
        } catch {
          throw new Error("Couldn't reach the faucet service. Check your connection and try again.");
        }
      }
      const body = (await res.json().catch(() => ({}))) as { hash?: Hash; error?: string };
      if (!res.ok || !body.hash) {
        if (res.status === 429) setTimeout(() => queryClient.invalidateQueries(), 3000);
        throw new Error(body.error ?? `Faucet unavailable (${res.status}).`);
      }
      return body.hash;
    });
  }

  function activate() {
    if (!address) return;
    delegateTx.run(() => write({ ...token, functionName: "delegate", args: [address] }));
  }

  const hasTokens = member.balance > 0n;
  const canPropose = member.votes >= dao.threshold && dao.threshold > 0n;

  return (
    <article className="card join-card">
      <header className="card-head">
        <h3>Get a vote</h3>
        <p className="muted">
          Atrium is governed by ATR holders. Join with a brand-new wallet: we send you {fmt(dao.faucetAmount, 0)} ATR
          and a little test ETH for gas.
        </p>
      </header>

      {!ready ? (
        <div className="connect-box">
          <p className="muted">Connect any browser wallet to start.</p>
          <WalletButton />
        </div>
      ) : (
        <ol className="steps">
          <li className={hasTokens ? "step done" : "step"}>
            <span className="step-num" aria-hidden="true">
              {hasTokens ? "✓" : "1"}
            </span>
            <div className="step-body">
              <p className="step-title">Get {fmt(dao.faucetAmount, 0)} ATR</p>
              <p className="muted small">
                {hasTokens ? `You hold ${fmt(member.balance, 0)} ATR.` : "Free, once a day. Our relayer pays the fee."}
              </p>
              {!hasTokens || wait <= 0 ? (
                <button className="btn btn-primary btn-sm" onClick={join} disabled={joinTx.busy || wait > 0}>
                  {joinTx.busy ? "Sending…" : hasTokens ? "Get more ATR" : "Get ATR + gas"}
                </button>
              ) : (
                <p className="muted small">Next top-up in {duration(wait)}.</p>
              )}
              <TxStatus tx={joinTx} signingText="Sending ATR and gas…" doneText="ATR received." />
              {hasTokens && <AddTokenButton address={token.address} symbol="ATR" />}
            </div>
          </li>

          <li className={member.selfDelegated ? "step done" : "step"}>
            <span className="step-num" aria-hidden="true">
              {member.selfDelegated ? "✓" : "2"}
            </span>
            <div className="step-body">
              <p className="step-title">Activate your voting power</p>
              <p className="muted small">
                {member.selfDelegated
                  ? `${fmt(member.votes, 0)} votes, counted from now on.`
                  : "Tokens only vote once delegated. Delegate to yourself to vote directly."}
              </p>
              {!member.selfDelegated && (
                <button className="btn btn-primary btn-sm" onClick={activate} disabled={!hasTokens || delegateTx.busy}>
                  {delegateTx.busy ? "Activating…" : "Delegate to myself"}
                </button>
              )}
              <TxStatus tx={delegateTx} doneText="Voting power active." />
            </div>
          </li>

          <li className={canPropose ? "step done" : "step"}>
            <span className="step-num" aria-hidden="true">
              {canPropose ? "✓" : "3"}
            </span>
            <div className="step-body">
              <p className="step-title">Propose, vote and execute</p>
              <p className="muted small">
                {canPropose
                  ? "You can create proposals. Start one below."
                  : `Proposing needs ${fmt(dao.threshold, 0)} votes; voting needs any amount held before a proposal starts.`}
              </p>
            </div>
          </li>
        </ol>
      )}
    </article>
  );
}
