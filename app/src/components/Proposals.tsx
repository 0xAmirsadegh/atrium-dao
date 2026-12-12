import { useState } from "react";
import { useAccount } from "wagmi";
import { governor, SUPPORT } from "../contracts";
import { addressUrl, duration, fmt, shortAddress } from "../format";
import type { Action, Dao, Proposal } from "../useDao";
import { useProposals } from "../useDao";
import { useNow } from "../useNow";
import { useTx } from "../useTx";
import { useWrite } from "../useWrite";
import { TxStatus } from "./TxStatus";

const pct = (part: bigint, total: bigint) => (total > 0n ? Number((part * 10_000n) / total) / 100 : 0);

export function ProposalList({ dao, ready }: { dao: Dao; ready: boolean }) {
  const { proposals, count, loading } = useProposals();

  if (loading) return <p className="muted">Loading proposals…</p>;
  if (count === 0) {
    return (
      <div className="empty">
        <p>No proposals yet. Get a vote above and create the first one.</p>
      </div>
    );
  }
  return (
    <div className="proposal-list">
      {proposals.map((p) => (
        <ProposalCard key={p.id.toString()} p={p} dao={dao} ready={ready} />
      ))}
      {count > proposals.length && <p className="muted small">Showing the latest {proposals.length} of {count}.</p>}
    </div>
  );
}

function ActionLine({ a }: { a: Action }) {
  if (a.kind === "signal") return <li>Signal only: no on-chain action</li>;
  if (a.kind === "transfer") {
    return (
      <li>
        Send <strong>{fmt(a.amount, 0)} ATR</strong> from the treasury to{" "}
        {a.toLabel || (
          <a className="mono" href={addressUrl(a.to)} target="_blank" rel="noreferrer">
            {shortAddress(a.to)}
          </a>
        )}
      </li>
    );
  }
  return (
    <li>
      Call{" "}
      <a className="mono" href={addressUrl(a.target)} target="_blank" rel="noreferrer">
        {shortAddress(a.target)}
      </a>
    </li>
  );
}

function ProposalCard({ p, dao, ready }: { p: Proposal; dao: Dao; ready: boolean }) {
  const { address } = useAccount();
  const write = useWrite();
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const now = Math.floor(useNow(1000) / 1000);

  // The contract only changes state when read, so the UI derives timing from the clock too.
  let state = p.state;
  if (state === "Pending" && now > p.snapshot) state = "Active";
  const votingOver = now > p.deadline;
  const executable = state === "Queued" && p.eta > 0 && now >= p.eta;

  const turnout = p.forVotes + p.abstainVotes; // what counts toward quorum
  const total = p.forVotes + p.againstVotes + p.abstainVotes;
  const quorumMet = turnout >= dao.quorum;
  const scale = total > dao.quorum ? total : dao.quorum;

  const vote = (support: number) =>
    tx.run(() => write({ ...governor, functionName: "castVote", args: [p.id, support] }));
  const queue = () => tx.run(() => write({ ...governor, functionName: "queue", args: [p.id] }));
  const execute = () => tx.run(() => write({ ...governor, functionName: "execute", args: [p.id] }));

  let timing = "";
  if (state === "Pending") timing = `Voting opens in ${duration(p.snapshot - now)}`;
  else if (state === "Active" && !votingOver) timing = `Voting ends in ${duration(p.deadline - now)}`;
  else if (state === "Active" && votingOver) timing = "Vote closed, result updating…";
  else if (state === "Queued" && !executable) timing = `Executable in ${duration(p.eta - now)}`;
  else if (state === "Queued") timing = "Ready to execute";

  const mine = address && p.proposer.toLowerCase() === address.toLowerCase();
  const noPower = p.myPower !== undefined && p.myPower === 0n;

  return (
    <article className={`proposal state-${state.toLowerCase()}`}>
      <header className="proposal-head">
        <span className={`state-badge badge-${state.toLowerCase()}`}>{state}</span>
        {timing && <span className="timing mono">{timing}</span>}
      </header>

      <h3 className="proposal-title">{p.title}</h3>
      <p className="muted small">
        #{p.id.toString().slice(0, 6)}… by{" "}
        <a className="mono" href={addressUrl(p.proposer)} target="_blank" rel="noreferrer">
          {mine ? "you" : shortAddress(p.proposer)}
        </a>
      </p>

      <ul className="actions">
        {p.actions.map((a, i) => (
          <ActionLine key={i} a={a} />
        ))}
      </ul>

      {p.body && (
        <button type="button" className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Hide description" : "Read description"}
        </button>
      )}
      {open && <p className="proposal-body">{p.body}</p>}

      <div className="tally" aria-label="Vote tally">
        <div className="tally-bar">
          <div className="seg seg-for" style={{ width: `${pct(p.forVotes, scale)}%` }} />
          <div className="seg seg-against" style={{ width: `${pct(p.againstVotes, scale)}%` }} />
          <div className="seg seg-abstain" style={{ width: `${pct(p.abstainVotes, scale)}%` }} />
          <div className="quorum-mark" style={{ left: `${Math.min(100, pct(dao.quorum, scale))}%` }} />
        </div>
        <dl className="tally-legend">
          <div>
            <dt>For</dt>
            <dd>{fmt(p.forVotes, 0)}</dd>
          </div>
          <div>
            <dt>Against</dt>
            <dd>{fmt(p.againstVotes, 0)}</dd>
          </div>
          <div>
            <dt>Abstain</dt>
            <dd>{fmt(p.abstainVotes, 0)}</dd>
          </div>
          <div>
            <dt>Quorum</dt>
            <dd className={quorumMet ? "ok" : ""}>
              {quorumMet ? "✓ " : ""}
              {fmt(turnout, 0)} / {fmt(dao.quorum, 0)}
            </dd>
          </div>
        </dl>
      </div>

      {ready && state === "Active" && !votingOver && (
        <div className="vote-row">
          {p.hasVoted ? (
            <p className="muted small">You voted on this proposal.</p>
          ) : noPower ? (
            <p className="muted small">
              You had no voting power when this vote opened. Votes are counted from a snapshot, so tokens or
              delegations made later only count for future proposals.
            </p>
          ) : (
            <>
              <button className="btn btn-for btn-sm" onClick={() => vote(SUPPORT.for)} disabled={tx.busy}>
                For
              </button>
              <button className="btn btn-against btn-sm" onClick={() => vote(SUPPORT.against)} disabled={tx.busy}>
                Against
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => vote(SUPPORT.abstain)} disabled={tx.busy}>
                Abstain
              </button>
            </>
          )}
        </div>
      )}

      {ready && state === "Succeeded" && (
        <button className="btn btn-primary btn-sm" onClick={queue} disabled={tx.busy}>
          Queue in the timelock
        </button>
      )}
      {ready && state === "Queued" && (
        <button className="btn btn-primary btn-sm" onClick={execute} disabled={tx.busy || !executable}>
          {executable ? "Execute" : `Execute in ${duration(Math.max(0, p.eta - now))}`}
        </button>
      )}
      <TxStatus tx={tx} doneText="Done." />
    </article>
  );
}
