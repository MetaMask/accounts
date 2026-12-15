export enum Architecture {
  Amd64 = 'amd64',
  Arm64 = 'arm64',
}

export enum Platform {
  Linux = 'linux',
}

export type SpeculosupOptions = {
  /** Custom cache directory. */
  cacheDir?: string;
  /** Target platform. */
  platform?: Platform;
  /** Target architecture. */
  arch?: Architecture;
};
