import { clamp, createDefaultViewerState, LIMITS, type ViewerState } from './types';
import {
  cloneQualitySettings,
  QUALITY_PRESETS,
  type AaSamples,
  type QualityPreset,
  type QualitySettings,
  type QualityTier,
} from './quality';

type NumericKey = 'polarOffsetDeg' | 'power' | 'iterations';
type AnimatedKey = 'polarOffsetDeg' | 'power';

const POLAR_SPEED_DEG_PER_SECOND = 18;
const POWER_SPEED_UNITS_PER_SECOND = 1.4;
const MAX_ANIMATION_DELTA_SECONDS = 0.1;

interface ControlBinding {
  key: NumericKey;
  range: HTMLInputElement;
  number: HTMLInputElement;
  min: number;
  max: number;
  integer: boolean;
}

interface ViewerControlsOptions {
  initialQualityTier: QualityTier;
  initialQuality: Readonly<QualitySettings>;
  automaticallySelected: boolean;
  onQualityChange: (quality: Readonly<QualitySettings>) => void;
}

export class ViewerControls {
  private readonly panel = getElement<HTMLElement>('control-panel');
  private readonly toggleButton = getElement<HTMLButtonElement>('panel-toggle');
  private readonly bindings: ControlBinding[];
  private readonly animationButtons: Record<AnimatedKey, HTMLButtonElement>;
  private readonly qualityPreset = getElement<HTMLSelectElement>('quality-preset');
  private readonly qualityAutoBadge = getElement<HTMLElement>('quality-auto-badge');
  private readonly resolutionRange = getElement<HTMLInputElement>('quality-resolution');
  private readonly resolutionOutput = getElement<HTMLOutputElement>(
    'quality-resolution-output',
  );
  private readonly aaSelect = getElement<HTMLSelectElement>('quality-aa');
  private readonly rayStepsRange = getElement<HTMLInputElement>('quality-ray-steps');
  private readonly rayStepsOutput = getElement<HTMLOutputElement>(
    'quality-ray-steps-output',
  );
  private readonly shadowStepsRange = getElement<HTMLInputElement>('quality-shadow-steps');
  private readonly shadowStepsOutput = getElement<HTMLOutputElement>(
    'quality-shadow-steps-output',
  );
  private readonly aoSamplesRange = getElement<HTMLInputElement>('quality-ao-samples');
  private readonly aoSamplesOutput = getElement<HTMLOutputElement>(
    'quality-ao-samples-output',
  );
  private readonly animated = {
    polarOffsetDeg: false,
    power: false,
  };
  private powerDirection: 1 | -1 = 1;
  private animationFrame = 0;
  private lastAnimationTime: number | null = null;
  private qualitySettings: QualitySettings;
  private activeQualityPreset: QualityPreset;

  constructor(
    private readonly state: ViewerState,
    private readonly onChange: () => void,
    private readonly options: ViewerControlsOptions,
  ) {
    this.qualitySettings = cloneQualitySettings(options.initialQuality);
    this.activeQualityPreset = options.initialQualityTier;
    this.bindings = [
      this.createBinding(
        'polarOffsetDeg',
        'polar-range',
        'polar-number',
        LIMITS.polarOffsetDeg,
        true,
      ),
      this.createBinding('power', 'power-range', 'power-number', LIMITS.power, false),
      this.createBinding(
        'iterations',
        'iterations-range',
        'iterations-number',
        LIMITS.iterations,
        true,
      ),
    ];
    this.animationButtons = {
      polarOffsetDeg: getElement<HTMLButtonElement>('polar-animation-button'),
      power: getElement<HTMLButtonElement>('power-animation-button'),
    };

    this.toggleButton.addEventListener('click', this.togglePanel);
    this.animationButtons.polarOffsetDeg.addEventListener('click', () => {
      this.toggleAnimation('polarOffsetDeg');
    });
    this.animationButtons.power.addEventListener('click', () => {
      this.toggleAnimation('power');
    });
    this.qualityPreset.addEventListener('change', this.selectQualityPreset);
    this.resolutionRange.addEventListener('input', this.updateDetailedQuality);
    this.aaSelect.addEventListener('change', this.updateDetailedQuality);
    this.rayStepsRange.addEventListener('input', this.updateDetailedQuality);
    this.shadowStepsRange.addEventListener('input', this.updateDetailedQuality);
    this.aoSamplesRange.addEventListener('input', this.updateDetailedQuality);
    getElement<HTMLButtonElement>('reset-button').addEventListener('click', this.reset);
    this.sync();
    this.syncQualityControls();
    this.qualityAutoBadge.hidden = !options.automaticallySelected;
  }

