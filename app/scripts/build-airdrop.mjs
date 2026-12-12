// Builds the genesis airdrop Merkle tree.
//
//   cd app && npm run airdrop
//
// Reads ../airdrop/recipients.json, adds 40 placeholder "community" addresses that nobody controls
// (their unclaimed tokens show the sweep back to the treasury), and writes:
//   - app/public/airdrop.json  amounts and proofs the dApp looks up for each wallet
//   - airdrop/tree.json        the full tree, so anyone can rebuild and check the root
// It prints the root and total to pass to the deploy script.
import { readFileSync, writeFileSync } from "node:fs";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { formatEther, getAddress, keccak256, parseEther, toHex } from "viem";

const repo = new URL("../../", import.meta.url);
const listed = JSON.parse(readFileSync(new URL("airdrop/recipients.json", repo), "utf8"));

const placeholders = Array.from({ length: 40 }, (_, i) => {
  const hash = keccak256(toHex(`atrium-genesis-member-${i + 1}`));
  return { address: `0x${hash.slice(-40)}`, amount: String(1000 + (parseInt(hash.slice(2, 6), 16) % 9) * 250) };
});

const seen = new Set();
const values = [...listed, ...placeholders].map(({ address, amount }) => {
  const account = getAddress(address);
  if (seen.has(account)) throw new Error(`Duplicate address in the airdrop list: ${account}`);
  seen.add(account);
  return [account, parseEther(String(amount)).toString()];
});

const tree = StandardMerkleTree.of(values, ["address", "uint256"]);
const claims = {};
for (const [i, [account, amount]] of tree.entries()) {
  claims[account.toLowerCase()] = { amount, proof: tree.getProof(i) };
}
const total = values.reduce((sum, [, amount]) => sum + BigInt(amount), 0n);

writeFileSync(
  new URL("app/public/airdrop.json", repo),
  JSON.stringify({ root: tree.root, total: total.toString(), count: values.length, claims }, null, 2),
);
writeFileSync(new URL("airdrop/tree.json", repo), JSON.stringify(tree.dump(), null, 2));

console.log(`Merkle root  ${tree.root}`);
console.log(`Accounts     ${values.length}`);
console.log(`Total        ${formatEther(total)} ATR`);
console.log(`\nexport MERKLE_ROOT=${tree.root} AIRDROP_TOTAL=${total}`);
