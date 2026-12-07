# Milestone Escrow

**A milestone-based escrow dApp for digital services, built with Solidity and Ethereum.** It gives clients and freelancers a shared workflow for defining deliverables, securing funds in a smart contract, reviewing submitted work, and resolving disputes through an ERC-792 arbitrator interface.

> **Status:** Academic prototype. The included `MockArbitrator` is intended for deterministic testing and demonstrations; it is not a production arbitration service.

## Why this project?

Direct service transactions can leave either party exposed: clients may pay before work is delivered, while freelancers may finish work and wait indefinitely for approval. Milestone Escrow explores how programmable escrow can define the payment and review process in advance and keep an on-chain record of each state transition.

## Features

- Create projects with one or more milestones, each with an amount, criteria CID, work deadline, and review period.
- Lock milestone funds in the escrow contract before work begins.
- Submit work previews and IPFS content identifiers.
- Release funds when the client approves the submitted work.
- Allow the freelancer to claim funds after the review period expires, if no dispute was raised.
- Open disputes, record each party’s evidence CID, and process client, freelancer, or 50/50 rulings.
- Exercise ERC-792 dispute flows locally with a configurable `MockArbitrator`.
- Interact with the contracts through a Next.js frontend and MetaMask.

## Escrow lifecycle

```text
Create project → Fund milestone → Submit work → Review
                                            ├─ Approve → Release funds
                                            ├─ No response after timeout → Freelancer claims funds
                                            └─ Dispute → Evidence → Arbitrator ruling
```

Each milestone has an independent state. The timeout claim is permissionless to call on-chain, but funds do not move until someone submits that transaction.

## Repository layout

```text
blockchain/   Solidity contracts, Hardhat configuration, tests, and deployment scripts
frontend/     Next.js dApp
docs/         Gas reporter output and Slither analysis report
```

## Tech stack

- Solidity 0.8.24, Hardhat, OpenZeppelin Contracts
- Next.js, React, ethers.js v6
- IPFS Kubo HTTP API for local file uploads
- Ethereum Sepolia for public testnet deployment

## Requirements

- Node.js version supported by Hardhat and npm
- MetaMask or another EIP-1193 wallet
- IPFS Kubo, if you want to upload criteria, previews, or evidence from the UI

Install dependencies in both packages:

```bash
cd blockchain && npm install
cd ../frontend && npm install
```

## Run locally

Start a local Hardhat node in one terminal:

```bash
cd blockchain
npx hardhat node
```

In a second terminal, deploy the contracts to that node:

```bash
cd blockchain
npx hardhat run scripts/deploy.js --network localhost
```

The deployment script writes contract addresses to `blockchain/deployed-addresses.json`. For a local demo, the frontend defaults to the standard Hardhat chain ID (`31337`) and local contract addresses.

Copy the frontend environment template and start the dApp:

```bash
cd frontend
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), connect MetaMask to the configured network, and use the app to create or load a project. For file uploads, run Kubo with its HTTP API at `127.0.0.1:5001` and gateway at `127.0.0.1:8080`; configure browser CORS access for the local frontend.

## Tests and analysis

```bash
cd blockchain
npm test
npm run compile
```

The Hardhat suite covers milestone lifecycle paths, timeout boundaries, dispute handling, authorization, arbitrator rulings, and adversarial callback scenarios. Gas reporter output is stored in `docs/gas-report.txt`; static analysis results are in `docs/slither-report.txt`.

Slither reports a reentrancy pattern in `MilestoneEscrow.fundDisputeDefense()` because the dispute ID is returned by the external arbitrator call before it can be stored. The function uses OpenZeppelin’s `nonReentrant` guard, and tests exercise a cross-dispute callback attempt. This finding remains subject to manual review and is not treated as resolved by the tests alone.

## Deploy to Sepolia

Use a dedicated test wallet and test ETH only. Never use a wallet that holds real assets.

1. Create `blockchain/.env` from `blockchain/.env.example`:

   ```env
   SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
   PRIVATE_KEY=0xYOUR_TEST_WALLET_PRIVATE_KEY
   ```

2. Install blockchain dependencies if you have not already, then deploy:

   ```bash
   cd blockchain
   npm run deploy:sepolia
   ```

3. Copy the resulting addresses into `frontend/.env.local` and set the Sepolia chain ID:

   ```env
   NEXT_PUBLIC_CHAIN_ID=11155111
   NEXT_PUBLIC_ESCROW_ADDRESS=0xYOUR_MILESTONE_ESCROW_ADDRESS
   NEXT_PUBLIC_ARBITRATOR_ADDRESS=0xYOUR_MOCK_ARBITRATOR_ADDRESS
   ```

4. Restart the frontend and connect MetaMask to Sepolia.

The deployment script writes the network and deployed addresses to `blockchain/deployed-addresses.json`. The repository currently includes a Sepolia deployment record; verify its addresses and transaction history on a Sepolia block explorer before relying on it.

## Using the dApp

1. Connect the client wallet on the configured chain.
2. Enter the freelancer’s public address, milestone criteria, amount, work deadline, and review period.
3. Create the project and note its project ID.
4. Load the project and fund a milestone as the client.
5. Switch to the freelancer wallet and submit a preview CID.
6. The client can approve the work or raise a dispute. In a dispute, the parties can submit evidence CIDs; the freelancer can fund the defense step.
7. In the test setup, the `MockArbitrator` owner submits a ruling. If the client does not respond before the review period ends, the freelancer can call the timeout claim function.

## Environment variables

| Variable | File | Purpose |
|---|---|---|
| `SEPOLIA_RPC_URL` | `blockchain/.env` | Sepolia JSON-RPC endpoint |
| `PRIVATE_KEY` | `blockchain/.env` | Dedicated test wallet key used for deployment |
| `NEXT_PUBLIC_CHAIN_ID` | `frontend/.env.local` | `31337` for local Hardhat or `11155111` for Sepolia |
| `NEXT_PUBLIC_ESCROW_ADDRESS` | `frontend/.env.local` | Deployed `MilestoneEscrow` address |
| `NEXT_PUBLIC_ARBITRATOR_ADDRESS` | `frontend/.env.local` | Deployed `MockArbitrator` address |
| `NEXT_PUBLIC_IPFS_API` | `frontend/.env.local` | Local Kubo API endpoint |
| `NEXT_PUBLIC_IPFS_GATEWAY` | `frontend/.env.local` | Gateway used to open CIDs |

Keep private keys and seed phrases out of Git, browser code, screenshots, and chat. Both environment template files contain placeholders and are safe to copy for local setup.

## Security and scope

- `MockArbitrator` is a test harness, not a decentralized jury service.
- IPFS content addressing provides integrity, not confidentiality. Anyone with a CID may be able to retrieve the associated content; do not upload sensitive documents.
- The prototype does not encrypt deliverables or manage decryption keys.
- The Slither report contains findings that require manual review. The project has not undergone a formal security audit.
- Sepolia is a public test network. Test ETH has no intended real-world value.

## License

This project is licensed under the [MIT License](LICENSE). Copyright (c) 2026 Reihan Khadafi B. The Solidity contracts also declare `SPDX-License-Identifier: MIT`.
