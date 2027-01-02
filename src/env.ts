export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function optionalEnv(name: string): string | undefined {
  return process.env[name] || undefined;
}

export const env = {
  get discordToken() { return requireEnv('DISCORD_TOKEN'); },
  get guildId() { return optionalEnv('GUILD_ID'); },
  get mongoUri() { return requireEnv('MONGODB_URI'); },
  get mongoDatabase() { return optionalEnv('MONGODB_DB') ?? 'omni'; },
  get port() { return Number(optionalEnv('PORT') ?? 9747); },
};
