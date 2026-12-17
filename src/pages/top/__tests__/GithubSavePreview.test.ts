// File Header: Verify the YAML diff presents complete changes within a bounded comparison.
import { describe, expect, it } from 'vitest'
import { formatYamlDiff } from '../utils/formatYamlDiff'

describe('formatYamlDiff', () => {
  it('keeps matching lines between separate changes', () => {
    expect(formatYamlDiff('a\nold\nkeep\nremove\nend', 'a\nnew\nkeep\nend')).toBe(
      '  a\n- old\n+ new\n  keep\n- remove\n  end',
    )
  })

  it('shows a large replacement without building an unbounded comparison table', () => {
    const before = Array.from({ length: 600 }, (_, index) => `old ${index}`)
    const after = Array.from({ length: 600 }, (_, index) => `new ${index}`)
    expect(formatYamlDiff(before.join('\n'), after.join('\n')).split('\n')).toEqual([
      ...before.map((line) => `- ${line}`),
      ...after.map((line) => `+ ${line}`),
    ])
  })
})
