export const describeError = (err: unknown) => err instanceof Error ? err.message : String(err);
export const discordTimestamp = (ms: number, style: 'D' | 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;
export const ignore = () => {};
