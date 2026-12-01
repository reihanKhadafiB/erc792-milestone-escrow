const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("MilestoneEscrow & ERC-792 MockArbitrator", function () {
  const ARBITRATION_COST = ethers.parseEther("0.01");
  const M1_AMOUNT = ethers.parseEther("1.0");
  const M2_AMOUNT = ethers.parseEther("2.0");
  const M3_AMOUNT = ethers.parseEther("3.0");
  const REVIEW_TIMEOUT = 3 * 24 * 60 * 60; // 3 hari
  const DEFENSE_TIMEOUT = 2 * 24 * 60 * 60; // 2 hari (sesuai konstanta kontrak)

  // Enum MilestoneStatus di MilestoneEscrow.sol
  const Status = {
    Created: 0n,
    Funded: 1n,
    Submitted: 2n,
    Completed: 3n,
    AutoReleased: 4n,
    Disputed: 5n,
    Resolved: 6n,
    Refunded: 7n,
  };

  async function deployFixture() {
    const [arbitratorOwner, client, freelancer, outsider] = await ethers.getSigners();

    const MockArbitrator = await ethers.getContractFactory("MockArbitrator", arbitratorOwner);
    const arbitrator = await MockArbitrator.deploy(ARBITRATION_COST);

    const MilestoneEscrow = await ethers.getContractFactory("MilestoneEscrow");
    const escrow = await MilestoneEscrow.deploy();

    const now = await time.latest();
    const milestonesInput = [
      {
        amount: M1_AMOUNT,
        criteriaCid: "bafybeicriteria1dummycid",
        deadline: now + 7 * 24 * 60 * 60,
        reviewTimeout: REVIEW_TIMEOUT,
      },
      {
        amount: M2_AMOUNT,
        criteriaCid: "bafybeicriteria2dummycid",
        deadline: now + 14 * 24 * 60 * 60,
        reviewTimeout: REVIEW_TIMEOUT,
      },
      {
        amount: M3_AMOUNT,
        criteriaCid: "bafybeicriteria3dummycid",
        deadline: now + 21 * 24 * 60 * 60,
        reviewTimeout: REVIEW_TIMEOUT,
      },
    ];

    await escrow
      .connect(client)
      .createProject(freelancer.address, await arbitrator.getAddress(), "0x", milestonesInput);

    return { arbitrator, escrow, arbitratorOwner, client, freelancer, outsider };
  }

  describe("1. Jalur Normal (Created -> Funded -> Submitted -> Completed)", function () {
    it("Client dapat mendanai milestone, freelancer submit, dan client menyetujui pencairan", async function () {
      const { escrow, client, freelancer } = await deployFixture();

      await expect(escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT }))
        .to.emit(escrow, "MilestoneFunded")
        .withArgs(0, 0, M1_AMOUNT);

      await expect(escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1"))
        .to.emit(escrow, "WorkSubmitted");

      await expect(escrow.connect(client).approveMilestone(0, 0))
        .to.changeEtherBalances([escrow, freelancer], [-M1_AMOUNT, M1_AMOUNT]);

      const m = await escrow.milestones(0, 0);
      expect(m.status).to.equal(Status.Completed);
    });
  });

  describe("2. Jalur Klien Pasif (Auto-Release Timelock)", function () {
    it("Menolak claimAfterTimeout sebelum masa review habis, dan berhasil setelah waktu habis", async function () {
      const { escrow, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");

      // Tepat pada batas reviewTimeout, klaim masih belum boleh dilakukan.
      const submitted = await escrow.milestones(0, 0);
      const reviewEndsAt = Number(submitted.submittedAt + submitted.reviewTimeout);
      await time.setNextBlockTimestamp(reviewEndsAt);
      await expect(escrow.connect(freelancer).claimAfterTimeout(0, 0)).to.be.revertedWith(
        "Review timeout not reached"
      );

      // Satu detik setelah batas, klaim diperbolehkan.
      await time.increase(1);

      await expect(escrow.connect(freelancer).claimAfterTimeout(0, 0))
        .to.changeEtherBalances([escrow, freelancer], [-M1_AMOUNT, M1_AMOUNT]);

      const m = await escrow.milestones(0, 0);
      expect(m.status).to.equal(Status.AutoReleased);
    });
  });

  describe("3. Skenario Kritis: Interaksi Dispute vs Timeout", function () {
    it("Pengajuan dispute menghentikan auto-release secara mutlak meski waktu review sudah terlewati", async function () {
      const { escrow, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");

      // Client mengajukan dispute sebelum timeout habis
      await expect(
        escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST })
      ).to.emit(escrow, "DisputeRaised");

      const m = await escrow.milestones(0, 0);
      expect(m.status).to.equal(Status.Disputed);

      // Majukan waktu jauh melewati reviewTimeout
      await time.increase(REVIEW_TIMEOUT + 100);

      // Freelancer mencoba claimAfterTimeout -> WAJIB GAGAL
      await expect(escrow.connect(freelancer).claimAfterTimeout(0, 0)).to.be.revertedWith(
        "Cannot auto-release unless Submitted"
      );
    });
  });

  describe("3a. Bukti Sengketa per Pihak", function () {
    it("Client dan freelancer dapat mengunci CID bukti masing-masing; pihak luar dan perubahan ulang ditolak", async function () {
      const { escrow, client, freelancer, outsider } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });

      await expect(
        escrow.connect(outsider).submitDisputeEvidence(0, 0, "bafyoutsider")
      ).to.be.revertedWith("Only dispute parties");

      await expect(escrow.connect(client).submitDisputeEvidence(0, 0, "bafyclientevidence"))
        .to.emit(escrow, "DisputeEvidenceSubmitted")
        .withArgs(0, 0, client.address, "bafyclientevidence");
      await escrow.connect(freelancer).submitDisputeEvidence(0, 0, "bafyfreelancerevidence");

      const evidence = await escrow.disputeEvidence(0, 0);
      expect(evidence.clientCid).to.equal("bafyclientevidence");
      expect(evidence.freelancerCid).to.equal("bafyfreelancerevidence");

      await expect(
        escrow.connect(client).submitDisputeEvidence(0, 0, "bafychanged")
      ).to.be.revertedWith("Client evidence already submitted");
    });
  });

  describe("4. Penyelesaian Sengketa ERC-792 (Client Win, Freelancer Win, Split, & Default)", function () {
    it("Ruling 1 (Client Menang): Client menerima 100% dana milestone + pengembalian deposit fee", async function () {
      const { arbitrator, escrow, arbitratorOwner, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      const mBefore = await escrow.milestones(0, 0);
      const expectedClientPayout = M1_AMOUNT + ARBITRATION_COST;

      await expect(arbitrator.connect(arbitratorOwner).giveRuling(mBefore.disputeId, 1))
        .to.changeEtherBalances([escrow, client, freelancer], [-expectedClientPayout, expectedClientPayout, 0]);

      const mAfter = await escrow.milestones(0, 0);
      expect(mAfter.status).to.equal(Status.Resolved);
    });

    it("Ruling 2 (Freelancer Menang): Freelancer menerima 100% dana milestone + pengembalian deposit fee", async function () {
      const { arbitrator, escrow, arbitratorOwner, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      const mBefore = await escrow.milestones(0, 0);
      const expectedFreelancerPayout = M1_AMOUNT + ARBITRATION_COST;

      await expect(arbitrator.connect(arbitratorOwner).giveRuling(mBefore.disputeId, 2))
        .to.changeEtherBalances(
          [escrow, client, freelancer],
          [-expectedFreelancerPayout, 0, expectedFreelancerPayout]
        );
    });

    it("Ruling 3 (Split 50:50): Dana milestone dan sisa deposit dibagi 50:50", async function () {
      const { arbitrator, escrow, arbitratorOwner, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      const mBefore = await escrow.milestones(0, 0);
      const halfTotal = (M1_AMOUNT + ARBITRATION_COST) / 2n;

      await expect(arbitrator.connect(arbitratorOwner).giveRuling(mBefore.disputeId, 3))
        .to.changeEtherBalances(
          [escrow, client, freelancer],
          [-(M1_AMOUNT + ARBITRATION_COST), halfTotal, halfTotal]
        );
    });

    it("Default Win: Jika freelancer tidak setor deposit pembelaan hingga tenggat, client menang otomatis", async function () {
      const { escrow, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });

      await time.increase(DEFENSE_TIMEOUT + 1);

      const expectedRefund = M1_AMOUNT + ARBITRATION_COST;
      await expect(escrow.connect(client).claimDisputeDefault(0, 0))
        .to.changeEtherBalances([escrow, client], [-expectedRefund, expectedRefund]);
    });
  });

  describe("5. Keamanan, Deadline Expired, Kontrol Akses, & Independensi Milestone", function () {
    it("Menolak alamat arbitrator yang bukan kontrak", async function () {
      const [client, freelancer, eoaArbitrator] = await ethers.getSigners();
      const Escrow = await ethers.getContractFactory("MilestoneEscrow");
      const escrow = await Escrow.deploy();
      const now = await time.latest();

      await expect(
        escrow.connect(client).createProject(
          freelancer.address,
          eoaArbitrator.address,
          "0x",
          [{
            amount: M1_AMOUNT,
            criteriaCid: "bafycriteria",
            deadline: now + 3600,
            reviewTimeout: REVIEW_TIMEOUT,
          }]
        )
      ).to.be.revertedWith("Invalid arbitrator contract");
    });

    it("Client dapat menarik dana jika freelancer melewati deadline tanpa submit hasil", async function () {
      const { escrow, client } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await time.increase(8 * 24 * 60 * 60); // melewati deadline 7 hari

      await expect(escrow.connect(client).reclaimExpiredMilestone(0, 0))
        .to.changeEtherBalances([escrow, client], [-M1_AMOUNT, M1_AMOUNT]);

      const m = await escrow.milestones(0, 0);
      expect(m.status).to.equal(Status.Refunded);
    });

    it("Menolak panggilan rule() langsung dari pihak luar selain kontrak Arbitrator", async function () {
      const { escrow, client, freelancer, outsider } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      await expect(escrow.connect(outsider).rule(0, 2)).to.be.revertedWith("Unknown dispute");
      await expect(escrow.connect(client).rule(0, 1)).to.be.revertedWith("Unknown dispute");
    });

    it("Sengketa pada Milestone 1 tidak memengaruhi Milestone 0 yang sudah Completed", async function () {
      const { escrow, client, freelancer } = await deployFixture();

      // Milestone 0 selesai normal
      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).approveMilestone(0, 0);

      // Milestone 1 masuk sengketa
      await escrow.connect(client).fundMilestone(0, 1, { value: M2_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 1, "bafybeipreview2");
      await escrow.connect(client).raiseDispute(0, 1, { value: ARBITRATION_COST });

      const m0 = await escrow.milestones(0, 0);
      const m1 = await escrow.milestones(0, 1);
      const m2 = await escrow.milestones(0, 2);

      expect(m0.status).to.equal(Status.Completed);
      expect(m1.status).to.equal(Status.Disputed);
      expect(m2.status).to.equal(Status.Created);
    });


    it("Menerima dispute tepat pada batas reviewTimeout", async function () {
      const { escrow, client, freelancer } = await deployFixture();
      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");

      const submitted = await escrow.milestones(0, 0);
      await time.setNextBlockTimestamp(Number(submitted.submittedAt + submitted.reviewTimeout));
      await expect(escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST }))
        .to.emit(escrow, "DisputeRaised");
    });

    it("Menolak dispute setelah milestone selesai", async function () {
      const { escrow, client, freelancer } = await deployFixture();
      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).approveMilestone(0, 0);

      await expect(
        escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST })
      ).to.be.revertedWith("Milestone not in Submitted state");
    });

    it("Menahan callback arbitrator reentrant agar dispute lama tidak dapat diselesaikan di tengah fundDisputeDefense", async function () {
      const { arbitrator, escrow, arbitratorOwner, client, freelancer } = await deployFixture();

      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      await escrow.connect(client).fundMilestone(0, 1, { value: M2_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 1, "bafybeipreview2");
      await escrow.connect(client).raiseDispute(0, 1, { value: ARBITRATION_COST });
      await arbitrator.connect(arbitratorOwner).configureRuleCallback(0, 1, true);

      await expect(
        escrow.connect(freelancer).fundDisputeDefense(0, 1, { value: ARBITRATION_COST })
      ).to.emit(arbitrator, "RuleCallbackAttempted").withArgs(0, false);

      expect(await arbitrator.callbackSucceeded()).to.equal(false);
      expect((await escrow.milestones(0, 0)).status).to.equal(Status.Disputed);
      expect((await escrow.milestones(0, 1)).status).to.equal(Status.Disputed);
    });

    it("Menolak callback rule kedua untuk dispute yang sudah diselesaikan", async function () {
      const { arbitrator, escrow, arbitratorOwner, client, freelancer } = await deployFixture();
      await escrow.connect(client).fundMilestone(0, 0, { value: M1_AMOUNT });
      await escrow.connect(freelancer).submitWork(0, 0, "bafybeipreview1");
      await escrow.connect(client).raiseDispute(0, 0, { value: ARBITRATION_COST });
      await escrow.connect(freelancer).fundDisputeDefense(0, 0, { value: ARBITRATION_COST });

      const m = await escrow.milestones(0, 0);
      await arbitrator.connect(arbitratorOwner).giveRuling(m.disputeId, 1);
      await expect(arbitrator.connect(arbitratorOwner).repeatRule(m.disputeId))
        .to.be.revertedWith("Not active dispute");
      expect((await escrow.milestones(0, 0)).status).to.equal(Status.Resolved);
    });
  });
});
