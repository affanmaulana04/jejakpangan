// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract JejakPanganFinalValidation {
    enum Role {
        NONE,
        KOPERASI,
        LOGISTIK,
        DISTRIBUTOR,
        PERITEL,
        AUDITOR
    }

    enum Condition {
        GOOD,
        DAMAGED
    }

    enum DisputeReason {
        DAMAGED,
        QTY_MISMATCH,
        EVIDENCE_MISMATCH
    }

    struct Batch {
        bool exists;
        string id;
        string product;
        uint256 quantityKg;
        string origin;
        uint256 harvestedAt;
        bytes32 harvestEvidenceHash;
        address custodian;
        uint256 version;
    }

    struct Transfer {
        bool active;
        uint256 proposalId;
        address from;
        address to;
        uint256 quantityKg;
        Condition condition;
        bytes32 evidenceHash;
        string location;
        uint256 occurredAt;
    }

    address public immutable admin;

    mapping(address => Role) public roles;
    mapping(bytes32 => Batch) private batches;
    mapping(bytes32 => Transfer) private pendingTransfers;

    string[] private batchIds;

    uint256 public nextProposalId = 1;

    event RoleAssigned(
        address indexed wallet,
        Role role
    );

    event BatchRegistered(
        bytes32 indexed batchKey,
        address indexed custodian,
        string batchId,
        bytes32 evidenceHash,
        uint256 quantityKg,
        uint256 recordedAt
    );

    event TransferProposed(
        bytes32 indexed batchKey,
        uint256 indexed proposalId,
        address indexed sender,
        address recipient,
        Condition condition,
        bytes32 evidenceHash,
        string location,
        uint256 occurredAt
    );

    event TransferAccepted(
        bytes32 indexed batchKey,
        uint256 indexed proposalId,
        address indexed recipient,
        uint256 version,
        uint256 recordedAt
    );

    event TransferDisputed(
        bytes32 indexed batchKey,
        uint256 indexed proposalId,
        address indexed recipient,
        DisputeReason reason,
        uint256 version,
        uint256 recordedAt
    );

    event TransferCancelled(
        bytes32 indexed batchKey,
        uint256 indexed proposalId,
        address indexed sender,
        uint256 version,
        uint256 recordedAt
    );

    modifier onlyAdmin() {
        require(msg.sender == admin, "ADMIN_ONLY");
        _;
    }

    // Final review after retail inspection, before retail acceptance. Ethereum consensus is unchanged.
    enum FinalDecision { PENDING, VERIFIED, REJECTED, CANCELLED }
    struct AcceptedTransfer {
        uint256 proposalId;
        address from;
        address to;
        uint256 quantityKg;
        Condition condition;
        bytes32 evidenceHash;
        string location;
        uint256 occurredAt;
        uint256 acceptedAt;
    }
    struct FinalReview {
        bool exists;
        bytes32 historyHash;
        uint256 batchVersion;
        uint8 approvals;
        uint8 rejections;
        FinalDecision decision;
        uint256 proposalId;
        uint256 inspectedAt;
    }
    uint8 public constant APPROVAL_THRESHOLD = 5;
    uint8 public constant REJECTION_THRESHOLD = 3;
    address[7] private validators;
    mapping(address => uint8) public validatorIndex;
    mapping(bytes32 => AcceptedTransfer[]) private acceptedTransfers;
    mapping(bytes32 => bytes32) private historyHashes;
    mapping(bytes32 => FinalReview) private finalReviews;
    mapping(bytes32 => mapping(address => uint8)) public finalVotes;
    mapping(bytes32 => mapping(address => string)) public finalVoteReasons;
    event FinalReviewOpened(bytes32 indexed batchKey, address indexed recipient, bytes32 historyHash, uint256 version);
    event FinalVoteCast(bytes32 indexed batchKey, address indexed validator, bool approve, bytes32 historyHash, uint256 version, string reason);
    event FinalBatchVerified(bytes32 indexed batchKey, address indexed validator, bytes32 historyHash, uint256 version);
    event FinalBatchRejected(bytes32 indexed batchKey, address indexed validator, bytes32 historyHash, uint256 version);

    // Koperasi A, Koperasi B, Logistik A, Logistik B, Distributor, Peritel, Auditor.
    constructor(address[7] memory committee) {
        admin = msg.sender;
        Role[7] memory initialRoles = [Role.KOPERASI, Role.KOPERASI, Role.LOGISTIK, Role.LOGISTIK, Role.DISTRIBUTOR, Role.PERITEL, Role.AUDITOR];
        for (uint8 i = 0; i < 7; i++) {
            require(committee[i] != address(0), "INVALID_VALIDATOR");
            require(validatorIndex[committee[i]] == 0, "DUPLICATE_VALIDATOR");
            validators[i] = committee[i];
            validatorIndex[committee[i]] = i + 1;
            roles[committee[i]] = initialRoles[i];
            emit RoleAssigned(committee[i], initialRoles[i]);
        }
    }
    function quorumVersion() external pure returns (string memory) { return "JP-PRE-RETAIL-3"; }
    function getValidators() external view returns (address[7] memory) { return validators; }
    function getAcceptedTransfers(string calldata batchId) external view returns (AcceptedTransfer[] memory) {
        bytes32 key = batchKey(batchId); requireBatch(key); return acceptedTransfers[key];
    }
    function getHistoryHash(string calldata batchId) external view returns (bytes32) {
        bytes32 key = batchKey(batchId); requireBatch(key); return historyHashes[key];
    }
    function getFinalReview(string calldata batchId) external view returns (FinalReview memory) {
        bytes32 key = batchKey(batchId); requireBatch(key); return finalReviews[key];
    }
    function getFinalVotes(string calldata batchId) external view returns (uint8[7] memory result) {
        bytes32 key = batchKey(batchId); requireBatch(key);
        for (uint8 i = 0; i < 7; i++) result[i] = finalVotes[key][validators[i]];
    }
    function voteFinalBatch(string calldata batchId, bool approve, bytes32 verifiedHistoryHash, string calldata reason) external {
        require(validatorIndex[msg.sender] != 0, "VALIDATOR_ONLY");
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);
        FinalReview storage review = finalReviews[key];
        require(review.exists && pendingTransfers[key].active && roles[pendingTransfers[key].to] == Role.PERITEL && acceptedTransfers[key].length == 2, "FINAL_REVIEW_NOT_READY");
        require(review.batchVersion == batch.version && review.proposalId == pendingTransfers[key].proposalId, "FINAL_CONTEXT_MISMATCH");
        require(review.decision == FinalDecision.PENDING, "FINAL_REVIEW_CLOSED");
        require(finalVotes[key][msg.sender] == 0, "ALREADY_VOTED");
        require(bytes(reason).length <= 160, "REASON_TOO_LONG");
        if (approve) require(verifiedHistoryHash == review.historyHash, "HISTORY_MISMATCH");
        else require(bytes(reason).length >= 3, "REJECTION_REASON_REQUIRED");
        finalVotes[key][msg.sender] = approve ? 1 : 2;
        finalVoteReasons[key][msg.sender] = reason;
        if (approve) review.approvals++; else review.rejections++;
        emit FinalVoteCast(key, msg.sender, approve, review.historyHash, batch.version, reason);
        if (review.approvals >= APPROVAL_THRESHOLD) {
            review.decision = FinalDecision.VERIFIED;
            emit FinalBatchVerified(key, msg.sender, review.historyHash, batch.version);
        } else if (review.rejections >= REJECTION_THRESHOLD) {
            review.decision = FinalDecision.REJECTED;
            emit FinalBatchRejected(key, msg.sender, review.historyHash, batch.version);
        }
    }

    // Peran ditetapkan sekali per wallet untuk prototipe demo.
    function assignRole(
        address wallet,
        Role role
    ) external onlyAdmin {
        require(wallet != address(0), "INVALID_WALLET");
        require(role != Role.NONE, "INVALID_ROLE");
        require(roles[wallet] == Role.NONE, "ROLE_ALREADY_ASSIGNED");

        roles[wallet] = role;

        emit RoleAssigned(wallet, role);
    }

    function registerBatch(
        string calldata batchId,
        string calldata product,
        uint256 quantityKg,
        string calldata origin,
        uint256 harvestedAt,
        bytes32 evidenceHash
    ) external {
        require(
            roles[msg.sender] == Role.KOPERASI,
            "KOPERASI_ONLY"
        );

        bytes32 key = batchKey(batchId);

        require(!batches[key].exists, "BATCH_ALREADY_EXISTS");
        require(
            bytes(product).length > 0 &&
            bytes(product).length <= 100,
            "INVALID_PRODUCT"
        );
        require(
            quantityKg > 0 && quantityKg <= 100000,
            "INVALID_QUANTITY"
        );

        validateLocation(origin);
        validateTime(harvestedAt);

        require(evidenceHash != bytes32(0), "INVALID_EVIDENCE");

        Batch storage batch = batches[key];

        batch.exists = true;
        batch.id = batchId;
        batch.product = product;
        batch.quantityKg = quantityKg;
        batch.origin = origin;
        batch.harvestedAt = harvestedAt;
        batch.harvestEvidenceHash = evidenceHash;
        batch.custodian = msg.sender;
        batch.version = 1;

        batchIds.push(batchId);
        historyHashes[key] = keccak256(abi.encode(key, product, quantityKg, origin, harvestedAt, evidenceHash, msg.sender));

        emit BatchRegistered(
            key,
            msg.sender,
            batchId,
            evidenceHash,
            quantityKg,
            block.timestamp
        );
    }

    function proposeTransfer(
        string calldata batchId,
        address recipient,
        uint256 expectedVersion,
        Condition condition,
        bytes32 evidenceHash,
        string calldata location,
        uint256 occurredAt
    ) external {
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);

        require(
            batch.custodian == msg.sender,
            "CURRENT_CUSTODIAN_ONLY"
        );
        require(
            batch.version == expectedVersion,
            "STALE_VERSION"
        );
        require(
            !pendingTransfers[key].active,
            "TRANSFER_ALREADY_PENDING"
        );
        require(
            recipient != address(0) && recipient != msg.sender,
            "INVALID_RECIPIENT"
        );
        require(
            isNextRole(roles[msg.sender], roles[recipient]),
            "INVALID_RECIPIENT_ROLE"
        );
        require(evidenceHash != bytes32(0), "INVALID_EVIDENCE");

        validateLocation(location);
        validateTime(occurredAt);

        require(
            occurredAt >= batch.harvestedAt,
            "TRANSFER_BEFORE_HARVEST"
        );

        if (roles[recipient] == Role.PERITEL) {
            delete finalReviews[key];
            for (uint8 i = 0; i < 7; i++) {
                delete finalVotes[key][validators[i]];
                delete finalVoteReasons[key][validators[i]];
            }
        }
        uint256 proposalId = nextProposalId++;

        Transfer storage transfer = pendingTransfers[key];

        transfer.active = true;
        transfer.proposalId = proposalId;
        transfer.from = msg.sender;
        transfer.to = recipient;
        transfer.quantityKg = batch.quantityKg;
        transfer.condition = condition;
        transfer.evidenceHash = evidenceHash;
        transfer.location = location;
        transfer.occurredAt = occurredAt;

        batch.version++;

        emit TransferProposed(
            key,
            proposalId,
            msg.sender,
            recipient,
            condition,
            evidenceHash,
            location,
            occurredAt
        );
    }

    function acceptTransfer(
        string calldata batchId,
        uint256 proposalId,
        bytes32 verifiedEvidenceHash,
        Condition verifiedCondition,
        uint256 verifiedQuantityKg
    ) external {
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);
        Transfer storage transfer = requireTransfer(key, proposalId);

        require(msg.sender == transfer.to, "RECIPIENT_ONLY");
        require(
            verifiedEvidenceHash == transfer.evidenceHash,
            "EVIDENCE_MISMATCH"
        );
        require(
            verifiedCondition == transfer.condition,
            "CONDITION_MISMATCH"
        );
        require(
            verifiedQuantityKg == transfer.quantityKg,
            "QUANTITY_MISMATCH"
        );

        if (roles[transfer.to] == Role.PERITEL) {
            FinalReview storage review = finalReviews[key];
            require(review.exists && review.proposalId == proposalId && review.batchVersion == batch.version, "RETAIL_INSPECTION_REQUIRED");
            require(review.decision == FinalDecision.VERIFIED && review.approvals >= APPROVAL_THRESHOLD, "FINAL_APPROVAL_REQUIRED");
        }

        acceptedTransfers[key].push(AcceptedTransfer(transfer.proposalId, transfer.from, transfer.to,
            transfer.quantityKg, transfer.condition, transfer.evidenceHash, transfer.location, transfer.occurredAt, block.timestamp));
        historyHashes[key] = keccak256(abi.encode(historyHashes[key], transfer.proposalId, transfer.from,
            transfer.to, transfer.quantityKg, transfer.condition, transfer.evidenceHash, transfer.location, transfer.occurredAt, block.timestamp));
        batch.custodian = transfer.to;
        batch.version++;
        if (finalReviews[key].exists) finalReviews[key].decision = FinalDecision.CANCELLED;

        delete pendingTransfers[key];

        emit TransferAccepted(
            key,
            proposalId,
            msg.sender,
            batch.version,
            block.timestamp
        );

    }

    // Called by the destination retailer after physical and document inspection.
    // Records arrival without moving on-chain custody from the distributor.
    function inspectRetailDelivery(string calldata batchId, uint256 proposalId,
        bytes32 verifiedEvidenceHash, Condition verifiedCondition, uint256 verifiedQuantityKg) external {
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);
        Transfer storage transfer = requireTransfer(key, proposalId);
        require(msg.sender == transfer.to && roles[msg.sender] == Role.PERITEL, "RETAIL_RECIPIENT_ONLY");
        require(acceptedTransfers[key].length == 2, "INCOMPLETE_HISTORY");
        require(!finalReviews[key].exists, "FINAL_REVIEW_ALREADY_EXISTS");
        require(verifiedEvidenceHash == transfer.evidenceHash, "EVIDENCE_MISMATCH");
        require(verifiedCondition == transfer.condition, "CONDITION_MISMATCH");
        require(verifiedQuantityKg == transfer.quantityKg, "QUANTITY_MISMATCH");
        bytes32 digest = keccak256(abi.encode(historyHashes[key], transfer.proposalId, transfer.from,
            transfer.to, transfer.quantityKg, transfer.condition, transfer.evidenceHash, transfer.location, transfer.occurredAt, block.timestamp));
        finalReviews[key] = FinalReview(true, digest, batch.version, 0, 0, FinalDecision.PENDING, proposalId, block.timestamp);
        emit FinalReviewOpened(key, msg.sender, digest, batch.version);
    }

    function disputeTransfer(
        string calldata batchId,
        uint256 proposalId,
        DisputeReason reason
    ) external {
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);
        Transfer storage transfer = requireTransfer(key, proposalId);

        require(msg.sender == transfer.to, "RECIPIENT_ONLY");

        batch.version++;
        if (finalReviews[key].exists) finalReviews[key].decision = FinalDecision.CANCELLED;

        delete pendingTransfers[key];

        emit TransferDisputed(
            key,
            proposalId,
            msg.sender,
            reason,
            batch.version,
            block.timestamp
        );
    }

    function cancelTransfer(
        string calldata batchId,
        uint256 proposalId
    ) external {
        bytes32 key = batchKey(batchId);
        Batch storage batch = requireBatch(key);
        Transfer storage transfer = requireTransfer(key, proposalId);

        require(msg.sender == transfer.from, "SENDER_ONLY");

        batch.version++;
        if (finalReviews[key].exists) finalReviews[key].decision = FinalDecision.CANCELLED;

        delete pendingTransfers[key];

        emit TransferCancelled(
            key,
            proposalId,
            msg.sender,
            batch.version,
            block.timestamp
        );
    }

    function getBatch(
        string calldata batchId
    ) external view returns (Batch memory) {
        bytes32 key = batchKey(batchId);
        require(batches[key].exists, "BATCH_NOT_FOUND");

        return batches[key];
    }

    function getPendingTransfer(
        string calldata batchId
    ) external view returns (Transfer memory) {
        bytes32 key = batchKey(batchId);
        require(batches[key].exists, "BATCH_NOT_FOUND");

        return pendingTransfers[key];
    }

    function batchCount() external view returns (uint256) {
        return batchIds.length;
    }

    function batchIdAt(
        uint256 index
    ) external view returns (string memory) {
        require(index < batchIds.length, "INDEX_OUT_OF_RANGE");

        return batchIds[index];
    }

    // Helper untuk membuat SHA-256 dari teks bukti contoh.
    function hashText(
        string calldata text
    ) external pure returns (bytes32) {
        return sha256(bytes(text));
    }

    function batchKey(
        string memory batchId
    ) public pure returns (bytes32) {
        bytes memory value = bytes(batchId);

        require(
            value.length >= 3 && value.length <= 32,
            "INVALID_BATCH_ID"
        );

        for (uint256 i = 0; i < value.length; i++) {
            bytes1 character = value[i];

            bool uppercase =
                character >= 0x41 && character <= 0x5A;

            bool digit =
                character >= 0x30 && character <= 0x39;

            bool hyphen = character == 0x2D;

            require(
                uppercase || digit || (i > 0 && hyphen),
                "INVALID_BATCH_ID"
            );
        }

        return keccak256(value);
    }

    function requireBatch(
        bytes32 key
    ) private view returns (Batch storage batch) {
        batch = batches[key];

        require(batch.exists, "BATCH_NOT_FOUND");
    }

    function requireTransfer(
        bytes32 key,
        uint256 proposalId
    ) private view returns (Transfer storage transfer) {
        transfer = pendingTransfers[key];

        require(transfer.active, "TRANSFER_NOT_PENDING");
        require(
            transfer.proposalId == proposalId,
            "PROPOSAL_ID_MISMATCH"
        );
    }

    function validateLocation(
        string memory location
    ) private pure {
        require(
            bytes(location).length >= 2 &&
            bytes(location).length <= 40,
            "INVALID_LOCATION"
        );
    }

    function validateTime(
        uint256 timestamp
    ) private view {
        require(
            timestamp > 0 && timestamp <= block.timestamp,
            "INVALID_EVENT_TIME"
        );
    }

    function isNextRole(
        Role sender,
        Role recipient
    ) private pure returns (bool) {
        return
            (sender == Role.KOPERASI && recipient == Role.LOGISTIK) ||
            (sender == Role.LOGISTIK && recipient == Role.DISTRIBUTOR) ||
            (sender == Role.DISTRIBUTOR && recipient == Role.PERITEL);
    }
}