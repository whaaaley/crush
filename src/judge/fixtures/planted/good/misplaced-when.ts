type Order = { paid: boolean }

export const stamp = (order: Order): string => `${order.paid ? 'paid' : 'due'}!`
