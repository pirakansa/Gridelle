// File Header: Custom hook composing spreadsheet data and interaction controllers.
import type { WorkbookHistory } from './hooks/internal/useWorkbookHistory'
import React from 'react'
import {
  createCell,
  deriveColumns,
  type TableRow,
  type TableSheet,
  type CellFunctionConfig,
} from '../../services/workbookService'
import { useSpreadsheetDataController } from './hooks/useSpreadsheetDataController'
import { useSpreadsheetInteractionController } from './hooks/useSpreadsheetInteractionController'
import { generateNextColumnKey } from './hooks/internal/spreadsheetDataUtils'
import { createEmptyRow } from './utils/spreadsheetTableUtils'
import { useMacroManager } from './hooks/useMacroManager'
import type { RegisteredFunctionMeta } from './utils/cellFunctionEngine'
import type { LoadedWasmModule } from '../../services/wasmMacroService'
import { applyCellFunctions } from './utils/cellFunctionEngine'
import {
  createLocalizedText,
  type EditingCellState,
  type LocalizedText,
  type Notice,
  type SelectionRange,
} from './types'

export type { CellPosition, EditingCellState, SelectionRange } from './types'

type UseSpreadsheetState = {
  history: WorkbookHistory
  notice: Notice | null
  yamlBuffer: string
  setYamlBuffer: (_value: string) => void
  setCellDraftDirty: (_dirty: boolean) => void
  setUnloadWarningSuppressed: (_suppressed: boolean) => void
  confirmDiscardChanges: (_scope?: 'all' | 'workbook' | 'draft') => boolean
  captureSave: () => { content: string; markSaved: (_normalizedContent?: string) => void }
  tableYaml: string
  sheets: TableSheet[]
  activeSheetIndex: number
  setActiveSheetIndex: React.Dispatch<React.SetStateAction<number>>
  handleSelectSheet: (_index: number) => void
  currentSheetName: string
  rows: TableRow[]
  columns: string[]
  handleAddRow: () => void
  handleInsertRowBelowSelection: () => void
  handleMoveSelectedRowsUp: () => void
  handleMoveSelectedRowsDown: () => void
  handleAddColumn: () => void
  handleInsertColumnRightOfSelection: () => void
  handleDeleteSelectedColumns: () => void
  handleMoveSelectedColumnsLeft: () => void
  handleMoveSelectedColumnsRight: () => void
  canMoveSelectedColumnsLeft: boolean
  canMoveSelectedColumnsRight: boolean
  canMoveSelectedRowsUp: boolean
  canMoveSelectedRowsDown: boolean
  handleDeleteSelectedRows: () => void
  handleAddSheet: () => void
  handleDeleteSheet: (_index: number) => void
  handleRenameSheet: (_index: number, _name: string) => void
  canDeleteSheet: boolean
  moveColumn: (_columnKey: string, _direction: 'left' | 'right') => void
  applyYamlBuffer: () => void
  ingestYamlContent: (
    _content: string,
    _options?: { successNotice?: LocalizedText; errorNoticePrefix?: LocalizedText },
  ) => Promise<boolean>
  handleFileUpload: (_event: React.ChangeEvent<HTMLInputElement>, _onLoaded?: () => void) => void
  handleDownloadYaml: () => void
  handleCopyYaml: () => Promise<void>
  bulkValue: string
  setBulkValue: React.Dispatch<React.SetStateAction<string>>
  applyBulkInput: () => void
  selectionTextColor: string
  selectionBackgroundColor: string
  applySelectionTextColor: (_color: string | null) => void
  applySelectionBackgroundColor: (_color: string | null) => void
  clearSelectionStyles: () => void
  handleRowNumberClick: (_rowIndex: number, _extend: boolean) => void
  handleColumnHeaderClick: (_columnIndex: number, _extend: boolean) => void
  selection: SelectionRange | null
  activeRange: SelectionRange | null
  selectionSummary: string
  selectionFunctionSummary: string
  fillPreview: SelectionRange | null
  clearSelection: () => void
  handleCellPointerDown: (
    _event: React.PointerEvent<HTMLTableCellElement>,
    _rowIndex: number,
    _columnIndex: number,
  ) => void
  handleCellPointerEnter: (_rowIndex: number, _columnIndex: number) => void
  handleCellClick: (
    _event: React.MouseEvent<HTMLTableCellElement>,
    _rowIndex: number,
    _columnIndex: number,
  ) => void
  handleCellDoubleClick: (_rowIndex: number, _columnIndex: number) => void
  handleTableKeyDown: (_event: React.KeyboardEvent<HTMLDivElement>) => void
  startFillDrag: (_event: React.PointerEvent<HTMLButtonElement>) => void
  handleCellChange: (_rowIndex: number, _column: string, _value: string) => void
  handlePaste: (_event: React.ClipboardEvent<HTMLDivElement>) => void
  isFillDragActive: boolean
  editingCell: EditingCellState | null
  handleCellEditorBlur: () => void
  handleCellEditorKeyDown: (_event: React.KeyboardEvent<HTMLTextAreaElement>) => void
  macroFunctions: RegisteredFunctionMeta[]
  loadedMacroModules: LoadedWasmModule[]
  loadWasmModule: (_params: { moduleId: string; url: string }) => Promise<void>
  applySelectionFunction: (_config: CellFunctionConfig | null) => void
  copySelectionFunctionConfig: () => void
  pasteSelectionFunctionConfig: () => void
  sheetColumns: Record<string, string[]>
}

