import { describe as group, expect, it } from 'vite-plus/test'
import { announce, tag } from './side-effect.ts'

const printed = (flag: boolean) => {
  const lines: unknown[][] = []
  const log = console.log
  console.log = (...args: unknown[]) => lines.push(args)
  try {
    announce(flag)
  } finally {
    console.log = log
  }

  return lines
}

const tagged = (items: number[], flag: boolean) => {
  tag(items, flag)
  return items
}

group("announcements", () => {
  it("gives [['flagged']]", async () => {
    expect(await (printed)(...([true] as const))).toEqual([['flagged']])
  })

  it("gives []", async () => {
    expect(await (printed)(...([false] as const))).toEqual([])
  })
})

group("tags", () => {
  it("gives [1, 99]", async () => {
    expect(await (tagged)(...([[1], true] as const))).toEqual([1, 99])
  })

  it("gives [1, 99]", async () => {
    expect(await (tagged)(...([[1, 99], false] as const))).toEqual([1, 99])
  })

  it("gives [1]", async () => {
    expect(await (tagged)(...([[1], false] as const))).toEqual([1])
  })
})
