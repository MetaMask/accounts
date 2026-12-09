import { delay } from '../utils';
import type { SpeculosClient } from './client';
import type { DeviceModel } from './constants';

/** Screen actions for approving, rejecting, or navigating on-screen prompts. */
export type DeviceInteraction = {
  /** Approve a transaction on the device screen. */
  approveTransaction(): Promise<void>;
  /** Approve a personal message or typed signing request. */
  approveSigning(): Promise<void>;
  /** Reject a transaction on the device screen. */
  rejectTransaction(): Promise<void>;
  /** Approve a blind signing request, scrolling through review screens. */
  approveBlindSigning(scrollCount?: number): Promise<void>;
  /** Enable blind signing in the Ethereum app settings. */
  enableBlindSigning(): Promise<void>;
  /** Navigate back to the main menu. */
  navigateToMainMenu(): Promise<void>;
};

type Button = 'left' | 'right' | 'both';

const DEFAULT_BLIND_SIGNING_SCROLL_COUNT = 4;

const TX_REVIEW_SCREEN_COUNT = 6;
const SIGNING_REVIEW_SCREEN_COUNT = 2;
const BLIND_SIGNING_SETTINGS_SCREEN_COUNT = 6;

const BUTTON_PRESS_DELAY_MS = 500;
const BUTTON_TRANSITION_DELAY_MS = 800;
const REJECT_NAVIGATION_DELAY_MS = 300;
const SETTINGS_SCROLL_DELAY_MS = 200;
const NAVIGATION_DELAY_MS = 400;

const TOUCH_TX_REVIEW_SWIPE_COUNT = 3;
const TOUCH_SIGNING_REVIEW_SWIPE_COUNT = 2;
const SWIPE_DISTANCE_PX = 10;
const SWIPE_DURATION_SECONDS = 0.5;
const TOUCH_TRANSITION_DELAY_MS = 800;
const BLIND_SIGNING_SWIPE_DELAY_MS = 300;
const TAP_SETTLE_DELAY_MS = 500;
const TAP_DURATION_SECONDS = 0.1;
const CONFIRM_HOLD_SECONDS = 3.0;

type TouchButtonKey =
  | 'confirmButton'
  | 'reviewConfirmButton'
  | 'reviewRejectButton'
  | 'backButton';

/** Button-based interaction for Nano S+ and Nano X. */
export class NanoInteraction implements DeviceInteraction {
  readonly #client: SpeculosClient;

  constructor(client: SpeculosClient) {
    this.#client = client;
  }

  async #press(button: Button, delayMs: number): Promise<void> {
    await this.#client.pressButton(button);
    await delay(delayMs);
  }

  async #pressRepeated(
    button: Button,
    count: number,
    delayMs: number,
  ): Promise<void> {
    for (let step = 0; step < count; step++) {
      await this.#press(button, delayMs);
    }
  }

  async approveTransaction(): Promise<void> {
    await this.#pressRepeated(
      'right',
      TX_REVIEW_SCREEN_COUNT,
      BUTTON_PRESS_DELAY_MS,
    );
    await this.#press('both', BUTTON_PRESS_DELAY_MS);
  }

  async approveSigning(): Promise<void> {
    await this.#pressRepeated(
      'right',
      SIGNING_REVIEW_SCREEN_COUNT,
      BUTTON_PRESS_DELAY_MS,
    );
    await this.#press('both', BUTTON_PRESS_DELAY_MS);
  }

  async approveBlindSigning(
    scrollCount = DEFAULT_BLIND_SIGNING_SCROLL_COUNT,
  ): Promise<void> {
    await this.#press('both', BUTTON_TRANSITION_DELAY_MS);
    await this.#pressRepeated('right', scrollCount, BUTTON_PRESS_DELAY_MS);
    await this.#press('both', BUTTON_PRESS_DELAY_MS);
  }

  async rejectTransaction(): Promise<void> {
    await this.#press('right', REJECT_NAVIGATION_DELAY_MS);
    await this.#press('both', BUTTON_PRESS_DELAY_MS);
  }

  async enableBlindSigning(): Promise<void> {
    await this.#press('both', BUTTON_TRANSITION_DELAY_MS);
    await this.#press('right', NAVIGATION_DELAY_MS);
    await this.#press('both', BUTTON_TRANSITION_DELAY_MS);
    await this.#press('both', BUTTON_TRANSITION_DELAY_MS);
    await this.#pressRepeated(
      'right',
      BLIND_SIGNING_SETTINGS_SCREEN_COUNT,
      SETTINGS_SCROLL_DELAY_MS,
    );
    await this.#press('both', BUTTON_PRESS_DELAY_MS);
    await this.#press('left', NAVIGATION_DELAY_MS);
  }

  async navigateToMainMenu(): Promise<void> {
    await this.#press('left', NAVIGATION_DELAY_MS);
  }
}

