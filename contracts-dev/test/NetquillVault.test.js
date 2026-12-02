const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const U = (n) => ethers.parseUnits(String(n), 6);
const DAY = 24 * 3600;

async function deploy() {
  const [owner, treasury, alice, bob, carol, agent, stranger] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const vault = await (await ethers.getContractFactory("NetquillVault")).deploy(
    await usdc.getAddress(), owner.address, treasury.address, 50, DAY, 0, 0 // 0.5% fee, 1 day delay, no caps
  );
  for (const s of [alice, bob, carol]) {
    await usdc.mint(s.address, U(1000));
    await usdc.connect(s).approve(await vault.getAddress(), ethers.MaxUint256);
  }
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: "Netquill", version: "1", chainId, verifyingContract: await vault.getAddress() };
  const types = { Voucher: [{ name: "payer", type: "address" }, { name: "recipient", type: "address" }, { name: "cumulativeAmount", type: "uint256" }] };
  const sign = (signer, payer, recipient, cumulative) => {
    const v = { payer: payer.address ?? payer, recipient: recipient.address ?? recipient, cumulativeAmount: cumulative };
    return signer.signTypedData(domain, types, v).then((sig) => ({ v, sig }));
  };
  return { owner, treasury, alice, bob, carol, agent, stranger, usdc, vault, domain, types, sign };
}

