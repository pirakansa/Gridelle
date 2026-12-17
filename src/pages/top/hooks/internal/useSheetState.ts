// File Header: Workbook sheet operations.
import { useWorkbookHistory, type WorkbookHistory } from './useWorkbookHistory'
import React from 'react'
import { cloneRow, deriveColumns, type TableRow, type TableSheet, createCell } from '../../../../services/workbookService'
import { createEmptyRow } from '../../utils/spreadsheetTableUtils'
import { createLocalizedText, type Notice } from '../../types'
import {
  arraysEqual,
  createSheetState,
  generateNextColumnKey,
  generateSheetName,
  SheetState,
  syncColumnOrder,
} from './spreadsheetDataUtils'

export type UseSheetStateOptions = {
  initialSheets: TableSheet[]
  setNotice: React.Dispatch<React.SetStateAction<Notice | null>>
}

export type UseSheetStateResult = {
  history: WorkbookHistory
  sheets: SheetState[]
  activeSheetIndex: number
  setActiveSheetIndex: React.Dispatch<React.SetStateAction<number>>
  rows: TableRow[]
  columns: string[]
  columnOrder: string[]
  setColumnOrder: React.Dispatch<React.SetStateAction<string[]>>
  updateRows: (_rows: TableRow[]) => void
  addRow: () => void
  addColumn: () => void
  addSheet: () => void
  deleteSheet: (_index?: number) => void
  renameSheet: (_index: number, _name: string) => void
  moveColumn: (_columnKey: string, _direction: 'left' | 'right') => void
  replaceSheets: (_next: SheetState[]) => void
}

// Function Header: Compare cloned rows without traversing nested or recursive YAML aliases.
// cloneRow copies the args object but preserves the references of its values.
function rowsEqual(previous: TableRow, next: TableRow): boolean {
  const keys = Object.keys(previous)
  if (!arraysEqual(keys, Object.keys(next))) {
    return false
  }
  return keys.every((key) => {
    const a = previous[key]
    const b = next[key]
    if (a.value !== b.value || a.color !== b.color || a.bgColor !== b.bgColor || a.func?.name !== b.func?.name) {
      return false
    }
    const left = a.func?.args
    const right = b.func?.args
    if (!left || !right) {
      return left === right
    }
    const names = Object.keys(left)
    return arraysEqual(names, Object.keys(right)) && names.every((name) => Object.is(left[name], right[name]))
  })
}