/** Touch-based interaction for Stax and Flex. */
export class TouchInteraction implements DeviceInteraction {
  readonly #client: SpeculosClient;

  readonly #model: DeviceModel;

  constructor(client: SpeculosClient, model: DeviceModel) {
    this.#client = client;
    this.#model = model;
  }

  async #tapButton(
    key: TouchButtonKey,
    durationSeconds: number,
  ): Promise<void> {
    const button = this.#model[key];
    if (!button) {
      throw new Error(
        `Device model "${this.#model.id}" does not define ${key} coordinates`,
      );
    }
    await this.#client.fingerTap(button.x, button.y, durationSeconds);
  }

  async swipeLeft(): Promise<void> {
    const { width, height } = this.#model.screenSize;
    const centerX = width / 2;
    const centerY = height / 2;
    await this.#client.fingerSwipe(
      centerX,
      centerY,
      centerX - SWIPE_DISTANCE_PX,
      centerY,
      SWIPE_DURATION_SECONDS,
    );
    await delay(TOUCH_TRANSITION_DELAY_MS);
  }

  async tapConfirm(holdSeconds = CONFIRM_HOLD_SECONDS): Promise<void> {
    await this.#tapButton('reviewConfirmButton', holdSeconds);
  }

  async tapReject(): Promise<void> {
    await this.#tapButton('reviewRejectButton', TAP_DURATION_SECONDS);
  }

  async tapBack(): Promise<void> {
    await this.#tapButton('backButton', TAP_DURATION_SECONDS);
  }

  async approveTransaction(): Promise<void> {
    for (let step = 0; step < TOUCH_TX_REVIEW_SWIPE_COUNT; step++) {
      await this.swipeLeft();
    }
    await this.tapConfirm();
    await delay(TAP_SETTLE_DELAY_MS);
  }

  async approveSigning(): Promise<void> {
    for (let step = 0; step < TOUCH_SIGNING_REVIEW_SWIPE_COUNT; step++) {
      await this.swipeLeft();
    }
    await this.tapConfirm();
    await delay(TAP_SETTLE_DELAY_MS);
  }

  async approveBlindSigning(
    scrollCount = DEFAULT_BLIND_SIGNING_SCROLL_COUNT,
  ): Promise<void> {
    await this.#tapButton('confirmButton', TAP_DURATION_SECONDS);
    await delay(TOUCH_TRANSITION_DELAY_MS);

    for (let step = 0; step < scrollCount; step++) {
      await this.swipeLeft();
      await delay(BLIND_SIGNING_SWIPE_DELAY_MS);
    }
    await this.tapConfirm();
    await delay(TAP_SETTLE_DELAY_MS);
  }

  async rejectTransaction(): Promise<void> {
    await this.tapReject();
    await delay(TAP_SETTLE_DELAY_MS);
  }

  /** No-op for NBGL devices: blind signing is pre-enabled via NVRAM. */
  async enableBlindSigning(): Promise<void> {
    console.log(
      '[DeviceInteraction] Blind signing pre-enabled via NVRAM for NBGL device',
    );
  }

  async navigateToMainMenu(): Promise<void> {
    await this.tapBack();
    await delay(NAVIGATION_DELAY_MS);
  }
}

export function createDeviceInteraction(
  client: SpeculosClient,
  model: DeviceModel,
): DeviceInteraction {
  if (model.interactionType === 'touch') {
    return new TouchInteraction(client, model);
  }
  return new NanoInteraction(client);
}
