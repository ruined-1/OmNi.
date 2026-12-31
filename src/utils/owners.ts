export const OWNER_IDS: readonly string[] = ['775991906173452288', '747199351746592949'];
export const isOwner = (userId: string) => OWNER_IDS.includes(userId);