type SeedCellConfig = {
  value: string
  color?: string
  bgColor?: string
  func?: CellFunctionConfig
}

const createSeedRow = (entries: Record<string, string | SeedCellConfig>): TableRow =>
  Object.fromEntries(
    Object.entries(entries).map(([key, cell]) =>
      typeof cell === 'string'
        ? [key, createCell(cell)]
        : [key, createCell(cell.value, cell.color, cell.bgColor, cell.func)],
    ),
  )

const STATUS_STYLES = {
  ready: { color: '#166534', bgColor: '#dcfce7' },
  review: { color: '#92400e', bgColor: '#ffedd5' },
  backlog: { color: '#1f2937', bgColor: '#e5e7eb' },
  doing: { color: '#1d4ed8', bgColor: '#dbeafe' },
} as const

const DEFAULT_SHEETS: TableSheet[] = [
  {
    name: 'バックログ',
    rows: [
      createSeedRow({
        feature: 'テーブル編集',
        owner: 'Alice',
        status: { value: 'READY', ...STATUS_STYLES.ready },
        effort: '3',
      }),
      createSeedRow({
        feature: 'YAML Export',
        owner: 'Bob',
        status: { value: 'REVIEW', ...STATUS_STYLES.review },
        effort: '5',
      }),
      createSeedRow({
        feature: 'CSVインポート',
        owner: 'Carol',
        status: { value: 'BACKLOG', ...STATUS_STYLES.backlog },
        effort: '2',
      }),
      createSeedRow({
        feature: '権限管理',
        owner: 'Dave',
        status: { value: 'DOING', ...STATUS_STYLES.doing },
        effort: '8',
      }),
      createSeedRow({
        feature: { value: 'ストーリーポイント合計', color: '#6b21a8' },
        owner: { value: 'Fx sum', color: '#6b21a8' },
        status: { value: '自動計算', color: '#6b21a8', bgColor: '#f5d0fe' },
        effort: {
          value: '',
          color: '#6b21a8',
          func: {
            name: 'sum',
            args: {
              rows: { start: 1, end: 4 },
              key: 'effort',
            },
          },
        },
      }),
    ],
  },
  {
    name: '完了済み',
    rows: [
      createSeedRow({ feature: 'リリースノート作成', owner: 'Fiona', status: 'DONE', effort: '2' }),
      createSeedRow({ feature: 'QAレビュー', owner: 'George', status: 'DONE', effort: '4' }),
    ],
  },
]

