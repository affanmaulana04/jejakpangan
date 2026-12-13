// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract JejakPanganQuorum {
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

    // Business-review quorum on Ethereum. This is not PBFT network consensus.
    enum ReviewDecision { PENDING, APPROVED, REJECTED, CANCELLED, ACCEPTED, DISPUTED }
    struct Review {
        bool exists;
        string batchId;
        address from;
        address to;
        bytes32 evidenceHash;
        uint256 quantityKg;
        Condition condition;
        string location;
        uint256 occurredAt;
        uint8 approvals;
        uint8 rejections;
        ReviewDecision decision;
    }
    uint8 public constant APPROVAL_THRESHOLD = 5;
    uint8 public constant REJECTION_THRESHOLD = 3;
    address[7] private validators;
    mapping(address => uint8) public validatorIndex;
    mapping(uint256 => Review) private reviews;
    mapping(uint256 => mapping(address => uint8)) public votes;
    mapping(uint256 => mapping(address => string)) public voteReasons;
    event VoteCast(bytes32 indexed batchKey, uint256 indexed proposalId, address indexed validator, bool approve, uint256 version, string reason);
    event QuorumApproved(bytes32 indexed batchKey, uint256 indexed proposalId, address indexed sender, uint256 version);
    event TransferRejected(bytes32 indexed batchKey, uint256 indexed proposalId, address indexed sender, uint256 version);

    // Order: Koperasi A, Koperasi B, Logistik A, Logistik B,
    // Distributor, Peritel, Auditor. Each address represents one review seat.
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
    function quorumVersion() external pure returns (string memory) { return "JP-QUORUM-1"; }
    function getValidators() external view returns (address[7] memory) { return validators; }
    function getReview(uint256 proposalId) external view returns (Review memory) {
        require(reviews[proposalId].exists, "REVIEW_NOT_FOUND");
        return reviews[proposalId];
    }
    function getVotes(uint256 proposalId) external view returns (uint8[7] memory result) {
        require(reviews[proposalId].exists, "REVIEW_NOT_FOUND");
        for (uint8 i = 0; i < 7; i++) result[i] = votes[proposalId][validators[i]];
    }
    function voteTransfer(uint256 proposalId, bool approve, bytes32 verifiedEvidenceHash, string calldata reason) external {
        require(validatorIndex[msg.sender] != 0, "VALIDATOR_ONLY");
        Review storage review = reviews[proposalId];
        require(review.exists, "REVIEW_NOT_FOUND");
        require(review.decision == ReviewDecision.PENDING, "REVIEW_CLOSED");
        require(votes[proposalId][msg.sender] == 0, "ALREADY_VOTED");
        require(bytes(reason).length <= 160, "REASON_TOO_LONG");
        if (approve) require(verifiedEvidenceHash == review.evidenceHash, "EVIDENCE_MISMATCH");
        else require(bytes(reason).length >= 3, "REJECTION_REASON_REQUIRED");
        bytes32 key = batchKey(review.batchId);
        Transfer storage transfer = requireTransfer(key, proposalId);
        require(transfer.from == review.from && transfer.to == review.to, "REVIEW_CONTEXT_MISMATCH");
        votes[proposalId][msg.sender] = approve ? 1 : 2;
        voteReasons[proposalId][msg.sender] = reason;
        if (approve) review.approvals++; else review.rejections++;
        Batch storage batch = requireBatch(key);
        emit VoteCast(key, proposalId, msg.sender, approve, batch.version, reason);
        if (review.approvals >= APPROVAL_THRESHOLD) {
            review.decision = ReviewDecision.APPROVED;
            emit QuorumApproved(key, proposalId, review.from, batch.version);
        } else if (review.rejections >= REJECTION_THRESHOLD) {
            review.decision = ReviewDecision.REJECTED;
            delete pendingTransfers[key];
            batch.version++;
            emit TransferRejected(key, proposalId, review.from, batch.version);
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

        Review storage review = reviews[proposalId];
        review.exists = true;
        review.batchId = batchId;
        review.from = msg.sender;
        review.to = recipient;
        review.evidenceHash = evidenceHash;
        review.quantityKg = batch.quantityKg;
        review.condition = condition;
        review.location = location;
        review.occurredAt = occurredAt;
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
        require(reviews[proposalId].decision == ReviewDecision.APPROVED, "QUORUM_NOT_APPROVED");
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

        reviews[proposalId].decision = ReviewDecision.ACCEPTED;
        batch.custodian = transfer.to;
        batch.version++;

        delete pendingTransfers[key];

        emit TransferAccepted(
            key,
            proposalId,
            msg.sender,
            batch.version,
            block.timestamp
        );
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

        delete pendingTransfers[key];

        reviews[proposalId].decision = ReviewDecision.DISPUTED;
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

        delete pendingTransfers[key];

        reviews[proposalId].decision = ReviewDecision.CANCELLED;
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