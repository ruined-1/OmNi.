export const BACKUP_FILE_NAME = 'bot-backup.db';
export const MESSAGES_SEARCHED = 50;

const SQLITE_HEADER = 'SQLite format 3';

export const isSqliteDatabase = (data: Buffer) => data.subarray(0, SQLITE_HEADER.length).toString() === SQLITE_HEADER;
