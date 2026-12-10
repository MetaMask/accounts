import type { Extends } from '@metamask/keyring-utils';
import { expectTrue } from '@metamask/keyring-utils';

import type { KeyringAccount } from '../api/index.js';
import type { XrpAccount } from './types.js';

// `XrpAccount` extends `KeyringAccount`
expectTrue<Extends<XrpAccount, KeyringAccount>>();
