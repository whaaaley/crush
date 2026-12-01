type Order = { status: string; at: number; id: string; name: string }

export const isLate = (order: Pick<Order, 'status'>) => order.status === 'late'
