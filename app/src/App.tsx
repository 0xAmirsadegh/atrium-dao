import { useAccount } from "wagmi";
import { ADDRESSES, CHAIN_ID, DEPLOYED, REPO_URL } from "./contracts";
import { addressUrl, fmt, shortAddress } from "./format";
import { useAirdropStats, useDao } from "./useDao";
import { Header } from "./components/Header";
import { JoinCard } from "./components/JoinCard";
import { NewProposal } from "./components/NewProposal";
import { ProposalList } from "./components/Proposals";
import { AirdropCard } from "./components/AirdropCard";

const FEATURES = [
  {
    title: "Votes from a snapshot",
    text: "Voting power is read at the moment a vote opens. Tokens bought or borrowed mid-vote can't swing the result.",
  },
  {
    title: "A public waiting period",
    text: "Passed proposals wait in a timelock before they run, so holders can see exactly what will happen and react.",
  },
  {
    title: "No admin keys",
    text: "The deployer gave up every role. Only a passed proposal can move the treasury or change the rules.",
  },
  {
    title: "Anyone can execute",
    text: "Once the delay is over, any wallet can queue or execute a passed proposal. No gatekeeper can stall it.",
  },
  {
    title: "Claim and vote in one go",
    text: "The airdrop claims tokens and activates voting power in the same transaction, from one free signature.",
  },
  {
    title: "Nothing hidden off-chain",
    text: "Proposals, their full text and every vote are stored on-chain and read straight from the contracts.",
  },
];

const CONTRACTS = [
  { name: "AtriumGovernor", address: ADDRESSES.governor, role: "Proposals, votes, quorum and settings" },
  { name: "TimelockController", address: ADDRESSES.timelock, role: "Holds the treasury, enforces the delay" },
  { name: "AtriumToken", address: ADDRESSES.token, role: "ATR governance token with delegation" },
  { name: "MerkleAirdrop", address: ADDRESSES.airdrop, role: "Genesis airdrop with claim-and-delegate" },
  { name: "AtriumFaucet", address: ADDRESSES.faucet, role: "Test ATR and gas for visitors" },
];

const minutes = (s: number) => `${Math.round(s / 60)} min`;

