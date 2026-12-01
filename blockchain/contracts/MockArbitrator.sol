// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IArbitrator.sol";
import "./interfaces/IArbitrable.sol";

/**
 * @title MockArbitrator
 * @notice Implementasi Arbitrator uji berstandar ERC-792 untuk simulasi putusan sengketa TA.
 */
contract MockArbitrator is IArbitrator {
    address public immutable owner;
    uint256 public immutable fixedArbitrationCost;

    struct Dispute {
        IArbitrable arbitrable;
        uint256 choices;
        uint256 ruling;
        DisputeStatus status;
    }

    Dispute[] public disputes;

    // Test-only callback hook to emulate a malicious/reentrant arbitrator.
    bool public callbackEnabled;
    uint256 public callbackDisputeId;
    uint256 public callbackRuling;
    bool public callbackSucceeded;

    event RuleCallbackAttempted(uint256 indexed disputeID, bool succeeded);
    event RuleCallbackConfigured(uint256 indexed disputeID, uint256 ruling, bool enabled);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only arbitrator owner");
        _;
    }

    constructor(uint256 _fixedArbitrationCost) {
        owner = msg.sender;
        fixedArbitrationCost = _fixedArbitrationCost;
    }

    function configureRuleCallback(uint256 _disputeID, uint256 _ruling, bool _enabled)
        external
        onlyOwner
    {
        callbackDisputeId = _disputeID;
        callbackRuling = _ruling;
        callbackEnabled = _enabled;
        callbackSucceeded = false;
        emit RuleCallbackConfigured(_disputeID, _ruling, _enabled);
    }

    function createDispute(uint256 _choices, bytes calldata /* _extraData */)
        external
        payable
        override
        returns (uint256 disputeID)
    {
        require(msg.value >= fixedArbitrationCost, "Insufficient arbitration fee");
        disputes.push(
            Dispute({
                arbitrable: IArbitrable(msg.sender),
                choices: _choices,
                ruling: 0,
                status: DisputeStatus.Waiting
            })
        );
        disputeID = disputes.length - 1;
        emit DisputeCreation(disputeID, IArbitrable(msg.sender));

        if (callbackEnabled) {
            (bool succeeded, ) = msg.sender.call(
                abi.encodeCall(IArbitrable.rule, (callbackDisputeId, callbackRuling))
            );
            callbackSucceeded = succeeded;
            emit RuleCallbackAttempted(callbackDisputeId, succeeded);
        }
    }

    /**
     * @notice Menjatuhkan putusan sengketa dan memanggil callback rule() pada kontrak Arbitrable.
     * @param _disputeID ID sengketa.
     * @param _ruling 1 = Menang Client, 2 = Menang Freelancer, 3 = Bagi Hasil (50:50).
     */
    function giveRuling(uint256 _disputeID, uint256 _ruling) external onlyOwner {
        require(_disputeID < disputes.length, "Dispute does not exist");
        Dispute storage d = disputes[_disputeID];
        require(d.status == DisputeStatus.Waiting, "Dispute already solved");
        require(_ruling <= d.choices, "Invalid ruling choice");

        d.ruling = _ruling;
        d.status = DisputeStatus.Solved;

        d.arbitrable.rule(_disputeID, _ruling);
    }

    /// @notice Test-only duplicate callback to confirm resolved disputes cannot pay twice.
    function repeatRule(uint256 _disputeID) external onlyOwner {
        require(_disputeID < disputes.length, "Dispute does not exist");
        Dispute storage d = disputes[_disputeID];
        d.arbitrable.rule(_disputeID, d.ruling);
    }

    function arbitrationCost(bytes calldata /* _extraData */)
        external
        view
        override
        returns (uint256 cost)
    {
        return fixedArbitrationCost;
    }

    function appeal(uint256 /* _disputeID */, bytes calldata /* _extraData */)
        external
        payable
        override
    {
        revert("Appeal not supported in MockArbitrator");
    }

    function appealCost(uint256 /* _disputeID */, bytes calldata /* _extraData */)
        external
        pure
        override
        returns (uint256 cost)
    {
        return type(uint256).max;
    }

    function disputeStatus(uint256 _disputeID)
        external
        view
        override
        returns (DisputeStatus status)
    {
        require(_disputeID < disputes.length, "Dispute does not exist");
        return disputes[_disputeID].status;
    }

    function currentRuling(uint256 _disputeID) external view override returns (uint256 ruling) {
        require(_disputeID < disputes.length, "Dispute does not exist");
        return disputes[_disputeID].ruling;
    }

    function withdrawFees() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, "No fees to withdraw");
        (bool ok, ) = owner.call{value: balance}("");
        require(ok, "Fee withdrawal failed");
    }
}
