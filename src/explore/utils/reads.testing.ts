// A property read of any value, as a proxy sees it, giving what it read for the caller to narrow.
export const readAt = (value: unknown, key: PropertyKey): unknown => {
  const read: unknown = Reflect.get(Object(value), key)
  return read
}
