import type { Extends } from '@metamask/keyring-utils';
import { expectTrue } from '@metamask/keyring-utils';

import type { KeyringAccount } from '../api';
import type { XrpAccount } from './types';

// `XrpAccount` extends `KeyringAccount`
expectTrue<Extends<XrpAccount, KeyringAccount>>();