// Function Header: Apply sheet edits to the workbook.
export function useSheetState({ initialSheets, setNotice }: UseSheetStateOptions): UseSheetStateResult {
  const baseSheets = React.useMemo(() => createSheetState(initialSheets), [initialSheets])
  const { sheets, setSheets, activeSheetIndex, setActiveSheetIndex, replaceSheets, history } =
    useWorkbookHistory(baseSheets)

  const activeSheet = sheets[activeSheetIndex] ?? sheets[0] ?? {
    name: 'Sheet 1',
    rows: [],
    columnOrder: [],
  }

  const rows = activeSheet.rows
  const derivedColumns = React.useMemo(() => deriveColumns(rows), [rows])

  React.useEffect(() => {
    setSheets((current) => {
      if (!current.length) {
        return current
      }
      const targetIndex = Math.min(activeSheetIndex, current.length - 1)
      const targetSheet = current[targetIndex]
      const nextOrder = syncColumnOrder(targetSheet.columnOrder, derivedColumns)
      if (arraysEqual(nextOrder, targetSheet.columnOrder)) {
        return current
      }
      const next = [...current]
      next[targetIndex] = { ...targetSheet, columnOrder: nextOrder }
      return next
    })
  }, [activeSheetIndex, derivedColumns, setSheets])

  const columnOrder = activeSheet.columnOrder.length
    ? activeSheet.columnOrder
    : syncColumnOrder([], derivedColumns)
  const columns = columnOrder.length ? columnOrder : derivedColumns

  const updateRows = React.useCallback(
    (nextRows: TableRow[]) => {
      let didUpdate = false
      setSheets((current) => {
        if (!current.length) {
          return current
        }
        const targetIndex = Math.min(activeSheetIndex, current.length - 1)
        const previous = current[targetIndex].rows
        const updatedRows = nextRows.map((row, index) => {
          const old = previous[index]
          if (old === row || (old && rowsEqual(old, row))) {
            return old
          }
          return cloneRow(row)
        })
        if (previous.length === updatedRows.length && updatedRows.every((row, i) => row === previous[i])) {
          return current
        }
        const nextColumns = deriveColumns(updatedRows)
        didUpdate = true
        return current.map((sheet, index) =>
          index === targetIndex
            ? {
                ...sheet,
                rows: updatedRows,
                columnOrder: syncColumnOrder(sheet.columnOrder, nextColumns),
              }
            : sheet,
        )
      })
      if (didUpdate) {
        setNotice(null)
      }
    },
    [activeSheetIndex, setNotice, setSheets],
  )

  const addRow = React.useCallback((): void => {
    const baseColumns = columns.length ? columns : ['column_1']
    const newRow = createEmptyRow(baseColumns)
    updateRows([...rows, newRow])
  }, [columns, rows, updateRows])

  const addColumn = React.useCallback((): void => {
    const nextColumnName = generateNextColumnKey(columns)
    const nextRows = rows.length
      ? rows.map((row) => {
          const nextRow = cloneRow(row)
          if (nextRow[nextColumnName] === undefined) {
            nextRow[nextColumnName] = createCell()
          }
          return nextRow
        })
      : [{ [nextColumnName]: createCell() }]
    updateRows(nextRows)
    setNotice({
      text: createLocalizedText(`列「${nextColumnName}」を追加しました。`, `Added column "${nextColumnName}".`),
      tone: 'success',
    })
  }, [columns, rows, updateRows, setNotice])

  const addSheet = React.useCallback((): void => {
    setSheets((current) => {
      const sheetName = generateSheetName(current)
      const next: SheetState[] = [
        ...current,
        {
          name: sheetName,
          rows: [],
          columnOrder: [],
        },
      ]
      setNotice({
        text: createLocalizedText(`シート「${sheetName}」を追加しました。`, `Added sheet "${sheetName}".`),
        tone: 'success',
      })
      setActiveSheetIndex(next.length - 1)
      return next
    })
  }, [setNotice, setActiveSheetIndex, setSheets])

  const deleteSheet = React.useCallback((target?: number): void => {
    setSheets((current) => {
      if (!current.length) {
        setNotice({
          text: createLocalizedText('削除できるシートがありません。', 'No sheets can be deleted.'),
          tone: 'error',
        })
        return current
      }
      if (current.length === 1) {
        setNotice({
          text: createLocalizedText('最後のシートは削除できません。', 'The last sheet cannot be deleted.'),
          tone: 'error',
        })
        return current
      }
      const resolvedIndex =
        typeof target === 'number'
          ? Math.max(0, Math.min(target, current.length - 1))
          : Math.min(activeSheetIndex, current.length - 1)
      const targetIndex = resolvedIndex
      const targetSheet = current[targetIndex]
      const next = current.filter((_, index) => index !== targetIndex)
      const nextActiveIndex = Math.min(targetIndex, next.length - 1)
      setActiveSheetIndex(nextActiveIndex)
      setNotice({
        text: createLocalizedText(`シート「${targetSheet.name}」を削除しました。`, `Deleted sheet "${targetSheet.name}".`),
        tone: 'success',
      })
      return next
    })
  }, [activeSheetIndex, setActiveSheetIndex, setNotice, setSheets])

  const renameSheet = React.useCallback(
    (index: number, name: string): void => {
      const trimmed = name.trim()
      if (!trimmed) {
        setNotice({
          text: createLocalizedText('シート名を入力してください。', 'Enter a sheet name.'),
          tone: 'error',
        })
        return
      }
      setSheets((current) => {
        if (!current.length) {
          return current
        }
        const targetIndex = Math.max(0, Math.min(index, current.length - 1))
        if (current[targetIndex].name === trimmed) {
          return current
        }
        const next = current.map((sheet, index) =>
          index === targetIndex
            ? {
                ...sheet,
                name: trimmed,
              }
            : sheet,
        )
        setNotice({
          text: createLocalizedText(`シート名を「${trimmed}」に更新しました。`, `Renamed the sheet to "${trimmed}".`),
          tone: 'success',
        })
        return next
      })
    },
    [setNotice, setSheets],
  )

  const moveColumn = React.useCallback(
    (columnKey: string, direction: 'left' | 'right'): void => {
      setSheets((current) => {
        if (!current.length) {
          return current
        }
        const targetIndex = Math.min(activeSheetIndex, current.length - 1)
        const targetSheet = current[targetIndex]
        const index = targetSheet.columnOrder.indexOf(columnKey)
        if (index === -1) {
          return current
        }
        const delta = direction === 'left' ? -1 : 1
        const swapIndex = index + delta
        if (swapIndex < 0 || swapIndex >= targetSheet.columnOrder.length) {
          return current
        }
        const nextOrder = [...targetSheet.columnOrder]
        const [moved] = nextOrder.splice(index, 1)
        nextOrder.splice(swapIndex, 0, moved)
        const next = current.map((sheet, sheetIndex) =>
          sheetIndex === targetIndex ? { ...sheet, columnOrder: nextOrder } : sheet,
        )
        setNotice({
          text: createLocalizedText(`列「${columnKey}」を移動しました。`, `Moved column "${columnKey}".`),
          tone: 'success',
        })
        return next
      })
    },
    [activeSheetIndex, setNotice, setSheets],
  )

  const setColumnOrder = React.useCallback(
    (updater: React.SetStateAction<string[]>) => {
      setSheets((current) => {
        if (!current.length) {
          return current
        }
        const targetIndex = Math.min(activeSheetIndex, current.length - 1)
        const currentOrder = current[targetIndex].columnOrder
        const nextOrder =
          typeof updater === 'function' ? (updater as (_order: string[]) => string[])(currentOrder) : updater
        if (arraysEqual(currentOrder, nextOrder)) {
          return current
        }
        const next = current.map((sheet, index) =>
          index === targetIndex ? { ...sheet, columnOrder: nextOrder } : sheet,
        )
        return next
      })
    },
    [activeSheetIndex, setSheets],
  )

  return {
    history,
    sheets,
    activeSheetIndex,
    setActiveSheetIndex,
    rows,
    columns,
    columnOrder,
    setColumnOrder,
    updateRows,
    addRow,
    addColumn,
    addSheet,
    deleteSheet,
    renameSheet,
    moveColumn,
    replaceSheets,
  }
}
