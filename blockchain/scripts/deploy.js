const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying contracts with account:", deployer.address);
  console.log("Network:", network.name);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Account balance:", ethers.formatEther(balance), "ETH");

  // Biaya arbitrase uji: 0.001 ETH (ramah untuk saldo faucet Sepolia)
  const arbitrationCost = ethers.parseEther("0.001");

  const MockArbitrator = await ethers.getContractFactory("MockArbitrator");
  const arbitrator = await MockArbitrator.deploy(arbitrationCost);
  await arbitrator.waitForDeployment();
  const arbitratorAddress = await arbitrator.getAddress();
  console.log("MockArbitrator deployed to:", arbitratorAddress);

  const MilestoneEscrow = await ethers.getContractFactory("MilestoneEscrow");
  const escrow = await MilestoneEscrow.deploy();
  await escrow.waitForDeployment();
  const escrowAddress = await escrow.getAddress();
  console.log("MilestoneEscrow deployed to:", escrowAddress);

  const output = {
    network: network.name,
    arbitratorOwner: deployer.address,
    arbitrationCostEth: "0.001",
    MockArbitrator: arbitratorAddress,
    MilestoneEscrow: escrowAddress,
    deployedAt: new Date().toISOString(),
  };

  const outPath = path.join(__dirname, "..", "deployed-addresses.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log("Saved addresses to:", outPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
