/* Site content. Everything here must be true: people decide whether to deposit money based on it. */
window.NQ_CONTENT = {
  solutions: {
    'api-providers': {
      title: 'API providers', h1: 'Charge per request in USDC',
      lead: 'Put a price on an endpoint. Agents pay with a signed voucher, and you settle many payments in one transaction.',
      points: [
        ['Small prices', 'There is no transaction per request, so a price of a fraction of a cent can make sense.'],
        ['Checked first', 'Netquill checks the signature and the payer’s available collateral before it accepts a voucher.'],
        ['Keep your vouchers', 'Download the vouchers you received from the dashboard. Anyone who has one can submit it to the vault contract, even if our server is offline.']
      ],
      steps: ['Link your wallet in the dashboard.', 'Add your API address and a price.', 'Settle what you are owed.']
    },
    'agent-builders': {
      title: 'Agent builders', h1: 'Let an agent pay from a capped balance',
      lead: 'Deposit collateral, authorise a key for your agent, and let it sign vouchers for paid requests.',
      points: [
        ['Limited exposure', 'An agent key can spend only the collateral in your vault account, not the rest of your wallet.'],
        ['Revocable', 'You can revoke a key. Vouchers it already signed stay valid for 24 hours so sellers can claim them.'],
        ['Same request flow', 'A 402 response, a signature, and a retry.']
      ],
      steps: ['Deposit USDC into the vault.', 'Authorise an agent key.', 'Pay with the SDK.']
    }
  },

  changelog: [
    ['1.3.1', '2026-12-02', 'Links and corrections', ['Source code on GitHub under the MIT licence.', 'Links to X, GitHub and the explorer.', 'The payment diagram on the home page now shows how vouchers work.']],
    ['1.3.0', '2026-12-01', 'Fixes after a full review', ['Agents outside the browser: authorise any agent address, and call the API from Node or another website.', 'The SDK has a price limit and works in Node.', 'Vouchers can be downloaded.', 'Withdrawals: finalize opens when it is ready, and replacing a pending one asks first.', 'The wallet reconnects after a reload and the network is checked before each transaction.', 'Fixed a bad request that could stop the server.']],
    ['1.2.0', '2026-12-01', 'Seller APIs and account security', ['Sellers can connect their own API.', 'Agent keys can be revoked in the dashboard.', 'Login limits, change password and delete account.', 'The status page runs real checks.']],
    ['1.1.0', '2026-12-01', 'Netquill APIs', ['Four paid Elysium data APIs: gas, address, token and transaction.']],
    ['1.0.0', '2026-12-01', 'Vault deployed on Elysium', ['NetquillVault deployed at 0x998623e312a8ED971A21FB06d5eFe93AD975c923.', 'Deposit caps: 1,000 USDC per account, 20,000 USDC in total.', 'Not audited.']]
  ],

  legal: {
    terms: ['Terms of Service', `<p>These terms apply to the Netquill website, dashboard and APIs.</p>
<h2>Risk</h2><p>The vault contract is new and has not been audited. You could lose everything you deposit. Do not deposit more than you can afford to lose.</p>
<h2>Your keys</h2><p>You are responsible for your wallet, password and agent keys. Anything signed with your keys is treated as authorised by you.</p>
<h2>Fees</h2><p>See the <a href="/pricing">pricing page</a>. Blockchain transactions cannot be reversed.</p>
<h2>Acceptable use</h2><p>See <a href="/legal?doc=restricted">restricted businesses</a>.</p>
<h2>No interest, no advice</h2><p>Collateral earns no interest. Nothing on this site is investment advice.</p>`],
    privacy: ['Privacy Policy', `<h2>What we store</h2><ul><li>Your name, email address and a hashed password.</li><li>Your linked wallet address, vouchers and settlements.</li><li>If you sell: your API address, price and public name.</li><li>Server logs with IP addresses, to keep the site running and safe.</li><li>Messages you send through the contact form.</li></ul>
<h2>Keys</h2><p>Agent keys created in the dashboard stay in your browser and are not sent to us.</p>
<h2>Public data</h2><p>Deposits, withdrawals and settlements are public on the blockchain and cannot be deleted.</p>
<h2>Cookies</h2><p>One essential cookie keeps you signed in. Theme and agent keys are kept in your browser’s local storage.</p>
<h2>Requests</h2><p>You can delete your account in the dashboard. For anything else about your data, <a href="/contact?topic=privacy">contact us</a>.</p>`],
    restricted: ['Restricted businesses', `<p>You may not use Netquill for:</p><ul><li>Anything illegal where you are.</li><li>Sanctioned persons, entities or countries.</li><li>Gambling without the required licences.</li><li>Malware, spam or attacks on other systems.</li><li>Content that exploits minors.</li></ul>`]
  }
};
