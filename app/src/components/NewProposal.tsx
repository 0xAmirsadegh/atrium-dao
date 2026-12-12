import { useState } from "react";
import { encodeFunctionData, erc20Abi, isAddress, parseEther, type Hex } from "viem";
import { useAccount } from "wagmi";
import { ADDRESSES, governor } from "../contracts";
import { fmt } from "../format";
import type { Dao } from "../useDao";
import { useMember } from "../useDao";
import { useTx } from "../useTx";
import { useWrite } from "../useWrite";
import { TxStatus } from "./TxStatus";

type Kind = "grant" | "faucet" | "signal";

const KINDS: { id: Kind; label: string; hint: string }[] = [
  { id: "grant", label: "Treasury grant", hint: "Send ATR from the treasury to an address." },
  { id: "faucet", label: "Top up the faucet", hint: "Refill the visitor faucet from the treasury." },
  { id: "signal", label: "Signal", hint: "A recorded opinion with no on-chain action." },
];

function parseAmount(value: string): bigint {
  try {
    return value.trim() ? parseEther(value.trim()) : 0n;
  } catch {
    return 0n;
  }
}

export function NewProposal({ dao }: { dao: Dao }) {
  const { address } = useAccount();
  const member = useMember();
  const write = useWrite();
  const tx = useTx();

  const [kind, setKind] = useState<Kind>("grant");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("1000");

  const to = kind === "faucet" ? ADDRESSES.faucet : recipient.trim() || address || "";
  const value = parseAmount(amount);
  const needsAmount = kind !== "signal";

  let error = "";
  if (member.votes < dao.threshold) error = `You need ${fmt(dao.threshold, 0)} active votes to propose.`;
  else if (!title.trim()) error = "Give your proposal a title.";
  else if (kind === "grant" && !isAddress(to)) error = "Enter a valid recipient address.";
  else if (needsAmount && value === 0n) error = "Enter an amount.";
  else if (needsAmount && value > dao.treasury) error = "The treasury doesn't hold that much ATR.";

  function submit() {
    let target: `0x${string}` = ADDRESSES.timelock;
    let calldata: Hex = "0x";
    if (needsAmount) {
      target = ADDRESSES.token;
      calldata = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to as `0x${string}`, value] });
    }
    const description = `# ${title.trim()}\n\n${body.trim()}`;
    tx.run(() =>
      write({ ...governor, functionName: "propose", args: [[target], [0n], [calldata], description] }),
    );
  }

  return (
    <article className="card new-proposal">
      <header className="card-head">
        <h3>New proposal</h3>
        <p className="muted">
          Voting opens {Math.round(dao.votingDelay / 60)} min after you submit and lasts{" "}
          {Math.round(dao.votingPeriod / 60)} min.
        </p>
      </header>

      <fieldset className="kinds">
        <legend className="field-label">Type</legend>
        {KINDS.map((k) => (
          <label key={k.id} className={`kind${kind === k.id ? " kind-on" : ""}`}>
            <input type="radio" name="kind" value={k.id} checked={kind === k.id} onChange={() => setKind(k.id)} />
            <span className="kind-label">{k.label}</span>
            <span className="muted small">{k.hint}</span>
          </label>
        ))}
      </fieldset>

      <label className="field">
        <span className="field-label">Title</span>
        <input
          className="text-input"
          value={title}
          maxLength={90}
          placeholder={kind === "grant" ? "Fund the docs sprint" : kind === "faucet" ? "Refill the faucet" : "Adopt the community charter"}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>

      {kind === "grant" && (
        <label className="field">
          <span className="field-label">Recipient</span>
          <input
            className="text-input mono"
            value={recipient}
            placeholder={address ?? "0x…"}
            spellCheck={false}
            onChange={(e) => setRecipient(e.target.value)}
          />
          <span className="muted small">Leave empty to send it to yourself.</span>
        </label>
      )}

      {needsAmount && (
        <label className="field">
          <span className="field-label">
            Amount <span className="muted">Treasury: {fmt(dao.treasury, 0)} ATR</span>
          </span>
          <div className="input-row">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
            <span className="unit">ATR</span>
          </div>
        </label>
      )}

      <label className="field">
        <span className="field-label">Why (optional)</span>
        <textarea className="text-area" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>

      {error && member.loaded && <p className="field-error">{error}</p>}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={!!error || tx.busy}>
        {tx.busy ? "Submitting…" : "Submit proposal"}
      </button>
      <TxStatus tx={tx} doneText="Proposal created. It appears in the list in a few seconds." />
    </article>
  );
}
