export const statusOf = async (url: string): Promise<number> => (await fetch(url)).status