describe("NetquillVault", () => {
  describe("deployment", () => {
    it("stores the settings", async () => {
      const { vault, usdc, owner, treasury } = await loadFixture(deploy);
      expect(await vault.token()).to.equal(await usdc.getAddress());
      expect(await vault.owner()).to.equal(owner.address);
      expect(await vault.feeRecipient()).to.equal(treasury.address);
      expect(await vault.feeBps()).to.equal(50);
      expect(await vault.withdrawalDelay()).to.equal(DAY);
    });
    it("rejects a fee above 1% and an out-of-range delay", async () => {
      const { usdc, owner, treasury } = await loadFixture(deploy);
      const F = await ethers.getContractFactory("NetquillVault");
      await expect(F.deploy(await usdc.getAddress(), owner.address, treasury.address, 101, DAY, 0, 0)).to.be.revertedWithCustomError(F, "FeeTooHigh");
      await expect(F.deploy(await usdc.getAddress(), owner.address, treasury.address, 50, 60, 0, 0)).to.be.revertedWithCustomError(F, "DelayOutOfRange");
    });
  });

  describe("collateral", () => {
    it("deposits and depositFor credit the right account", async () => {
      const { vault, alice, bob } = await loadFixture(deploy);
      await expect(vault.connect(alice).deposit(U(100))).to.emit(vault, "Deposited").withArgs(alice.address, alice.address, U(100));
      await vault.connect(alice).depositFor(bob.address, U(5));
      expect(await vault.collateral(alice.address)).to.equal(U(100));
      expect(await vault.collateral(bob.address)).to.equal(U(5));
    });
    it("withdrawal waits for the delay, then pays out", async () => {
      const { vault, usdc, alice } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await vault.connect(alice).requestWithdrawal(U(40));
      await expect(vault.connect(alice).finalizeWithdrawal()).to.be.revertedWithCustomError(vault, "WithdrawalNotReady");
      await time.increase(DAY);
      await expect(vault.connect(alice).finalizeWithdrawal()).to.emit(vault, "Withdrawn").withArgs(alice.address, U(40));
      expect(await vault.collateral(alice.address)).to.equal(U(60));
      expect(await usdc.balanceOf(alice.address)).to.equal(U(940));
    });
    it("cannot request more than the collateral, and can cancel", async () => {
      const { vault, alice } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(10));
      await expect(vault.connect(alice).requestWithdrawal(U(11))).to.be.revertedWithCustomError(vault, "AmountTooLarge");
      await vault.connect(alice).requestWithdrawal(U(10));
      await vault.connect(alice).cancelWithdrawal();
      await time.increase(DAY);
      await expect(vault.connect(alice).finalizeWithdrawal()).to.be.revertedWithCustomError(vault, "NoPendingWithdrawal");
    });
    it("collateral stays claimable during a pending withdrawal", async () => {
      const { vault, usdc, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      const { v, sig } = await sign(alice, alice, bob, U(70));
      await vault.connect(alice).requestWithdrawal(U(100));
      await vault.connect(bob).claim(v, sig);
      await time.increase(DAY);
      await vault.connect(alice).finalizeWithdrawal();
      expect(await usdc.balanceOf(alice.address)).to.equal(U(930)); // only 30 was left
    });
    it("pausing blocks deposits but not withdrawals or claims", async () => {
      const { vault, alice, bob, owner, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(50));
      await vault.connect(owner).pauseDeposits();
      await expect(vault.connect(alice).deposit(U(1))).to.be.revertedWithCustomError(vault, "EnforcedPause");
      const { v, sig } = await sign(alice, alice, bob, U(10));
      await vault.claim(v, sig);
      await vault.connect(alice).requestWithdrawal(U(40));
      await time.increase(DAY);
      await vault.connect(alice).finalizeWithdrawal();
    });
  });

  describe("deposit caps", () => {
    it("enforces the per-account cap", async () => {
      const { vault, owner, alice, bob } = await loadFixture(deploy);
      await vault.connect(owner).setDepositCaps(U(100), 0);
      await vault.connect(alice).deposit(U(60));
      await expect(vault.connect(alice).deposit(U(41))).to.be.revertedWithCustomError(vault, "DepositCapExceeded").withArgs(U(40));
      await vault.connect(alice).deposit(U(40));
      await expect(vault.connect(bob).depositFor(alice.address, U(1))).to.be.revertedWithCustomError(vault, "DepositCapExceeded");
      await vault.connect(bob).deposit(U(100)); // other accounts have their own allowance
    });
    it("enforces the total cap and frees room after payouts and withdrawals", async () => {
      const { vault, owner, alice, bob, carol, sign } = await loadFixture(deploy);
      await vault.connect(owner).setDepositCaps(0, U(150));
      await vault.connect(alice).deposit(U(100));
      await expect(vault.connect(bob).deposit(U(51))).to.be.revertedWithCustomError(vault, "DepositCapExceeded").withArgs(U(50));
      await vault.connect(bob).deposit(U(50));
      expect(await vault.totalCollateral()).to.equal(U(150));
      const { v, sig } = await sign(alice, alice, carol, U(30));
      await vault.claim(v, sig); // 30 leaves the vault
      expect(await vault.totalCollateral()).to.equal(U(120));
      await vault.connect(bob).requestWithdrawal(U(20));
      await time.increase(DAY);
      await vault.connect(bob).finalizeWithdrawal();
      expect(await vault.totalCollateral()).to.equal(U(100));
      await vault.connect(carol).deposit(U(50)); // fits again
    });
    it("totalCollateral matches the token balance after netting with fees", async () => {
      const { vault, usdc, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await vault.connect(bob).deposit(U(100));
      const ab = await sign(alice, alice, bob, U(40));
      const ba = await sign(bob, bob, alice, U(27));
      await vault.settlePair(ab.v, ab.sig, ba.v, ba.sig);
      expect(await vault.totalCollateral()).to.equal(await usdc.balanceOf(await vault.getAddress()));
    });
    it("only the owner can change caps, and caps never touch existing balances", async () => {
      const { vault, owner, alice, stranger } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(500));
      await expect(vault.connect(stranger).setDepositCaps(1, 1)).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
      await expect(vault.connect(owner).setDepositCaps(U(10), U(10))).to.emit(vault, "DepositCapsUpdated").withArgs(U(10), U(10));
      expect(await vault.collateral(alice.address)).to.equal(U(500));
      await vault.connect(alice).requestWithdrawal(U(500)); // withdrawals still work above the cap
    });
  });

  describe("claims", () => {
    it("pays the recipient minus the fee, and the fee to the treasury", async () => {
      const { vault, usdc, alice, bob, treasury, stranger, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      const { v, sig } = await sign(alice, alice, bob, U(20));
      await expect(vault.connect(stranger).claim(v, sig)).to.emit(vault, "Claimed").withArgs(alice.address, bob.address, U(20), U(20), U("0.1"), 0);
      expect(await usdc.balanceOf(bob.address)).to.equal(U(1000) + U("19.9"));
      expect(await usdc.balanceOf(treasury.address)).to.equal(U("0.1"));
      expect(await vault.settled(alice.address, bob.address)).to.equal(U(20));
    });
    it("vouchers are cumulative: replays pay nothing, newer vouchers pay the difference", async () => {
      const { vault, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      const first = await sign(alice, alice, bob, U(10));
      await vault.claim(first.v, first.sig);
      await expect(vault.claim(first.v, first.sig)).to.be.revertedWithCustomError(vault, "NothingOwed");
      const second = await sign(alice, alice, bob, U(25));
      await expect(vault.claim(second.v, second.sig)).to.emit(vault, "Claimed").withArgs(alice.address, bob.address, U(25), U(15), U("0.075"), 0);
    });
    it("pays what is available and keeps the rest owed", async () => {
      const { vault, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(30));
      const { v, sig } = await sign(alice, alice, bob, U(50));
      await expect(vault.claim(v, sig)).to.emit(vault, "Claimed").withArgs(alice.address, bob.address, U(50), U(30), U("0.15"), U(20));
      await vault.connect(alice).deposit(U(20));
      await vault.claim(v, sig);
      expect(await vault.settled(alice.address, bob.address)).to.equal(U(50));
    });
    it("rejects forged, tampered and wrong-domain signatures", async () => {
      const { vault, alice, bob, stranger, sign, types } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      const forged = await sign(stranger, alice, bob, U(10));
      await expect(vault.claim(forged.v, forged.sig)).to.be.revertedWithCustomError(vault, "InvalidSignature");
      const good = await sign(alice, alice, bob, U(10));
      await expect(vault.claim({ ...good.v, cumulativeAmount: U(99) }, good.sig)).to.be.revertedWithCustomError(vault, "InvalidSignature");
      await expect(vault.claim({ ...good.v, recipient: stranger.address }, good.sig)).to.be.revertedWithCustomError(vault, "InvalidSignature");
      const otherDomain = { name: "Netquill", version: "1", chainId: 1, verifyingContract: await vault.getAddress() };
      const wrongChain = await alice.signTypedData(otherDomain, types, good.v);
      await expect(vault.claim(good.v, wrongChain)).to.be.revertedWithCustomError(vault, "InvalidSignature");
    });
    it("rejects paying yourself", async () => {
      const { vault, alice, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(10));
      const { v, sig } = await sign(alice, alice, alice, U(1));
      await expect(vault.claim(v, sig)).to.be.revertedWithCustomError(vault, "NotPair");
    });
  });

  describe("agent signers", () => {
    it("an authorised agent key can sign for the account", async () => {
      const { vault, usdc, alice, bob, agent, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await expect(vault.connect(alice).authorizeSigner(agent.address)).to.emit(vault, "SignerAuthorized");
      const { v, sig } = await sign(agent, alice, bob, U(5));
      await vault.claim(v, sig);
      expect(await usdc.balanceOf(bob.address)).to.equal(U(1000) + U("4.975"));
    });
    it("an agent key cannot be taken over by another account", async () => {
      const { vault, alice, bob, agent } = await loadFixture(deploy);
      await vault.connect(alice).authorizeSigner(agent.address);
      await expect(vault.connect(bob).authorizeSigner(agent.address)).to.be.revertedWithCustomError(vault, "SignerTaken");
      await expect(vault.connect(bob).revokeSigner(agent.address)).to.be.revertedWithCustomError(vault, "NotYourSigner");
    });
    it("revocation only takes effect after the delay, so sellers can still claim", async () => {
      const { vault, alice, bob, agent, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await vault.connect(alice).authorizeSigner(agent.address);
      const early = await sign(agent, alice, bob, U(5));
      await vault.connect(alice).revokeSigner(agent.address);
      await vault.claim(early.v, early.sig); // still valid during the window
      await time.increase(DAY);
      const late = await sign(agent, alice, bob, U(9));
      await expect(vault.claim(late.v, late.sig)).to.be.revertedWithCustomError(vault, "InvalidSignature");
    });
  });

  describe("netting", () => {
    it("offsets two-way debts and moves only the net (40 vs 27 -> 13)", async () => {
      const { vault, usdc, alice, bob, treasury, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await vault.connect(bob).deposit(U(100));
      const ab = await sign(alice, alice, bob, U(40));
      const ba = await sign(bob, bob, alice, U(27));
      const tx = vault.settlePair(ab.v, ab.sig, ba.v, ba.sig);
      await expect(tx).to.emit(vault, "Offset").withArgs(alice.address, bob.address, U(27));
      await expect(tx).to.emit(vault, "Claimed").withArgs(alice.address, bob.address, U(40), U(13), U("0.065"), 0);
      expect(await vault.collateral(alice.address)).to.equal(U(87));
      expect(await vault.collateral(bob.address)).to.equal(U(100));
      expect(await vault.settled(alice.address, bob.address)).to.equal(U(40));
      expect(await vault.settled(bob.address, alice.address)).to.equal(U(27));
      expect(await usdc.balanceOf(treasury.address)).to.equal(U("0.065")); // fee only on the 13
      await expect(vault.settlePair(ab.v, ab.sig, ba.v, ba.sig)).to.be.revertedWithCustomError(vault, "NothingOwed");
    });
    it("works in either direction and with partially settled history", async () => {
      const { vault, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(alice).deposit(U(100));
      await vault.connect(bob).deposit(U(100));
      const ab1 = await sign(alice, alice, bob, U(10));
      await vault.claim(ab1.v, ab1.sig);
      const ab2 = await sign(alice, alice, bob, U(15)); // 5 more owed
      const ba = await sign(bob, bob, alice, U(12));
      await vault.settlePair(ab2.v, ab2.sig, ba.v, ba.sig); // bob pays alice 7
      expect(await vault.collateral(bob.address)).to.equal(U(93));
      expect(await vault.settled(bob.address, alice.address)).to.equal(U(12));
      expect(await vault.settled(alice.address, bob.address)).to.equal(U(15));
    });
    it("still applies the offset when the debtor has no collateral for the net", async () => {
      const { vault, alice, bob, sign } = await loadFixture(deploy);
      await vault.connect(bob).deposit(U(5));
      const ab = await sign(alice, alice, bob, U(30));
      const ba = await sign(bob, bob, alice, U(10));
      await vault.settlePair(ab.v, ab.sig, ba.v, ba.sig);
      expect(await vault.settled(alice.address, bob.address)).to.equal(U(10));
      expect(await vault.settled(bob.address, alice.address)).to.equal(U(10));
      expect(await vault.collateral(bob.address)).to.equal(U(5)); // bob's debt was offset, not paid in cash
    });
    it("rejects mismatched pairs", async () => {
      const { vault, alice, bob, carol, sign } = await loadFixture(deploy);
      const ab = await sign(alice, alice, bob, U(1));
      const ca = await sign(carol, carol, alice, U(1));
      await expect(vault.settlePair(ab.v, ab.sig, ca.v, ca.sig)).to.be.revertedWithCustomError(vault, "NotPair");
    });
  });

  describe("admin", () => {
    it("only the owner can change settings, within limits", async () => {
      const { vault, owner, stranger, treasury } = await loadFixture(deploy);
      await expect(vault.connect(stranger).setFee(10, treasury.address)).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
      await expect(vault.connect(owner).setFee(101, treasury.address)).to.be.revertedWithCustomError(vault, "FeeTooHigh");
      await vault.connect(owner).setFee(25, treasury.address);
      expect(await vault.feeBps()).to.equal(25);
      await expect(vault.connect(owner).setWithdrawalDelay(31 * DAY)).to.be.revertedWithCustomError(vault, "DelayOutOfRange");
    });
    it("the owner has no function that moves user funds", async () => {
      const { vault } = await loadFixture(deploy);
      const fns = vault.interface.fragments.filter((f) => f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure").map((f) => f.name).sort();
      expect(fns).to.deep.equal(["acceptOwnership", "authorizeSigner", "cancelWithdrawal", "claim", "deposit", "depositFor", "finalizeWithdrawal", "pauseDeposits", "renounceOwnership", "requestWithdrawal", "revokeSigner", "setDepositCaps", "setFee", "setWithdrawalDelay", "settlePair", "transferOwnership", "unpauseDeposits"]);
    });
  });
});
