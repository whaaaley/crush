export type Order = { id: number; customer: number }

export type Customer = { id: number; name: string }

export const namesOf = (orders: Order[], customers: Customer[]): string[] => orders.map((order) => customers.find((customer) => customer.id === order.customer)?.name ?? '')
