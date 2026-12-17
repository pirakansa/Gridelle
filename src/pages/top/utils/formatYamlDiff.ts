// File Header: Format YAML line differences for the GitHub save preview.
const MAX_DIFF_CELLS = 250_000

// Function Header: Align changed lines within a bounded range and show larger blocks verbatim.
function alignYamlDiff(before: string, after: string): string[] {
  const previous = before.split('\n')
  const next = after.split('\n')
  let start = 0
  while (start < previous.length && start < next.length && previous[start] === next[start]) {
    start++
  }
  let previousEnd = previous.length
  let nextEnd = next.length
  while (previousEnd > start && nextEnd > start && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd--
    nextEnd--
  }
  const removed = previous.slice(start, previousEnd)
  const added = next.slice(start, nextEnd)
  const lines = previous.slice(0, start).map((line) => `  ${line}`)
  const width = added.length + 1
  if (!removed.length || !added.length || (removed.length + 1) * width > MAX_DIFF_CELLS) {
    for (const line of removed) lines.push(`- ${line}`)
    for (const line of added) lines.push(`+ ${line}`)
  } else {
    const lengths = new Uint32Array((removed.length + 1) * width)
    for (let row = removed.length - 1; row >= 0; row--) {
      for (let col = added.length - 1; col >= 0; col--) {
        const offset = row * width + col
        lengths[offset] = removed[row] === added[col]
          ? 1 + lengths[offset + width + 1]
          : Math.max(lengths[offset + width], lengths[offset + 1])
      }
    }
    let row = 0
    let col = 0
    while (row < removed.length || col < added.length) {
      if (row < removed.length && col < added.length && removed[row] === added[col]) {
        lines.push(`  ${removed[row++]}`)
        col++
      } else if (row < removed.length && (col === added.length ||
        lengths[(row + 1) * width + col] >= lengths[row * width + col + 1])) {
        lines.push(`- ${removed[row++]}`)
      } else {
        lines.push(`+ ${added[col++]}`)
      }
    }
  }
  for (const line of previous.slice(previousEnd)) lines.push(`  ${line}`)
  return lines
}

export type YamlDiffBlock = { lines: string[]; changed: boolean }

// Function Header: Group consecutive lines so each visible change can be reverted independently.
export function groupYamlDiff(before: string, after: string): YamlDiffBlock[] {
  const blocks: YamlDiffBlock[] = []
  for (const line of alignYamlDiff(before, after)) {
    const changed = line[0] !== ' '
    const last = blocks.at(-1)
    if (last?.changed === changed) last.lines.push(line)
    else blocks.push({ lines: [line], changed })
  }
  return blocks
}

// Function Header: Reconstruct the proposal while restoring one block to its original lines.
export function revertYamlDiffBlock(blocks: YamlDiffBlock[], blockIndex: number): string {
  return blocks.flatMap(({ lines }, index) =>
    lines.filter((line) => line[0] !== (index === blockIndex ? '+' : '-')).map((line) => line.slice(2)),
  ).join('\n')
}

// Function Header: Format the complete aligned comparison.
export function formatYamlDiff(before: string, after: string): string {
  return alignYamlDiff(before, after).join('\n')
}
