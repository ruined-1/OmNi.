import { collection } from './connection.ts';

export type Sequence = 'records' | 'applications' | 'sessions' | 'announcements' | 'adminLog';

interface Counter {
  _id: Sequence;
  value: number;
}

const counters = () => collection<Counter>('counters');

export async function nextId(sequence: Sequence): Promise<number> {
  const counter = await counters().findOneAndUpdate(
    { _id: sequence }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
  if (!counter) throw new Error(`Could not allocate a ${sequence} ID`);
  return counter.value;
}

export async function raiseCounter(sequence: Sequence, atLeast: number): Promise<void> {
  await counters().updateOne({ _id: sequence }, { $max: { value: atLeast } }, { upsert: true });
}
