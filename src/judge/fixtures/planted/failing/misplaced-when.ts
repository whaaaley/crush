type Order = { paid: boolean; id: number }

export const stamp = (order: Order): string => `${order.paid ? 'paid' : 'due'}!`
