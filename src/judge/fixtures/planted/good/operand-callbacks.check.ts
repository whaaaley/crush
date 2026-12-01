import { describe as group, expect, it } from 'vite-plus/test'
import { byMagnitude, positives } from './operand-callbacks.ts'

group("positive", () => {
  it('only numbers above zero are kept', async () => {
    expect(await (positives)(...([[-1, 0, 2]] as const))).toEqual([2])
  })

  it('an empty list keeps nothing', async () => {
    expect(await (positives)(...([[]] as const))).toEqual([])
  })

  it('one positive number is kept', async () => {
    expect(await (positives)(...([[1]] as const))).toEqual([1])
  })
})

group("magnitudes", () => {
  it('numbers sort by size, a smaller magnitude first', async () => {
    expect(await (byMagnitude)(...([[3, -1, -5, 2, -2]] as const))).toEqual([-1, 2, -2, 3, -5])
  })

  it("gives [-1, -3]", async () => {
    expect(await (byMagnitude)(...([[-3, -1]] as const))).toEqual([-1, -3])
  })

  it('an empty list sorts to empty', async () => {
    expect(await (byMagnitude)(...([[]] as const))).toEqual([])
  })

  it('one number sorts to itself', async () => {
    expect(await (byMagnitude)(...([[4]] as const))).toEqual([4])
  })
})
