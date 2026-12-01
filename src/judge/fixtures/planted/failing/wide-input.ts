type Order = { status: string; at: number; id: string; name: string }

export const isLate = (order: Order) => order.status === 'late'
