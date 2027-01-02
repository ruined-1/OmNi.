export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export type TimestampStyle = 'D' | 'f' | 'R';

export const timestamp = (ms: number, style: TimestampStyle) => `<t:${Math.floor(ms / SECOND)}:${style}>`;
export const relativeTime = (ms: number) => timestamp(ms, 'R');

export function repeatEvery(intervalMs: number, task: () => Promise<void>): void {
  setInterval(() => task().catch(console.error), intervalMs).unref();
}
