import type { Extends } from '@metamask/keyring-utils';
import { expectTrue } from '@metamask/keyring-utils';

import type { XrpAccount } from './types';
import type { KeyringAccount } from '../api';

// `XrpAccount` extends `KeyringAccount`
expectTrue<Extends<XrpAccount, KeyringAccount>>();