export default function App() {
  const { isConnected, chainId } = useAccount();
  const ready = isConnected && chainId === CHAIN_ID;
  const dao = useDao();
  const drop = useAirdropStats();

  return (
    <div className="page">
      <Header />

      <main>
        <section className="hero">
          <HeroArt />
          <p className="eyebrow">DAO governance · Live demo on Base Sepolia</p>
          <h1>
            A treasury,
            <br />
            governed by its holders.
          </h1>
          <p className="lead">
            Atrium is an on-chain DAO. ATR holders propose how the treasury is used, vote on it, and passed proposals
            execute after a public waiting period. No admin keys. Take a proposal from idea to execution in about 15
            minutes, with a brand-new wallet: we cover the gas.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="#join">
              Get a vote
            </a>
            <a className="btn btn-ghost" href={REPO_URL} target="_blank" rel="noreferrer">
              Source code
            </a>
          </div>
          <dl className="hero-stats">
            <div>
              <dt>Treasury</dt>
              <dd>
                {fmt(dao.treasury, 0)} <span>ATR</span>
              </dd>
            </div>
            <div>
              <dt>Proposals</dt>
              <dd>{dao.proposalCount}</dd>
            </div>
            <div>
              <dt>Quorum</dt>
              <dd>
                {fmt(dao.quorum, 0)} <span>votes</span>
              </dd>
            </div>
            <div>
              <dt>Timelock</dt>
              <dd>{dao.timelockDelay ? minutes(dao.timelockDelay) : "—"}</dd>
            </div>
          </dl>
        </section>

        {!DEPLOYED && <p className="notice">Contracts are being deployed. Check back soon.</p>}

        <section className="lifecycle" aria-label="How a proposal becomes action">
          <ol>
            <li>
              <span className="lc-step">Propose</span>
              <span className="lc-note">needs {fmt(dao.threshold, 0)} votes</span>
            </li>
            <li>
              <span className="lc-step">Vote</span>
              <span className="lc-note">
                opens after {dao.votingDelay ? minutes(dao.votingDelay) : "—"}, lasts{" "}
                {dao.votingPeriod ? minutes(dao.votingPeriod) : "—"}
              </span>
            </li>
            <li>
              <span className="lc-step">Queue</span>
              <span className="lc-note">if quorum is met and For wins</span>
            </li>
            <li>
              <span className="lc-step">Execute</span>
              <span className="lc-note">after a {dao.timelockDelay ? minutes(dao.timelockDelay) : "—"} timelock</span>
            </li>
          </ol>
          <p className="muted small">
            Timings are shortened for this demo. A production DAO typically uses days for each step; only the
            deployment settings change.
          </p>
        </section>

        <section className="section" id="join" aria-labelledby="join-title">
          <div className="section-head">
            <p className="eyebrow">Step 1</p>
            <h2 id="join-title">Join and propose</h2>
          </div>
          <div className="two-col">
            <JoinCard dao={dao} ready={ready} />
            {ready ? (
              <NewProposal dao={dao} />
            ) : (
              <article className="card muted-card">
                <h3>Create a proposal</h3>
                <p className="muted">
                  Connect a wallet and get a vote to propose a treasury grant, a faucet top-up or a simple signal.
                </p>
              </article>
            )}
          </div>
        </section>

        <section className="section" id="proposals" aria-labelledby="proposals-title">
          <div className="section-head">
            <p className="eyebrow">Step 2</p>
            <h2 id="proposals-title">Vote, queue, execute</h2>
            <p className="muted">
              Quorum is {dao.quorumPct}% of supply ({fmt(dao.quorum, 0)} ATR) counting For and Abstain. Anyone can queue
              or execute a proposal that passed.
            </p>
          </div>
          <ProposalList dao={dao} ready={ready} />
        </section>

        <section className="section" id="airdrop" aria-labelledby="airdrop-title">
          <div className="section-head">
            <p className="eyebrow">Distribution</p>
            <h2 id="airdrop-title">Merkle airdrop</h2>
          </div>
          <AirdropCard ready={ready} />
        </section>

        <section className="section" id="treasury" aria-labelledby="treasury-title">
          <div className="section-head">
            <p className="eyebrow">Where the tokens are</p>
            <h2 id="treasury-title">Treasury and supply</h2>
          </div>
          <dl className="supply-grid">
            <div>
              <dt>Treasury (timelock)</dt>
              <dd>{fmt(dao.treasury, 0)} ATR</dd>
              <p className="muted small">Moves only through a passed proposal.</p>
            </div>
            <div>
              <dt>Visitor faucet</dt>
              <dd>{fmt(dao.faucetBalance, 0)} ATR</dd>
              <p className="muted small">The DAO can top it up by vote.</p>
            </div>
            <div>
              <dt>Airdrop, unclaimed</dt>
              <dd>{fmt(drop.remaining, 0)} ATR</dd>
              <p className="muted small">Returns to the treasury after the deadline.</p>
            </div>
            <div>
              <dt>Total supply</dt>
              <dd>{fmt(dao.supply, 0)} ATR</dd>
              <p className="muted small">Fixed. The token has no mint function.</p>
            </div>
          </dl>
        </section>

        <section className="section" aria-labelledby="built-title">
          <div className="section-head">
            <p className="eyebrow">Enforced by the contracts</p>
            <h2 id="built-title">How it's built</h2>
          </div>
          <div className="feature-grid">
            {FEATURES.map((f) => (
              <div className="feature" key={f.title}>
                <h3>{f.title}</h3>
                <p className="muted">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section" aria-labelledby="contracts-title">
          <div className="section-head">
            <h2 id="contracts-title">Verified contracts</h2>
            <p className="muted">Built on audited OpenZeppelin governance modules. Tests run in CI on every commit.</p>
          </div>
          <ul className="contract-list">
            {CONTRACTS.map((c) => (
              <li key={c.name}>
                <div>
                  <p className="contract-name">{c.name}</p>
                  <p className="muted">{c.role}</p>
                </div>
                <a className="mono" href={`${addressUrl(c.address)}#code`} target="_blank" rel="noreferrer">
                  {shortAddress(c.address)} ↗
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="footer">
        <p>Demo project: Atrium and ATR have no value. Testnet only, not audited.</p>
        <p>
          Built by{" "}
          <a href="https://github.com/0xAmirsadegh" target="_blank" rel="noreferrer">
            0xAmirsadegh
          </a>
        </p>
      </footer>
    </div>
  );
}

/** Nested arches: the Atrium mark, drawn as a colonnade receding into the page. */
function HeroArt() {
  const widths = [380, 300, 224, 152, 84];
  return (
    <svg className="hero-art" viewBox="0 0 420 400" aria-hidden="true">
      {widths.map((w, i) => {
        const h = 0.95 * w + 20;
        const x0 = 210 - w / 2;
        const spring = 390 - h + w / 2;
        const inner = i === widths.length - 1;
        return (
          <path
            key={w}
            d={`M${x0} 390V${spring}A${w / 2} ${w / 2} 0 0 1 ${x0 + w} ${spring}V390`}
            fill={inner ? "var(--cobalt)" : "none"}
            stroke="var(--cobalt)"
            strokeWidth={2}
            opacity={[0.22, 0.38, 0.55, 0.75, 1][i]}
          />
        );
      })}
      <path d="M0 390H420" stroke="var(--ink)" strokeWidth={2} />
    </svg>
  );
}
