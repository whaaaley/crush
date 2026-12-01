export const allowed = (admin: boolean, owner: boolean): boolean => admin ? true : owner
