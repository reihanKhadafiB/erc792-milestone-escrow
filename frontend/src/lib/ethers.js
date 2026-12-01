import { ethers } from "ethers";
import MilestoneEscrowArtifact from "./abi/MilestoneEscrow.json";
import MockArbitratorArtifact from "./abi/MockArbitrator.json";

export const DEFAULT_ARBITRATOR_ADDRESS =
  process.env.NEXT_PUBLIC_ARBITRATOR_ADDRESS || "0x5FbDB2315678afecb367f032d93F642f64180aa3";

export const DEFAULT_ESCROW_ADDRESS =
  process.env.NEXT_PUBLIC_ESCROW_ADDRESS || "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
export const EXPECTED_CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || "31337");

export const STATUS_LABELS = [
  "Created",
  "Funded",
  "Submitted",
  "Completed",
  "AutoReleased",
  "Disputed",
  "Resolved",
  "Refunded",
];

export const RULING_LABELS = {
  1: "1 - Client Menang (100% Refund + Deposit)",
  2: "2 - Freelancer Menang (100% Bayaran + Deposit)",
  3: "3 - Bagi Hasil 50:50 (+ Sisa Deposit 50:50)",
};

export async function assertExpectedChain(provider) {
  const network = await provider.getNetwork();
  const chainId = Number(network.chainId);
  if (chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(
      `Jaringan salah. dApp dikonfigurasi untuk chain ID ${EXPECTED_CHAIN_ID}, wallet saat ini ${chainId}.`
    );
  }
  return chainId;
}

export async function connectWallet() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("MetaMask tidak terdeteksi. Pastikan ekstensi MetaMask aktif di browser.");
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  const network = await provider.getNetwork();
  const chainId = await assertExpectedChain(provider);
  return {
    provider,
    signer,
    address,
    chainId,
    networkName: network.name,
  };
}

export function getEscrowContract(address, signerOrProvider) {
  return new ethers.Contract(address, MilestoneEscrowArtifact.abi, signerOrProvider);
}

export function getArbitratorContract(address, signerOrProvider) {
  return new ethers.Contract(address, MockArbitratorArtifact.abi, signerOrProvider);
}
