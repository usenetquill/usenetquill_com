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
    ['1.3.1', '2026-12-02', 'Links and corrections', ['Fuller terms of service and privacy policy. Sign-up asks you to accept them.', 'The vault contract source is verified on the Elysium explorer.', 'Source code on GitHub under the MIT licence.', 'Links to X, GitHub and the explorer.', 'The payment diagram on the home page now shows how vouchers work.']],
    ['1.3.0', '2026-12-01', 'Fixes after a full review', ['Agents outside the browser: authorise any agent address, and call the API from Node or another website.', 'The SDK has a price limit and works in Node.', 'Vouchers can be downloaded.', 'Withdrawals: finalize opens when it is ready, and replacing a pending one asks first.', 'The wallet reconnects after a reload and the network is checked before each transaction.', 'Fixed a bad request that could stop the server.']],
    ['1.2.0', '2026-12-01', 'Seller APIs and account security', ['Sellers can connect their own API.', 'Agent keys can be revoked in the dashboard.', 'Login limits, change password and delete account.', 'The status page runs real checks.']],
    ['1.1.0', '2026-12-01', 'Netquill APIs', ['Four paid Elysium data APIs: gas, address, token and transaction.']],
    ['1.0.0', '2026-12-01', 'Vault deployed on Elysium', ['NetquillVault deployed at 0x998623e312a8ED971A21FB06d5eFe93AD975c923.', 'Deposit caps: 1,000 USDC per account, 20,000 USDC in total.', 'Not audited.']]
  ],

  legal: {
    terms: ['Terms of Service', `<p>These terms apply to the Netquill website, dashboard, SDK and APIs at usenetquill.com. By creating an account or using the APIs, you agree to them.</p>
<h2>Who we are</h2><p>Netquill is run by the team behind <a href="https://x.com/usenetquill" target="_blank" rel="noopener">@usenetquill</a> on X. You can reach us through the <a href="/contact">contact form</a> or on X.</p>
<h2>Who can use it</h2><ul><li>You must be at least 18 years old.</li><li>You may not use Netquill if you are a sanctioned person or act for one, or if using it is illegal where you are.</li><li>You are responsible for complying with the laws that apply to you, including tax.</li></ul>
<h2>What Netquill does</h2><p>Netquill runs software that checks signed vouchers and records them, and can submit settlement transactions to the vault contract on Elysium. Your money is held by that contract, not by us. We cannot move it, freeze it or give it back to you. Only you can withdraw it, with your wallet.</p>
<h2>Risk</h2><p>The vault contract is new and has not been audited. You could lose everything you deposit. Blockchain transactions cannot be reversed. Do not deposit more than you can afford to lose.</p>
<h2>Your keys</h2><p>You are responsible for your wallet, password and agent keys. Anything signed with your keys is treated as authorised by you. We cannot recover a lost key, and passwords cannot be reset yet.</p>
<h2>Sellers</h2><p>If you sell access to your API, you are responsible for what it returns and for having the right to sell it. We may stop listing an endpoint that breaks these terms or the <a href="/legal?doc=restricted">restricted businesses</a> list.</p>
<h2>Fees</h2><p>See the <a href="/pricing">pricing page</a>. Fees are set in the contract and paid on settlement.</p>
<h2>No warranty</h2><p>Netquill is provided “as is”, without warranties of any kind. It may be unavailable, slow or wrong. The data our APIs return is not guaranteed to be accurate.</p>
<h2>Limitation of liability</h2><p>To the extent the law allows, we are not liable for any loss of funds, profits or data, or for indirect losses, arising from your use of Netquill, the contract, the network or third-party services.</p>
<h2>Closing accounts</h2><p>You can delete your account in the dashboard. We may suspend or close an account that breaks these terms. Money in the vault stays yours and can always be withdrawn with your wallet.</p>
<h2>Changes</h2><p>We may change these terms. The date at the top shows the latest version. Important changes are also announced on X. Using Netquill after a change means you accept it.</p>
<h2>No interest, no advice</h2><p>Collateral earns no interest. Nothing on this site is investment, legal or tax advice.</p>`],
    privacy: ['Privacy Policy', `<p>This policy explains what Netquill, run by the team behind <a href="https://x.com/usenetquill" target="_blank" rel="noopener">@usenetquill</a>, stores about you and why.</p>
<h2>What we store</h2><ul><li>Your name (if you give one), email address and a hashed password.</li><li>When you accepted these terms.</li><li>Your linked wallet address, vouchers and settlements.</li><li>If you sell: your API address, price and public name.</li><li>Messages you send through the contact form.</li><li>Server logs with IP addresses, to keep the site running and safe.</li></ul>
<h2>Why</h2><p>To run your account, check and settle payments, answer your messages, and protect the service from abuse. We do not sell your data and do not use it for advertising.</p>
<h2>Who else sees it</h2><ul><li>Elysium RPC providers receive the wallet addresses we look up.</li><li>When you pay a seller’s endpoint, the seller’s API receives the query parameters of your request, not your email.</li><li>Sellers you pay, and buyers who pay you, see your wallet address and your seller name if you set one. They do not see your email.</li><li>Your browser wallet (for example MetaMask) handles your transactions under its own policy.</li></ul>
<h2>How long</h2><p>Account data is kept until you delete your account. Copies in our backups are removed within 30 days after that. Vouchers and settlements may be kept longer while they can still be claimed. Server logs are kept for a limited time and then deleted.</p>
<h2>Keys</h2><p>Agent keys created in the dashboard stay in your browser and are not sent to us.</p>
<h2>Public data</h2><p>Deposits, withdrawals and settlements are public on the blockchain and cannot be deleted by anyone.</p>
<h2>Cookies</h2><p>One essential cookie keeps you signed in. Theme, agent keys and your wallet connection are kept in your browser’s local storage. We use no tracking or advertising cookies.</p>
<h2>Your choices</h2><p>You can see your data in the dashboard and delete your account there. For a copy of your data or anything else, <a href="/contact?topic=privacy">contact us</a>.</p>`],
    restricted: ['Restricted businesses', `<p>You may not use Netquill for:</p><ul><li>Anything illegal where you are.</li><li>Sanctioned persons, entities or countries.</li><li>Gambling without the required licences.</li><li>Malware, spam or attacks on other systems.</li><li>Content that exploits minors.</li></ul>`]
  }
};
