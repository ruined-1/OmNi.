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
  get dbPath() { return optionalEnv('DB_PATH') ?? 'bot.db'; },
  get port() { return Number(optionalEnv('PORT') ?? 10000); },
  get backupChannelId() { return optionalEnv('BACKUP_CHANNEL_ID'); },
};
