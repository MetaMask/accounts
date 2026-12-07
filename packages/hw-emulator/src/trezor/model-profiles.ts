export type TrezorModel = 'T1B1' | 'T2T1' | 'T3B1' | 'T3T1' | 'T3W1';
export type Interaction = 'button' | 'touch';

export type PressAction =
  | 'press-yes'
  | 'press-no'
  | { click: { x: number; y: number } };

export type ModelProfile = {
  model: TrezorModel;
  interaction: Interaction;
  layout: 'oled-128x64' | 'touch-240x280';
  confirm: PressAction;
  reject: PressAction;
  /** Swipe direction used to scroll through long transaction summaries. */
  scrollApproach?: 'swipe-up' | 'swipe-down';
};

/** Screen midpoint X: the centered confirm/reject button column. */
const TOUCH_CONFIRM_X = 240 / 2;

/** Lower confirm button Y on the 240×280 touchscreen. */
const TOUCH_CONFIRM_Y = 200;

/** Upper reject button Y on the 240×280 touchscreen. */
const TOUCH_REJECT_Y = 40;

function touchProfile(model: TrezorModel): ModelProfile {
  return {
    model,
    interaction: 'touch',
    layout: 'touch-240x280',
    confirm: { click: { x: TOUCH_CONFIRM_X, y: TOUCH_CONFIRM_Y } },
    reject: { click: { x: TOUCH_CONFIRM_X, y: TOUCH_REJECT_Y } },
    scrollApproach: 'swipe-up',
  };
}

/**
 * Per-model device-interaction config.
 *
 * Touch coords are firmware-layout-dependent: T2T1 is validated against
 * trezor-user-env; the T3* Safe 5 family is best-effort and may need tuning if
 * a firmware bump moves the confirm button (spec §12.2 R2).
 */
export const MODEL_PROFILES: Record<TrezorModel, ModelProfile> = {
  T1B1: {
    model: 'T1B1',
    interaction: 'button',
    layout: 'oled-128x64',
    confirm: 'press-yes',
    reject: 'press-no',
  },
  T2T1: touchProfile('T2T1'),
  T3B1: touchProfile('T3B1'),
  T3T1: touchProfile('T3T1'),
  T3W1: touchProfile('T3W1'),
};
