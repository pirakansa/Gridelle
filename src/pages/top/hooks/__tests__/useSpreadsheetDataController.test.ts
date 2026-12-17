// File Header: Regression coverage for unsaved workbook changes and replacement.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseWorkbook, stringifyWorkbook } from '../../../../services/workbookService'
import { useSpreadsheetDataController } from '../useSpreadsheetDataController'

vi.mock('../../../../services/yamlWorkerClient', () => ({ parseWorkbookAsync: vi.fn() }))
vi.mock('../../../../services/yamlStringifyWorkerClient', () => ({ stringifyWorkbookAsync: vi.fn() }))
import { parseWorkbookAsync } from '../../../../services/yamlWorkerClient'
import { stringifyWorkbookAsync } from '../../../../services/yamlStringifyWorkerClient'

const initialSheets = [{ name: 'Initial', rows: [{ key: { value: 'original' } }] }]
const importYaml = '- name: Imported\n  rows: []\n'

// Function Header: Detect whether the browser would receive a navigation warning.
function warnsBeforeUnload() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

// Function Header: Mount a fresh workbook and flush initial serialization.
async function setup() {
  const { result } = renderHook(() => useSpreadsheetDataController(initialSheets))
  await act(async () => {})
  return result
}

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(parseWorkbookAsync).mockImplementation(async (yaml) => parseWorkbook(yaml))
  vi.mocked(stringifyWorkbookAsync).mockImplementation(async (sheets) => stringifyWorkbook(sheets))
})
afterEach(() => vi.restoreAllMocks())

describe('Unsaved workbook changes', () => {
  it('warns on edits and stops warning when undo restores the saved snapshot', async () => {
    const result = await setup()
    expect(warnsBeforeUnload()).toBe(false)
    await act(async () => result.current.handleAddRow())
    expect(warnsBeforeUnload()).toBe(true)
    await act(async () => result.current.history.undo())
    expect(warnsBeforeUnload()).toBe(false)
  })

  it('keeps newer edits dirty when an earlier version is saved', async () => {
    const result = await setup()
    await act(async () => result.current.handleCellChange(0, 'key', 'first'))
    const save = result.current.captureSave()
    expect(save.content).toContain('first')
    await act(async () => result.current.handleCellChange(0, 'key', 'next'))
    act(save.markSaved)
    expect(warnsBeforeUnload()).toBe(true)
    await act(async () => result.current.history.undo())
    expect(warnsBeforeUnload()).toBe(false)
  })

  it('keeps the newest successful save when an older save completes late', async () => {
    const result = await setup()
    await act(async () => result.current.handleAddRow())
    const earlierSave = result.current.captureSave()
    await act(async () => result.current.handleAddRow())
    const latestSave = result.current.captureSave()
    act(latestSave.markSaved)
    act(earlierSave.markSaved)
    expect(warnsBeforeUnload()).toBe(false)
  })

  it('preserves workbook and YAML draft on cancellation, then tracks the accepted import as clean', async () => {
    const result = await setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const earlierSave = result.current.captureSave()
    act(() => result.current.setYamlBuffer('unapplied draft'))
    await act(async () => result.current.handleAddRow())
    expect(result.current.yamlBuffer).toBe('unapplied draft')
    await act(async () => {
      expect(await result.current.ingestYamlContent(importYaml)).toBe(false)
    })
    expect(result.current.sheets[0].name).toBe('Initial')
    expect(result.current.yamlBuffer).toBe('unapplied draft')
    expect(warnsBeforeUnload()).toBe(true)
    confirm.mockReturnValue(true)
    await act(async () => {
      expect(await result.current.ingestYamlContent(importYaml)).toBe(true)
    })
    expect(result.current.sheets[0].name).toBe('Imported')
    act(earlierSave.markSaved)
    expect(warnsBeforeUnload()).toBe(false)
  })

  it('ignores Apply without a draft and confirms before replacing concurrent table edits', async () => {
    const result = await setup()
    const parse = vi.mocked(parseWorkbookAsync)
    parse.mockClear()
    act(result.current.applyYamlBuffer)
    expect(parse).not.toHaveBeenCalled()
    expect(warnsBeforeUnload()).toBe(false)

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    let finishParse!: (_sheets: ReturnType<typeof parseWorkbook>) => void
    parse.mockImplementationOnce(() => new Promise((resolve) => { finishParse = resolve }))
    act(() => result.current.setYamlBuffer(importYaml))
    act(result.current.applyYamlBuffer)
    await act(async () => result.current.handleAddRow())
    await act(async () => finishParse(parseWorkbook(importYaml)))
    expect(confirm).toHaveBeenCalledOnce()
    expect(result.current.history.canUndo).toBe(true)
    expect(result.current.sheets[0].name).toBe('Initial')
    expect(result.current.yamlBuffer).toBe(importYaml)
  })
})
