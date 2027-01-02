export * from '../vendor/texel/index.mjs';
import type {FitPreview} from '../vendor/texel/index.mjs';

/** Switch between synchronized excerpts in the browser. Call toggle from a user gesture. */
export function comparison(options: {
  onChange(side: -1 | 0 | 1 | 2): void;
  onPosition(fraction: number | null): void;
  onError(error: unknown): void;
}): {
  toggle(side: 0 | 1 | 2, getClip: () => Pick<FitPreview, 'sampleRate' | 'original' | 'fitted'> & {edited?: FitPreview['fitted']}): Promise<void>;
  stop(): void;
};
