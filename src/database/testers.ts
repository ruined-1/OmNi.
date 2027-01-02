import { collection } from './connection.ts';

export interface Tester {
  guildId: string;
  userId: string;
  joinedAt: Date | null;
}

const testers = () => collection<Tester>('testers');

export const findTester = (guildId: string, userId: string) => testers().findOne({ guildId, userId });

export const listTesters = (guildId: string) => testers().find({ guildId }).sort({ joinedAt: 1 }).toArray();

export async function addTester(guildId: string, userId: string): Promise<void> {
  await testers().insertOne({ guildId, userId, joinedAt: new Date() });
}

export async function removeTester(guildId: string, userId: string): Promise<boolean> {
  const { deletedCount } = await testers().deleteOne({ guildId, userId });
  return deletedCount > 0;
}
