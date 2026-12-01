// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/IArbitrator.sol";
import "./interfaces/IArbitrable.sol";

/**
 * @title MilestoneEscrow
 * @notice Smart contract escrow jasa freelance berbasis milestone dengan
 *         auto-release timelock dan standar arbitrase ERC-792.
 */
contract MilestoneEscrow is IArbitrable, ReentrancyGuard {
    uint256 public constant NUM_RULING_CHOICES = 3; // 1 = Client, 2 = Freelancer, 3 = Split 50:50
    uint256 public constant DEFENSE_TIMEOUT = 2 days;

    enum MilestoneStatus {
        Created,
        Funded,
        Submitted,
        Completed,
        AutoReleased,
        Disputed,
        Resolved,
        Refunded
    }

    struct Milestone {
        uint256 amount;
        string criteriaCid;
        string previewCid;
        uint256 deadline;
        uint256 reviewTimeout;
        uint256 submittedAt;
        uint256 defenseDeadline;
        uint256 clientFee;
        uint256 freelancerFee;
        uint256 arbitratorFeePaid;
        uint256 disputeId;
        bool disputeCreated;
        MilestoneStatus status;
    }

    struct MilestoneInput {
        uint256 amount;
        string criteriaCid;
        uint256 deadline;
        uint256 reviewTimeout;
    }

    struct Project {
        address client;
        address freelancer;
        IArbitrator arbitrator;
        bytes extraData;
        uint256 milestoneCount;
    }

    struct DisputeRef {
        uint256 projectId;
        uint256 milestoneId;
        bool exists;
    }

    struct DisputeEvidence {
        string clientCid;
        string freelancerCid;
    }

    uint256 public nextProjectId;
    mapping(uint256 => Project) public projects;
    mapping(uint256 => mapping(uint256 => Milestone)) public milestones;
    mapping(uint256 => mapping(uint256 => DisputeEvidence)) public disputeEvidence;
    mapping(address => mapping(uint256 => DisputeRef)) public disputeToMilestone;

    event ProjectCreated(
        uint256 indexed projectId,
        address indexed client,
        address indexed freelancer,
        address arbitrator,
        uint256 milestoneCount
    );
    event MilestoneFunded(uint256 indexed projectId, uint256 indexed milestoneId, uint256 amount);
    event WorkSubmitted(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        string previewCid,
        uint256 submittedAt
    );
    event MilestoneCompleted(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 amount
    );
    event MilestoneAutoReleased(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 amount
    );
    event MilestoneRefunded(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 amount
    );
    event DisputeRaised(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 clientFee,
        uint256 defenseDeadline
    );
    event DisputeEvidenceSubmitted(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        address indexed submitter,
        string evidenceCid
    );
    event DisputeDefenseFunded(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 disputeId,
        uint256 freelancerFee
    );
    event MilestoneResolved(
        uint256 indexed projectId,
        uint256 indexed milestoneId,
        uint256 ruling,
        uint256 clientPayout,
        uint256 freelancerPayout
    );

    /**
     * @notice Membuat proyek baru dan mengunci spesifikasi seluruh milestone sejak awal.
     */
    function createProject(
        address _freelancer,
        IArbitrator _arbitrator,
        bytes calldata _extraData,
        MilestoneInput[] calldata _milestones
    ) external returns (uint256 projectId) {
        require(_freelancer != address(0) && _freelancer != msg.sender, "Invalid freelancer");
        require(
            address(_arbitrator) != address(0) && address(_arbitrator).code.length > 0,
            "Invalid arbitrator contract"
        );
        require(_milestones.length > 0, "At least one milestone required");

        projectId = nextProjectId++;
        projects[projectId] = Project({
            client: msg.sender,
            freelancer: _freelancer,
            arbitrator: _arbitrator,
            extraData: _extraData,
            milestoneCount: _milestones.length
        });

        for (uint256 i = 0; i < _milestones.length; i++) {
            MilestoneInput calldata input = _milestones[i];
            require(input.amount > 0, "Milestone amount must be > 0");
            require(bytes(input.criteriaCid).length > 0, "Criteria CID required");
            require(input.deadline > block.timestamp, "Deadline must be in future");
            require(input.reviewTimeout > 0, "Review timeout must be > 0");

            Milestone storage m = milestones[projectId][i];
            m.amount = input.amount;
            m.criteriaCid = input.criteriaCid;
            m.deadline = input.deadline;
            m.reviewTimeout = input.reviewTimeout;
            m.status = MilestoneStatus.Created;
        }

        emit ProjectCreated(
            projectId,
            msg.sender,
            _freelancer,
            address(_arbitrator),
            _milestones.length
        );
    }

    /**
     * @notice Client menyetor dana escrow untuk satu milestone tertentu.
     */
    function fundMilestone(uint256 _projectId, uint256 _milestoneId) external payable {
        Project storage p = projects[_projectId];
        require(msg.sender == p.client, "Only client");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Created, "Milestone not in Created state");
        require(msg.value == m.amount, "Incorrect funding amount");

        m.status = MilestoneStatus.Funded;
        emit MilestoneFunded(_projectId, _milestoneId, msg.value);
    }

    /**
     * @notice Client menarik kembali dana jika freelancer melewati deadline tanpa submit hasil.
     */
    function reclaimExpiredMilestone(uint256 _projectId, uint256 _milestoneId)
        external
        nonReentrant
    {
        Project storage p = projects[_projectId];
        require(msg.sender == p.client, "Only client");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Funded, "Milestone not in Funded state");
        require(block.timestamp > m.deadline, "Deadline not yet passed");

        m.status = MilestoneStatus.Refunded;
        _safeTransfer(p.client, m.amount);
        emit MilestoneRefunded(_projectId, _milestoneId, m.amount);
    }

    /**
     * @notice Freelancer mengunggah CID preview hasil kerja ke IPFS sebelum deadline.
     */
    function submitWork(
        uint256 _projectId,
        uint256 _milestoneId,
        string calldata _previewCid
    ) external {
        Project storage p = projects[_projectId];
        require(msg.sender == p.freelancer, "Only freelancer");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Funded, "Milestone not in Funded state");
        require(block.timestamp <= m.deadline, "Submission deadline passed");
        require(bytes(_previewCid).length > 0, "Preview CID required");

        m.previewCid = _previewCid;
        m.submittedAt = block.timestamp;
        m.status = MilestoneStatus.Submitted;

        emit WorkSubmitted(_projectId, _milestoneId, _previewCid, block.timestamp);
    }

    /**
     * @notice Client menyetujui hasil kerja dan mencairkan dana milestone ke freelancer.
     */
    function approveMilestone(uint256 _projectId, uint256 _milestoneId) external nonReentrant {
        Project storage p = projects[_projectId];
        require(msg.sender == p.client, "Only client");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Submitted, "Milestone not in Submitted state");

        m.status = MilestoneStatus.Completed;
        _safeTransfer(p.freelancer, m.amount);
        emit MilestoneCompleted(_projectId, _milestoneId, m.amount);
    }

    /**
     * @notice Auto-release timelock: Freelancer mencairkan dana jika client pasif melewati reviewTimeout.
     * @dev Diblokir mutlak jika status sudah berubah menjadi Disputed.
     */
    function claimAfterTimeout(uint256 _projectId, uint256 _milestoneId) external nonReentrant {
        Project storage p = projects[_projectId];
        require(msg.sender == p.freelancer, "Only freelancer");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Submitted, "Cannot auto-release unless Submitted");
        require(block.timestamp > m.submittedAt + m.reviewTimeout, "Review timeout not reached");

        m.status = MilestoneStatus.AutoReleased;
        _safeTransfer(p.freelancer, m.amount);
        emit MilestoneAutoReleased(_projectId, _milestoneId, m.amount);
    }

    /**
     * @notice Client mengajukan sengketa sebelum masa review berakhir dan menyetor biaya proses arbitrase.
     */
    function raiseDispute(uint256 _projectId, uint256 _milestoneId) external payable {
        Project storage p = projects[_projectId];
        require(msg.sender == p.client, "Only client");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Submitted, "Milestone not in Submitted state");
        require(block.timestamp <= m.submittedAt + m.reviewTimeout, "Review timeout already passed");

        uint256 fee = p.arbitrator.arbitrationCost(p.extraData);
        require(msg.value == fee, "Must pay exact arbitration fee");

        m.status = MilestoneStatus.Disputed;
        m.clientFee = msg.value;
        m.defenseDeadline = block.timestamp + DEFENSE_TIMEOUT;

        emit DisputeRaised(_projectId, _milestoneId, msg.value, m.defenseDeadline);
    }

    /**
     * @notice Freelancer menyetor deposit biaya arbitrase untuk menanggapi sengketa dan memulai arbitrase ERC-792.
     */
    function submitDisputeEvidence(
        uint256 _projectId,
        uint256 _milestoneId,
        string calldata _evidenceCid
    ) external {
        Project storage p = projects[_projectId];
        require(_milestoneId < p.milestoneCount, "Invalid milestone");
        require(msg.sender == p.client || msg.sender == p.freelancer, "Only dispute parties");
        require(bytes(_evidenceCid).length > 0, "Evidence CID required");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Disputed, "Milestone not Disputed");
        DisputeEvidence storage evidence = disputeEvidence[_projectId][_milestoneId];

        if (msg.sender == p.client) {
            require(bytes(evidence.clientCid).length == 0, "Client evidence already submitted");
            evidence.clientCid = _evidenceCid;
        } else {
            require(
                bytes(evidence.freelancerCid).length == 0,
                "Freelancer evidence already submitted"
            );
            evidence.freelancerCid = _evidenceCid;
        }

        emit DisputeEvidenceSubmitted(_projectId, _milestoneId, msg.sender, _evidenceCid);
    }

    function fundDisputeDefense(uint256 _projectId, uint256 _milestoneId)
        external
        payable
        nonReentrant
    {
        Project storage p = projects[_projectId];
        require(msg.sender == p.freelancer, "Only freelancer");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Disputed, "Milestone not Disputed");
        require(!m.disputeCreated, "Dispute already sent to arbitrator");
        require(block.timestamp <= m.defenseDeadline, "Defense deadline passed");

        uint256 fee = p.arbitrator.arbitrationCost(p.extraData);
        require(msg.value == fee, "Must pay exact arbitration fee");

        m.freelancerFee = msg.value;
        m.arbitratorFeePaid = fee;
        m.disputeCreated = true;

        uint256 disputeId = p.arbitrator.createDispute{value: fee}(
            NUM_RULING_CHOICES,
            p.extraData
        );
        m.disputeId = disputeId;
        disputeToMilestone[address(p.arbitrator)][disputeId] = DisputeRef({
            projectId: _projectId,
            milestoneId: _milestoneId,
            exists: true
        });

        emit DisputeDefenseFunded(_projectId, _milestoneId, disputeId, msg.value);
    }

    /**
     * @notice Jika freelancer tidak menyetor deposit pembelaan hingga tenggat, client menang secara default.
     */
    function claimDisputeDefault(uint256 _projectId, uint256 _milestoneId) external nonReentrant {
        Project storage p = projects[_projectId];
        require(msg.sender == p.client, "Only client");
        require(_milestoneId < p.milestoneCount, "Invalid milestone");

        Milestone storage m = milestones[_projectId][_milestoneId];
        require(m.status == MilestoneStatus.Disputed, "Milestone not Disputed");
        require(!m.disputeCreated, "Dispute already active at arbitrator");
        require(block.timestamp > m.defenseDeadline, "Defense deadline not passed");

        m.status = MilestoneStatus.Resolved;
        uint256 totalRefund = m.amount + m.clientFee;
        _safeTransfer(p.client, totalRefund);

        emit MilestoneResolved(_projectId, _milestoneId, 1, totalRefund, 0);
    }

    /**
     * @notice Callback standar ERC-792 yang hanya dapat dipanggil oleh kontrak Arbitrator.
     * @param _ruling 1 = Menang Client, 2 = Menang Freelancer, 3 (atau 0) = Bagi Hasil 50:50.
     */
    function rule(uint256 _disputeID, uint256 _ruling) external override nonReentrant {
        DisputeRef memory ref = disputeToMilestone[msg.sender][_disputeID];
        require(ref.exists, "Unknown dispute");

        Project storage p = projects[ref.projectId];
        require(msg.sender == address(p.arbitrator), "Only designated arbitrator");

        Milestone storage m = milestones[ref.projectId][ref.milestoneId];
        require(m.status == MilestoneStatus.Disputed && m.disputeCreated, "Not active dispute");
        require(_ruling <= NUM_RULING_CHOICES, "Invalid ruling");

        m.status = MilestoneStatus.Resolved;

        uint256 remainingFee = m.clientFee + m.freelancerFee - m.arbitratorFeePaid;
        uint256 clientPayout = 0;
        uint256 freelancerPayout = 0;

        if (_ruling == 1) {
            // Client menang: refund penuh + pengembalian deposit fee
            clientPayout = m.amount + remainingFee;
        } else if (_ruling == 2) {
            // Freelancer menang: bayaran penuh + pengembalian deposit fee
            freelancerPayout = m.amount + remainingFee;
        } else {
            // Ruling 3 atau 0 (Refuse to arbitrate): Bagi hasil 50:50 + sisa deposit dibagi 50:50
            uint256 halfAmount = m.amount / 2;
            uint256 halfFee = remainingFee / 2;
            clientPayout = halfAmount + halfFee;
            freelancerPayout = (m.amount - halfAmount) + (remainingFee - halfFee);
        }

        if (clientPayout > 0) {
            _safeTransfer(p.client, clientPayout);
        }
        if (freelancerPayout > 0) {
            _safeTransfer(p.freelancer, freelancerPayout);
        }

        emit Ruling(IArbitrator(msg.sender), _disputeID, _ruling);
        emit MilestoneResolved(
            ref.projectId,
            ref.milestoneId,
            _ruling,
            clientPayout,
            freelancerPayout
        );
    }

    function _safeTransfer(address _to, uint256 _value) internal {
        (bool ok, ) = _to.call{value: _value}("");
        require(ok, "ETH transfer failed");
    }
}
