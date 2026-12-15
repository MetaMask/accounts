import SimpleKeyring from './index.js';

const keyring = new SimpleKeyring();

let accounts: Record<string, string>[] = [];

// Under TS6/7 type information, this chain is detected as a floating promise
// (main's TS 5.8 setup does not detect it, hence no directive there).
// eslint-disable-next-line @typescript-eslint/no-floating-promises
keyring
  .addAccounts(37)
  .then(async (newAddresses) => {
    accounts = newAddresses.map((address) => {
      return { address };
    });
    return keyring.serialize();
  })
  .then((privateKeys) => {
    privateKeys.forEach((privateKey, index) => {
      accounts[index]!.privateKey = privateKey; // eslint-disable-line @typescript-eslint/no-non-null-assertion
    });
  })
  .then(() => {
    const jsonAccounts = JSON.stringify(accounts, null, 2);
    console.log(jsonAccounts);
  });
