// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title NetquillVault
 * @notice Collateral vault and clearing contract for Netquill credit payments over x402.
 *
 * How it works
 * - A payer deposits a stablecoin as collateral.
 * - For every paid request the payer (or an agent key it authorised) signs an EIP-712
 *   `Voucher` stating the CUMULATIVE amount it owes one recipient. Each new voucher to the
 *   same recipient carries a higher total, so an old voucher can never be paid twice.
 * - A recipient (or anyone on its behalf) calls `claim` with the latest voucher and is paid
 *   `cumulativeAmount - settled` out of the payer's collateral.
 * - When two parties owe each other, `settlePair` offsets both debts and only moves the net.
 * - Withdrawals and signer revocations only take effect after `withdrawalDelay`, so
 *   recipients always have time to claim what they are owed.
 *
 * Trust model
 * - Non-custodial: the owner can never move user funds. The owner can only set the fee
 *   (capped at 1%), the fee recipient, the withdrawal delay for future requests (bounded),
 *   the deposit caps, and pause new deposits.
 * - Deposit caps (per account and in total) limit how much can be at risk while the
 *   contract is unaudited. A cap of 0 means no limit. Caps only affect new deposits.
 * - Payouts only ever happen against a signature from the payer or one of its signers.
 */
contract NetquillVault is EIP712, Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    struct Voucher {
        address payer;
        address recipient;
        uint256 cumulativeAmount;
    }

    struct Withdrawal {
        uint128 amount;
        uint64 readyAt;
    }

    bytes32 public constant VOUCHER_TYPEHASH =
        keccak256("Voucher(address payer,address recipient,uint256 cumulativeAmount)");

    uint16 public constant MAX_FEE_BPS = 100; // 1%
    uint64 public constant MIN_DELAY = 1 hours;
    uint64 public constant MAX_DELAY = 30 days;

    IERC20 public immutable token;

    uint16 public feeBps;
    address public feeRecipient;
    uint64 public withdrawalDelay;

    /// @notice Sum of all accounts' collateral.
    uint256 public totalCollateral;
    /// @notice Max collateral one account may hold after a deposit (0 = no limit).
    uint256 public maxPerAccount;
    /// @notice Max total collateral in the vault after a deposit (0 = no limit).
    uint256 public maxTotal;

    /// @notice Collateral held for each account.
    mapping(address => uint256) public collateral;
    /// @notice Pending withdrawal per account (one at a time).
    mapping(address => Withdrawal) public pendingWithdrawal;
    /// @notice Total already paid from payer to recipient. Vouchers are cumulative against this.
    mapping(address => mapping(address => uint256)) public settled;
    /// @notice Account a signer key is bound to. A signer can only ever belong to one account.
    mapping(address => address) public signerAccount;
    /// @notice When a signer's revocation takes effect (0 = active).
    mapping(address => uint64) public signerRevokedAt;

    event Deposited(address indexed account, address indexed from, uint256 amount);
    event WithdrawalRequested(address indexed account, uint256 amount, uint64 readyAt);
    event WithdrawalCancelled(address indexed account);
    event Withdrawn(address indexed account, uint256 amount);
    event SignerAuthorized(address indexed account, address indexed signer);
    event SignerRevoked(address indexed account, address indexed signer, uint64 effectiveAt);
    event Claimed(address indexed payer, address indexed recipient, uint256 cumulativeAmount, uint256 paid, uint256 fee, uint256 shortfall);
    event Offset(address indexed a, address indexed b, uint256 amount);
    event FeeUpdated(uint16 feeBps, address feeRecipient);
    event WithdrawalDelayUpdated(uint64 delay);
    event DepositCapsUpdated(uint256 maxPerAccount, uint256 maxTotal);

    error ZeroAmount();
    error ZeroAddress();
    error InvalidSignature();
    error NothingOwed();
    error NotPair();
    error NoPendingWithdrawal();
    error WithdrawalNotReady(uint64 readyAt);
    error AmountTooLarge();
    error SignerTaken();
    error NotYourSigner();
    error FeeTooHigh();
    error DelayOutOfRange();
    error DepositCapExceeded(uint256 allowed);

    constructor(
        IERC20 token_,
        address owner_,
        address feeRecipient_,
        uint16 feeBps_,
        uint64 withdrawalDelay_,
        uint256 maxPerAccount_,
        uint256 maxTotal_
    )
        EIP712("Netquill", "1")
        Ownable(owner_)
    {
        if (address(token_) == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        if (withdrawalDelay_ < MIN_DELAY || withdrawalDelay_ > MAX_DELAY) revert DelayOutOfRange();
        token = token_;
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
        withdrawalDelay = withdrawalDelay_;
        maxPerAccount = maxPerAccount_;
        maxTotal = maxTotal_;
        emit DepositCapsUpdated(maxPerAccount_, maxTotal_);
    }

    /* ------------------------------------------------------------------ collateral */

    function deposit(uint256 amount) external {
        depositFor(msg.sender, amount);
    }

    /// @notice Deposit collateral for `account`. Supports fee-on-transfer tokens by crediting what arrived.
    function depositFor(address account, uint256 amount) public nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (account == address(0)) revert ZeroAddress();
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = token.balanceOf(address(this)) - before;
        uint256 newBalance = collateral[account] + received;
        uint256 newTotal = totalCollateral + received;
        if (maxPerAccount != 0 && newBalance > maxPerAccount) {
            revert DepositCapExceeded(maxPerAccount > collateral[account] ? maxPerAccount - collateral[account] : 0);
        }
        if (maxTotal != 0 && newTotal > maxTotal) {
            revert DepositCapExceeded(maxTotal > totalCollateral ? maxTotal - totalCollateral : 0);
        }
        collateral[account] = newBalance;
        totalCollateral = newTotal;
        emit Deposited(account, msg.sender, received);
    }

    /// @notice Start a withdrawal. Replaces any pending one. Collateral stays claimable until finalised.
    function requestWithdrawal(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        if (amount > collateral[msg.sender] || amount > type(uint128).max) revert AmountTooLarge();
        uint64 readyAt = uint64(block.timestamp) + withdrawalDelay;
        pendingWithdrawal[msg.sender] = Withdrawal(uint128(amount), readyAt);
        emit WithdrawalRequested(msg.sender, amount, readyAt);
    }

    function cancelWithdrawal() external {
        if (pendingWithdrawal[msg.sender].readyAt == 0) revert NoPendingWithdrawal();
        delete pendingWithdrawal[msg.sender];
        emit WithdrawalCancelled(msg.sender);
    }

    /// @notice Finish a withdrawal after the delay. Pays out whatever is still left, up to the requested amount.
    function finalizeWithdrawal() external nonReentrant {
        Withdrawal memory w = pendingWithdrawal[msg.sender];
        if (w.readyAt == 0) revert NoPendingWithdrawal();
        if (block.timestamp < w.readyAt) revert WithdrawalNotReady(w.readyAt);
        delete pendingWithdrawal[msg.sender];
        uint256 amount = w.amount < collateral[msg.sender] ? w.amount : collateral[msg.sender];
        collateral[msg.sender] -= amount;
        totalCollateral -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /* ------------------------------------------------------------------ signers */

    /// @notice Let `signer` (an agent key) sign vouchers that spend your collateral.
    function authorizeSigner(address signer) external {
        if (signer == address(0)) revert ZeroAddress();
        address current = signerAccount[signer];
        if (current != address(0) && current != msg.sender) revert SignerTaken();
        signerAccount[signer] = msg.sender;
        signerRevokedAt[signer] = 0;
        emit SignerAuthorized(msg.sender, signer);
    }

    /// @notice Revoke a signer. Vouchers it signed stay claimable until the delay passes.
    function revokeSigner(address signer) external {
        if (signerAccount[signer] != msg.sender) revert NotYourSigner();
        uint64 effectiveAt = uint64(block.timestamp) + withdrawalDelay;
        signerRevokedAt[signer] = effectiveAt;
        emit SignerRevoked(msg.sender, signer, effectiveAt);
    }

    function isActiveSigner(address account, address signer) public view returns (bool) {
        if (signer == account) return true;
        if (signerAccount[signer] != account) return false;
        uint64 r = signerRevokedAt[signer];
        return r == 0 || block.timestamp < r;
    }

    /* ------------------------------------------------------------------ vouchers */

    function hashVoucher(Voucher calldata v) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(VOUCHER_TYPEHASH, v.payer, v.recipient, v.cumulativeAmount)));
    }

    function _verify(Voucher calldata v, bytes calldata signature) internal view {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashVoucher(v), signature);
        if (err != ECDSA.RecoverError.NoError || !isActiveSigner(v.payer, signer)) revert InvalidSignature();
    }

    /// @notice What `claim` would pay right now: (owed, payable from current collateral).
    function claimable(Voucher calldata v) external view returns (uint256 owed, uint256 payable_) {
        uint256 done = settled[v.payer][v.recipient];
        owed = v.cumulativeAmount > done ? v.cumulativeAmount - done : 0;
        payable_ = owed < collateral[v.payer] ? owed : collateral[v.payer];
    }

    /// @notice Pay a recipient what a payer owes according to its latest voucher. Anyone may call.
    function claim(Voucher calldata v, bytes calldata signature) external nonReentrant returns (uint256 paid) {
        if (v.payer == v.recipient || v.recipient == address(0)) revert NotPair();
        _verify(v, signature);
        uint256 done = settled[v.payer][v.recipient];
        if (v.cumulativeAmount <= done) revert NothingOwed();
        paid = _pay(v.payer, v.recipient, v.cumulativeAmount - done, v.cumulativeAmount);
    }

    /**
     * @notice Net two parties who owe each other. `ab` is signed by `a` (a owes b), `ba` by `b`.
     * Offsets the smaller debt against the larger one and pays the difference. Anyone may call.
     */
    function settlePair(Voucher calldata ab, bytes calldata sigAB, Voucher calldata ba, bytes calldata sigBA)
        external
        nonReentrant
        returns (uint256 netPaid)
    {
        address a = ab.payer;
        address b = ab.recipient;
        if (a == b || b == address(0) || ba.payer != b || ba.recipient != a) revert NotPair();
        _verify(ab, sigAB);
        _verify(ba, sigBA);

        uint256 owedAB = ab.cumulativeAmount > settled[a][b] ? ab.cumulativeAmount - settled[a][b] : 0;
        uint256 owedBA = ba.cumulativeAmount > settled[b][a] ? ba.cumulativeAmount - settled[b][a] : 0;
        if (owedAB == 0 && owedBA == 0) revert NothingOwed();

        uint256 offset = owedAB < owedBA ? owedAB : owedBA;
        if (offset > 0) {
            settled[a][b] += offset;
            settled[b][a] += offset;
            emit Offset(a, b, offset);
        }
        // The offset above is always applied, even if the debtor has no collateral left for the net part.
        if (owedAB > owedBA) netPaid = _pay(a, b, owedAB - offset, ab.cumulativeAmount, false);
        else if (owedBA > owedAB) netPaid = _pay(b, a, owedBA - offset, ba.cumulativeAmount, false);
    }

    function _pay(address payer, address recipient, uint256 owed, uint256 cumulativeAmount) internal returns (uint256) {
        return _pay(payer, recipient, owed, cumulativeAmount, true);
    }

    function _pay(address payer, address recipient, uint256 owed, uint256 cumulativeAmount, bool strict)
        internal
        returns (uint256 paid)
    {
        uint256 available = collateral[payer];
        paid = owed < available ? owed : available;
        if (paid == 0) {
            if (strict) revert NothingOwed();
            emit Claimed(payer, recipient, cumulativeAmount, 0, 0, owed);
            return 0;
        }
        collateral[payer] = available - paid;
        totalCollateral -= paid;
        settled[payer][recipient] += paid;
        uint256 fee = (paid * feeBps) / 10_000;
        if (fee > 0) token.safeTransfer(feeRecipient, fee);
        token.safeTransfer(recipient, paid - fee);
        emit Claimed(payer, recipient, cumulativeAmount, paid, fee, owed - paid);
    }

    /* ------------------------------------------------------------------ admin (no access to funds) */

    function setFee(uint16 feeBps_, address feeRecipient_) external onlyOwner {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        if (feeRecipient_ == address(0)) revert ZeroAddress();
        feeBps = feeBps_;
        feeRecipient = feeRecipient_;
        emit FeeUpdated(feeBps_, feeRecipient_);
    }

    /// @notice Applies to withdrawals and revocations requested after the change.
    function setWithdrawalDelay(uint64 delay) external onlyOwner {
        if (delay < MIN_DELAY || delay > MAX_DELAY) revert DelayOutOfRange();
        withdrawalDelay = delay;
        emit WithdrawalDelayUpdated(delay);
    }

    /// @notice Set deposit caps in token base units (0 = no limit). Existing balances are never touched.
    function setDepositCaps(uint256 maxPerAccount_, uint256 maxTotal_) external onlyOwner {
        maxPerAccount = maxPerAccount_;
        maxTotal = maxTotal_;
        emit DepositCapsUpdated(maxPerAccount_, maxTotal_);
    }

    /// @notice Pausing only stops new deposits. Claims and withdrawals keep working.
    function pauseDeposits() external onlyOwner {
        _pause();
    }

    function unpauseDeposits() external onlyOwner {
        _unpause();
    }
}
