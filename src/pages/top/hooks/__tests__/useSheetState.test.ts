// File Header: Workbook history boundaries and structural edits.
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useSheetState } from '../internal/useSheetState'
import { createSheetState } from '../internal/spreadsheetDataUtils'

// Function Header: Start a fresh workbook for each history scenario.
function setup() {
  const initialSheets = [{ name: 'First', rows: [{ a: { value: '1' } }] }]
  const setNotice = vi.fn()
  return renderHook(() => useSheetState({ initialSheets, setNotice })).result
}

describe('Workbook history', () => {
  it('groups rows and column order and keeps redo through no-op edits', () => {
    const result = setup()
    act(() => {
      result.current.updateRows([{ a: { value: '1' }, b: { value: '2' } }])
      result.current.setColumnOrder(['b', 'a'])
    })
    act(result.current.history.undo)
    expect(result.current.columns).toEqual(['a'])
    expect(result.current.history.canUndo).toBe(false)
    act(() => result.current.updateRows([{ a: { value: '1' } }]))
    act(result.current.history.redo)
    expect(result.current.columns).toEqual(['b', 'a'])
    act(result.current.history.undo)
    act(result.current.addRow)
    expect(result.current.history.canRedo).toBe(false)
  })

  it('restores active sheet and clears history after replacement', () => {
    const result = setup()
    act(result.current.addSheet)
    expect(result.current.activeSheetIndex).toBe(1)
    act(result.current.history.undo)
    expect(result.current.activeSheetIndex).toBe(0)
    act(result.current.history.redo)
    expect(result.current.activeSheetIndex).toBe(1)
    act(() => result.current.renameSheet(1, 'Changed'))
    act(result.current.history.undo)
    act(() => result.current.replaceSheets(createSheetState([])))
    expect(result.current.activeSheetIndex).toBe(0)
    expect(result.current.history.canUndo).toBe(false)
    expect(result.current.history.canRedo).toBe(false)
  })

  it('preserves focus changes made while loading a new workbook', () => {
    const result = setup()
    const replace = result.current.replaceSheets
    act(result.current.addSheet)
    act(() => replace(createSheetState(result.current.sheets)))
    expect(result.current.activeSheetIndex).toBe(1)
    expect(result.current.history.canUndo).toBe(false)
  })

  it('accepts recursive aliases and distinguishes null from NaN in function arguments', () => {
    const result = setup()
    const alias: Record<string, unknown> = {}
    alias.self = alias
    const makeRows = (value: number | null) => [
      { a: { value: '', func: { name: 'sample', args: { alias, value } } } },
    ]
    act(() => result.current.updateRows(makeRows(NaN)))
    act(() => result.current.updateRows(makeRows(null)))
    expect(result.current.rows[0].a.func?.args?.value).toBeNull()
    act(result.current.history.undo)
    expect(result.current.rows[0].a.func?.args?.value).toBeNaN()
  })

  it('retains only the most recent 30 edits', () => {
    const result = setup()
    for (let i = 1; i <= 31; i++) {
      act(() => result.current.renameSheet(0, String(i)))
    }
    for (let i = 0; i < 30; i++) {
      act(result.current.history.undo)
    }
    expect(result.current.sheets[0].name).toBe('1')
    expect(result.current.history.canUndo).toBe(false)
  })
})
