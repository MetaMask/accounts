import { XrpAddressStruct } from './types.js';

describe('types', () => {
  describe('XrpAddressStruct', () => {
    it.each([
      'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      'rPEPPER7kfTD9w2To4CQk6UCfuHM9c6GDY',
    ])('is valid address: %s', (address) => {
      expect(() => XrpAddressStruct.assert(address)).not.toThrow();
    });

    it.each([
      // Empty or invalid input
      '',
      // Eth style address
      '0x1234',
      'not-an-address',
      // Too short (fewer than 25 chars total)
      'rHb9CJAWyB4rj91VRWn',
      // X-address (not supported)
      'XVPcpSm47b1CZkf5AkKM9a84dQHe3m4sBhsrA4XtnBECTAc',
    ])('rejects invalid address: %s', (address) => {
      expect(() => XrpAddressStruct.assert(address)).toThrow(
        `Expected a value of type \`XrpAddress\`, but received: \`"${address}"\``,
      );
    });
  });
});