  sync(): void {
    for (const binding of this.bindings) {
      const value = this.state[binding.key];
      const formatted = binding.integer ? String(Math.round(value)) : this.formatDecimal(value);
      binding.range.value = formatted;
      binding.number.value = formatted;
    }
  }

  private createBinding(
    key: NumericKey,
    rangeId: string,
    numberId: string,
    limits: { readonly min: number; readonly max: number },
    integer: boolean,
  ): ControlBinding {
    const binding: ControlBinding = {
      key,
      range: getElement<HTMLInputElement>(rangeId),
      number: getElement<HTMLInputElement>(numberId),
      min: limits.min,
      max: limits.max,
      integer,
    };

    binding.range.addEventListener('input', () => {
      this.commitValue(binding, binding.range.valueAsNumber);
    });

    binding.number.addEventListener('change', () => {
      this.commitValue(binding, binding.number.valueAsNumber);
    });

    binding.number.addEventListener('blur', () => {
      this.commitValue(binding, binding.number.valueAsNumber);
    });

    binding.number.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') binding.number.blur();
      if (event.key === 'Escape') {
        this.sync();
        binding.number.blur();
      }
    });

    return binding;
  }

  private commitValue(binding: ControlBinding, rawValue: number): void {
    if (!Number.isFinite(rawValue)) {
      this.sync();
      return;
    }

    const bounded = clamp(rawValue, binding.min, binding.max);
    const value = binding.integer ? Math.round(bounded) : Math.round(bounded * 10) / 10;
    if (this.state[binding.key] !== value) {
      this.state[binding.key] = value;
      this.onChange();
    }
    this.sync();
  }

  private readonly togglePanel = (): void => {
    const isCollapsed = this.panel.dataset.collapsed === 'true';
    this.panel.dataset.collapsed = String(!isCollapsed);
    this.toggleButton.setAttribute('aria-expanded', String(isCollapsed));
    this.toggleButton.setAttribute(
      'aria-label',
      isCollapsed ? 'Collapse controls' : 'Expand controls',
    );
  };

  private readonly reset = (): void => {
    this.stopAllAnimations();
    Object.assign(this.state, createDefaultViewerState());
    this.sync();
    this.onChange();
  };

  private readonly selectQualityPreset = (): void => {
    const preset = this.qualityPreset.value as QualityPreset;
    this.clearAutomaticSelection();

    if (preset === 'custom') {
      this.activeQualityPreset = 'custom';
      this.syncQualityControls();
      return;
    }

    this.activeQualityPreset = preset;
    this.qualitySettings = cloneQualitySettings(QUALITY_PRESETS[preset]);
    this.syncQualityControls();
    this.options.onQualityChange(this.qualitySettings);
  };

  private readonly updateDetailedQuality = (): void => {
    const aaSamples = Number(this.aaSelect.value);
    this.qualitySettings = {
      resolutionScale: this.resolutionRange.valueAsNumber / 100,
      aaSamples: isAaSamples(aaSamples) ? aaSamples : 1,
      raySteps: Math.round(this.rayStepsRange.valueAsNumber),
      shadowSteps: Math.round(this.shadowStepsRange.valueAsNumber),
      aoSamples: Math.round(this.aoSamplesRange.valueAsNumber),
    };
    this.activeQualityPreset = 'custom';
    this.clearAutomaticSelection();
    this.syncQualityControls();
    this.options.onQualityChange(this.qualitySettings);
  };

  private syncQualityControls(): void {
    const resolutionPercent = Math.round(this.qualitySettings.resolutionScale * 100);
    this.qualityPreset.value = this.activeQualityPreset;
    this.resolutionRange.value = String(resolutionPercent);
    this.resolutionOutput.value = `${resolutionPercent}%`;
    this.aaSelect.value = String(this.qualitySettings.aaSamples);
    this.rayStepsRange.value = String(this.qualitySettings.raySteps);
    this.rayStepsOutput.value = String(this.qualitySettings.raySteps);
    this.shadowStepsRange.value = String(this.qualitySettings.shadowSteps);
    this.shadowStepsOutput.value = String(this.qualitySettings.shadowSteps);
    this.aoSamplesRange.value = String(this.qualitySettings.aoSamples);
    this.aoSamplesOutput.value = String(this.qualitySettings.aoSamples);
  }

  private clearAutomaticSelection(): void {
    this.qualityAutoBadge.hidden = true;
  }

  private toggleAnimation(key: AnimatedKey): void {
    const isStarting = !this.animated[key];
    this.animated[key] = isStarting;

    if (key === 'power' && isStarting) {
      this.state.power = LIMITS.power.min;
      this.powerDirection = 1;
      this.sync();
      this.onChange();
    }

    this.syncAnimationButton(key);

    if (isStarting) {
      this.startAnimationLoop();
    } else if (!this.hasActiveAnimation()) {
      this.stopAnimationLoop();
    }
  }

  private startAnimationLoop(): void {
    if (this.animationFrame !== 0) return;
    this.lastAnimationTime = null;
    this.animationFrame = requestAnimationFrame(this.updateAnimations);
  }

  private stopAnimationLoop(): void {
    if (this.animationFrame !== 0) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
    this.lastAnimationTime = null;
  }

  private stopAllAnimations(): void {
    this.animated.polarOffsetDeg = false;
    this.animated.power = false;
    this.stopAnimationLoop();
    this.syncAnimationButton('polarOffsetDeg');
    this.syncAnimationButton('power');
  }

  private readonly updateAnimations = (timestamp: number): void => {
    this.animationFrame = 0;

    if (this.lastAnimationTime === null) {
      this.lastAnimationTime = timestamp;
    } else {
      const deltaSeconds = Math.min(
        (timestamp - this.lastAnimationTime) / 1000,
        MAX_ANIMATION_DELTA_SECONDS,
      );
      this.lastAnimationTime = timestamp;

      if (this.animated.polarOffsetDeg) {
        const span = LIMITS.polarOffsetDeg.max - LIMITS.polarOffsetDeg.min;
        const offsetFromMinimum =
          this.state.polarOffsetDeg - LIMITS.polarOffsetDeg.min +
          POLAR_SPEED_DEG_PER_SECOND * deltaSeconds;
        this.state.polarOffsetDeg =
          LIMITS.polarOffsetDeg.min + (offsetFromMinimum % span + span) % span;
      }

      if (this.animated.power) {
        this.advancePower(POWER_SPEED_UNITS_PER_SECOND * deltaSeconds);
      }

      this.sync();
      this.onChange();
    }

    if (this.hasActiveAnimation()) {
      this.animationFrame = requestAnimationFrame(this.updateAnimations);
    } else {
      this.lastAnimationTime = null;
    }
  };

  private advancePower(distance: number): void {
    let nextPower = this.state.power + distance * this.powerDirection;

    while (nextPower > LIMITS.power.max || nextPower < LIMITS.power.min) {
      if (nextPower > LIMITS.power.max) {
        nextPower = LIMITS.power.max - (nextPower - LIMITS.power.max);
        this.powerDirection = -1;
      } else {
        nextPower = LIMITS.power.min + (LIMITS.power.min - nextPower);
        this.powerDirection = 1;
      }
    }

    this.state.power = nextPower;
  }

  private hasActiveAnimation(): boolean {
    return this.animated.polarOffsetDeg || this.animated.power;
  }

  private syncAnimationButton(key: AnimatedKey): void {
    const isRunning = this.animated[key];
    const label = key === 'polarOffsetDeg' ? 'polar angle' : 'power';
    const button = this.animationButtons[key];
    button.setAttribute('aria-pressed', String(isRunning));
    button.setAttribute('aria-label', `${isRunning ? 'Pause' : 'Animate'} ${label}`);
    button.title = `${isRunning ? 'Pause' : 'Animate'} ${label}`;
  }

  private formatDecimal(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
}

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Required element "#${id}" was not found.`);
  return element as T;
}

function isAaSamples(value: number): value is AaSamples {
  return value === 1 || value === 2 || value === 4;
}