// Function Header: Provides high-level spreadsheet state by composing specialized hooks.
export function useSpreadsheetState(editingDisabled = false): UseSpreadsheetState {
  const {
    history,
    notice,
    setNotice,
    yamlBuffer,
    setYamlBuffer,
    tableYaml,
    captureSave,
    setCellDraftDirty,
    setUnloadWarningSuppressed,
    confirmDiscardChanges,
    sheets,
    activeSheetIndex,
    setActiveSheetIndex,
    rows,
    columns,
    setColumnOrder,
    updateRows,
    handleAddRow,
    handleAddColumn,
    handleAddSheet,
    handleDeleteSheet: deleteSheet,
    handleRenameSheet,
    moveColumn,
    applyYamlBuffer,
    ingestYamlContent,
    handleFileUpload,
    handleDownloadYaml,
    handleCopyYaml,
    handleCellChange,
  } = useSpreadsheetDataController(DEFAULT_SHEETS)

  const [bulkValue, setBulkValue] = React.useState<string>('')
  const { registeredFunctions, loadedModules, loadWasmModule, registry } = useMacroManager()
  const macroRegistrySignature = React.useMemo(
    () => registeredFunctions.map((fn) => `${fn.id}:${fn.moduleId ?? ''}`).join('|'),
    [registeredFunctions],
  )
  const activeSheetName = sheets[activeSheetIndex]?.name ?? 'Sheet 1'
  const sheetColumns = React.useMemo(() => {
    const map: Record<string, string[]> = {}
    sheets.forEach((sheet) => {
      map[sheet.name] = deriveColumns(sheet.rows)
    })
    return map
  }, [sheets])
  const computedRows = React.useMemo(() => {
    void macroRegistrySignature
    return applyCellFunctions(rows, columns, { workbook: sheets, sheetName: activeSheetName, registry })
  }, [rows, columns, macroRegistrySignature, sheets, activeSheetName, registry])

  const {
    selection,
    activeRange,
    fillPreview,
    selectionSummary,
    selectionFunctionSummary,
    isFillDragActive,
    editingCell,
    clearSelection,
    applyBulkInput,
    selectionTextColor,
    selectionBackgroundColor,
    applySelectionTextColor,
    applySelectionBackgroundColor,
    clearSelectionStyles,
    applySelectionFunction,
    copySelectionFunctionConfig,
    pasteSelectionFunctionConfig,
    handleCellPointerDown,
    handleCellPointerEnter,
    handleCellClick,
    handleCellDoubleClick,
    handleTableKeyDown,
    startFillDrag,
    handlePaste,
    handleCellEditorBlur,
    handleCellEditorKeyDown,
    handleRowNumberClick,
    handleColumnHeaderClick,
  } = useSpreadsheetInteractionController({
    columns,
    rows: computedRows,
    bulkValue,
    updateRows,
    setColumnOrder,
    setNotice,
  })

  // Function Header: Reset transient grid state when moving through history.
  const navigateHistory = React.useCallback((direction: 'undo' | 'redo') => {
    if (direction === 'undo' ? !history.canUndo : !history.canRedo) {
      return
    }
    clearSelection()
    setNotice(null)
    history[direction]()
  }, [clearSelection, history, setNotice])

  React.useEffect(() => {
    // Function Header: Keep native shortcuts available to text fields and dialogs.
    const onKeyDown = (event: KeyboardEvent) => {
      if (editingDisabled || event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) {
        return
      }
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'z' || (key === 'y' && !event.shiftKey)) {
        event.preventDefault()
        navigateHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editingDisabled, navigateHistory])

  const reselectRowRange = React.useCallback(
    (startIndex: number, endIndex: number) => {
      handleRowNumberClick(startIndex, false)
      if (endIndex > startIndex) {
        handleRowNumberClick(endIndex, true)
      }
    },
    [handleRowNumberClick],
  )

  const reselectColumnRange = React.useCallback(
    (startIndex: number, endIndex: number) => {
      handleColumnHeaderClick(startIndex, false)
      if (endIndex > startIndex) {
        handleColumnHeaderClick(endIndex, true)
      }
    },
    [handleColumnHeaderClick],
  )

  const handleInsertRowBelowSelection = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('挿入する行を選択してください。', 'Select a row to insert.'), tone: 'error' })
      return
    }
    const baseColumns = columns.length ? columns : ['column_1']
    const newRow = createEmptyRow(baseColumns)
    if (!rows.length) {
      updateRows([newRow])
      setNotice({ text: createLocalizedText('行を追加しました。', 'Added a row.'), tone: 'success' })
      return
    }
    const maxIndex = rows.length - 1
    const insertAfter = Math.min(Math.max(selection.endRow, 0), maxIndex)
    const insertIndex = insertAfter + 1
    const nextRows = insertIndex >= rows.length
      ? [...rows, newRow]
      : [...rows.slice(0, insertIndex), newRow, ...rows.slice(insertIndex)]
    updateRows(nextRows)
    setNotice({
      text: createLocalizedText('選択行の下に行を追加しました。', 'Inserted a row below the selection.'),
      tone: 'success',
    })
  }, [selection, columns, rows, updateRows, setNotice])

  const handleMoveSelectedRowsUp = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('移動する行を選択してください。', 'Select rows to move.'), tone: 'error' })
      return
    }
    if (!rows.length) {
      setNotice({ text: createLocalizedText('移動できる行がありません。', 'No rows can be moved.'), tone: 'error' })
      return
    }
    const maxIndex = rows.length - 1
    const start = Math.max(0, Math.min(selection.startRow, maxIndex))
    const end = Math.max(0, Math.min(selection.endRow, maxIndex))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    if (normalizedStart === 0) {
      setNotice({ text: createLocalizedText('これ以上上に移動できません。', 'Cannot move any higher.'), tone: 'error' })
      return
    }
    const nextRows = [...rows]
    const blockLength = normalizedEnd - normalizedStart + 1
    const block = nextRows.splice(normalizedStart, blockLength)
    nextRows.splice(normalizedStart - 1, 0, ...block)
    updateRows(nextRows)
    reselectRowRange(normalizedStart - 1, normalizedEnd - 1)
    setNotice({
      text: createLocalizedText('選択行を上へ移動しました。', 'Moved the selected rows up.'),
      tone: 'success',
    })
  }, [selection, rows, updateRows, reselectRowRange, setNotice])

  const handleMoveSelectedRowsDown = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('移動する行を選択してください。', 'Select rows to move.'), tone: 'error' })
      return
    }
    if (!rows.length) {
      setNotice({ text: createLocalizedText('移動できる行がありません。', 'No rows can be moved.'), tone: 'error' })
      return
    }
    const maxIndex = rows.length - 1
    const start = Math.max(0, Math.min(selection.startRow, maxIndex))
    const end = Math.max(0, Math.min(selection.endRow, maxIndex))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    if (normalizedEnd >= maxIndex) {
      setNotice({ text: createLocalizedText('これ以上下に移動できません。', 'Cannot move any lower.'), tone: 'error' })
      return
    }
    const nextRows = [...rows]
    const blockLength = normalizedEnd - normalizedStart + 1
    const block = nextRows.splice(normalizedStart, blockLength)
    nextRows.splice(normalizedStart + 1, 0, ...block)
    updateRows(nextRows)
    reselectRowRange(normalizedStart + 1, normalizedEnd + 1)
    setNotice({
      text: createLocalizedText('選択行を下へ移動しました。', 'Moved the selected rows down.'),
      tone: 'success',
    })
  }, [selection, rows, updateRows, reselectRowRange, setNotice])

  const handleInsertColumnRightOfSelection = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('挿入する列を選択してください。', 'Select columns to insert.'), tone: 'error' })
      return
    }
    const newColumnKey = generateNextColumnKey(columns)
    const updatedRows = rows.length
      ? rows.map((row) => ({ ...row, [newColumnKey]: row[newColumnKey] ?? createCell('') }))
      : [{ [newColumnKey]: createCell('') }]
    const insertAfter = columns.length ? Math.min(Math.max(selection.endCol, 0), columns.length - 1) : -1
    const insertIndex = insertAfter + 1
    updateRows(updatedRows)
    setColumnOrder((currentOrder) => {
      const baseOrder = currentOrder.length ? currentOrder : columns
      if (!baseOrder.length) {
        return [newColumnKey]
      }
      const filtered = baseOrder.filter((key) => key !== newColumnKey)
      const targetIndex = Math.min(insertIndex, filtered.length)
      filtered.splice(targetIndex, 0, newColumnKey)
      return filtered
    })
    setNotice({
      text: createLocalizedText(
        `列「${newColumnKey}」を選択列の右に追加しました。`,
        `Added column "${newColumnKey}" to the right of the selection.`,
      ),
      tone: 'success',
    })
  }, [selection, columns, rows, updateRows, setColumnOrder, setNotice])

  const handleMoveSelectedColumnsLeft = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('移動する列を選択してください。', 'Select columns to move.'), tone: 'error' })
      return
    }
    if (!columns.length) {
      setNotice({ text: createLocalizedText('移動できる列がありません。', 'No columns can be moved.'), tone: 'error' })
      return
    }
    const start = Math.max(0, Math.min(selection.startCol, columns.length - 1))
    const end = Math.max(0, Math.min(selection.endCol, columns.length - 1))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    if (normalizedStart === 0) {
      setNotice({
        text: createLocalizedText('これ以上左に移動できません。', 'Cannot move any further left.'),
        tone: 'error',
      })
      return
    }
    const nextOrder = [...columns]
    const blockLength = normalizedEnd - normalizedStart + 1
    const block = nextOrder.splice(normalizedStart, blockLength)
    nextOrder.splice(normalizedStart - 1, 0, ...block)
    setColumnOrder(() => nextOrder)
    reselectColumnRange(normalizedStart - 1, normalizedEnd - 1)
    setNotice({
      text: createLocalizedText('選択列を左へ移動しました。', 'Moved the selected columns left.'),
      tone: 'success',
    })
  }, [selection, columns, setColumnOrder, reselectColumnRange, setNotice])

  const handleMoveSelectedColumnsRight = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('移動する列を選択してください。', 'Select columns to move.'), tone: 'error' })
      return
    }
    if (!columns.length) {
      setNotice({ text: createLocalizedText('移動できる列がありません。', 'No columns can be moved.'), tone: 'error' })
      return
    }
    const maxIndex = columns.length - 1
    const start = Math.max(0, Math.min(selection.startCol, maxIndex))
    const end = Math.max(0, Math.min(selection.endCol, maxIndex))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    if (normalizedEnd >= maxIndex) {
      setNotice({
        text: createLocalizedText('これ以上右に移動できません。', 'Cannot move any further right.'),
        tone: 'error',
      })
      return
    }
    const nextOrder = [...columns]
    const blockLength = normalizedEnd - normalizedStart + 1
    const block = nextOrder.splice(normalizedStart, blockLength)
    nextOrder.splice(normalizedStart + 1, 0, ...block)
    setColumnOrder(() => nextOrder)
    reselectColumnRange(normalizedStart + 1, normalizedEnd + 1)
    setNotice({
      text: createLocalizedText('選択列を右へ移動しました。', 'Moved the selected columns right.'),
      tone: 'success',
    })
  }, [selection, columns, setColumnOrder, reselectColumnRange, setNotice])

  const handleDeleteSelectedColumns = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('削除する列を選択してください。', 'Select columns to delete.'), tone: 'error' })
      return
    }
    if (!columns.length) {
      setNotice({ text: createLocalizedText('削除できる列がありません。', 'No columns can be deleted.'), tone: 'error' })
      return
    }
    const maxIndex = columns.length - 1
    const start = Math.max(0, Math.min(selection.startCol, maxIndex))
    const end = Math.max(0, Math.min(selection.endCol, maxIndex))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    const targetColumns = columns.slice(normalizedStart, normalizedEnd + 1)
    if (!targetColumns.length) {
      setNotice({
        text: createLocalizedText('削除できる列が見つかりません。', 'No deletable columns were found.'),
        tone: 'error',
      })
      return
    }
    const targetColumnSet = new Set(targetColumns)
    const remainingColumns = columns.filter((key) => !targetColumnSet.has(key))
    const nextRows = remainingColumns.length
      ? rows.map((row) => {
          const nextRow = { ...row }
          targetColumns.forEach((key) => {
            delete nextRow[key]
          })
          return nextRow
        })
      : []
    updateRows(nextRows)
    setColumnOrder(() => remainingColumns)
    clearSelection()
    const message = remainingColumns.length
      ? createLocalizedText(`${targetColumns.length}列を削除しました。`, `Deleted ${targetColumns.length} columns.`)
      : createLocalizedText('すべての列を削除しました。', 'Deleted all columns.')
    setNotice({ text: message, tone: 'success' })
  }, [selection, columns, rows, updateRows, setColumnOrder, clearSelection, setNotice])

  const canMoveSelectedRowsUp = Boolean(selection && selection.startRow > 0)
  const canMoveSelectedRowsDown = Boolean(selection && rows.length > 0 && selection.endRow < rows.length - 1)
  const canMoveSelectedColumnsLeft = Boolean(selection && selection.startCol > 0)
  const canMoveSelectedColumnsRight = Boolean(
    selection && columns.length > 0 && selection.endCol < columns.length - 1,
  )

  const handleDeleteSelectedRows = React.useCallback((): void => {
    if (!selection) {
      setNotice({ text: createLocalizedText('削除する行を選択してください。', 'Select rows to delete.'), tone: 'error' })
      return
    }
    if (!rows.length) {
      setNotice({ text: createLocalizedText('削除できる行がありません。', 'No rows can be deleted.'), tone: 'error' })
      return
    }
    const maxIndex = rows.length - 1
    const start = Math.max(0, Math.min(selection.startRow, maxIndex))
    const end = Math.max(0, Math.min(selection.endRow, maxIndex))
    const normalizedStart = Math.min(start, end)
    const normalizedEnd = Math.max(start, end)
    const nextRows = rows.filter((_, index) => index < normalizedStart || index > normalizedEnd)
    updateRows(nextRows)
    clearSelection()
    const removedCount = normalizedEnd - normalizedStart + 1
    setNotice({
      text: createLocalizedText(`${removedCount}行を削除しました。`, `Deleted ${removedCount} rows.`),
      tone: 'success',
    })
  }, [selection, rows, updateRows, clearSelection, setNotice])

  const handleDeleteSheetByIndex = React.useCallback(
    (index: number) => {
      deleteSheet(index)
    },
    [deleteSheet],
  )

  return {
    history: { ...history, undo: () => navigateHistory('undo'), redo: () => navigateHistory('redo') },
    notice,
    yamlBuffer,
    setYamlBuffer,
    tableYaml,
    captureSave,
    setCellDraftDirty,
    setUnloadWarningSuppressed,
    confirmDiscardChanges,
    sheets,
    activeSheetIndex,
    setActiveSheetIndex,
    handleSelectSheet: (index: number) => {
      clearSelection()
      setActiveSheetIndex(index)
    },
    currentSheetName: activeSheetName,
    rows: computedRows,
    columns,
    handleAddRow,
    handleInsertRowBelowSelection,
    handleMoveSelectedRowsUp,
    handleMoveSelectedRowsDown,
    handleAddColumn,
    handleInsertColumnRightOfSelection,
    handleMoveSelectedColumnsLeft,
    handleMoveSelectedColumnsRight,
    handleDeleteSelectedColumns,
    handleDeleteSelectedRows,
    handleAddSheet,
    handleDeleteSheet: handleDeleteSheetByIndex,
    handleRenameSheet,
    moveColumn,
    applyYamlBuffer,
    ingestYamlContent,
    handleFileUpload,
    handleDownloadYaml,
    handleCopyYaml,
    bulkValue,
    setBulkValue,
    applyBulkInput,
    selectionTextColor,
    selectionBackgroundColor,
    applySelectionTextColor,
    applySelectionBackgroundColor,
    clearSelectionStyles,
    applySelectionFunction,
    copySelectionFunctionConfig,
    pasteSelectionFunctionConfig,
    handleRowNumberClick,
    handleColumnHeaderClick,
    canMoveSelectedRowsUp,
    canMoveSelectedRowsDown,
    canMoveSelectedColumnsLeft,
    canMoveSelectedColumnsRight,
    canDeleteSheet: sheets.length > 1,
    selection,
    activeRange,
    fillPreview,
    selectionSummary,
    selectionFunctionSummary,
    clearSelection,
    handleCellPointerDown,
    handleCellPointerEnter,
    handleCellClick,
    handleCellDoubleClick,
    handleTableKeyDown,
    startFillDrag,
    handleCellChange,
    handlePaste,
    isFillDragActive,
    editingCell,
    handleCellEditorBlur,
    handleCellEditorKeyDown,
    macroFunctions: registeredFunctions,
    loadedMacroModules: loadedModules,
    loadWasmModule,
    sheetColumns,
  }
}
