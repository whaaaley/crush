import { describe as group, expect, it } from 'vite-plus/test'
import { planted } from './implied-thresholds.ts'

group("plantedCases", () => {
  it("gives 101", async () => {
    expect(await (planted)(...([{ a: 0, b: 0, s: 'x' }] as const))).toEqual(101)
  })

  it("gives 103", async () => {
    expect(await (planted)(...([{ a: 20, b: 18, s: 'y' }] as const))).toEqual(103)
  })

  it("gives 140", async () => {
    expect(await (planted)(...([{ a: 20, b: 12, s: 'y' }] as const))).toEqual(140)
  })

  it("gives 119", async () => {
    expect(await (planted)(...([{ a: 20, b: 5, s: 'y' }] as const))).toEqual(119)
  })

  it("gives 105", async () => {
    expect(await (planted)(...([{ a: 10, b: 16, s: 'y' }] as const))).toEqual(105)
  })

  it("gives 130", async () => {
    expect(await (planted)(...([{ a: 10, b: 8, s: 'y' }] as const))).toEqual(130)
  })

  it("gives 113", async () => {
    expect(await (planted)(...([{ a: 10, b: 2, s: 'y' }] as const))).toEqual(113)
  })

  it("gives 107", async () => {
    expect(await (planted)(...([{ a: 18, b: 0, s: 'y' }] as const))).toEqual(107)
  })

  it("gives 155", async () => {
    expect(await (planted)(...([{ a: 20, b: 17, s: 'y' }] as const))).toEqual(155)
  })

  it("gives 151", async () => {
    expect(await (planted)(...([{ a: 10, b: 15, s: 'y' }] as const))).toEqual(151)
  })

  it("gives 128", async () => {
    expect(await (planted)(...([{ a: 10, b: 7, s: 'y' }] as const))).toEqual(128)
  })
})
