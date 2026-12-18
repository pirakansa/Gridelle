// File Header: Hook responsible for spreadsheet data state and YAML/column operations.
import React from 'react'
import { useI18n } from '../../../utils/i18n'
import {
  stringifyWorkbook,
  parseWorkbook,
  type TableRow,
  type TableSheet,
  cloneRow,
  createCell,
} from '../../../services/workbookService'
import { copyText } from '../../../services/clipboardService'
import { downloadTextFile, readFileAsText } from '../../../services/fileTransferService'
import { createLocalizedText, type LocalizedText, type Notice } from '../types'
import type { WorkbookHistory } from './internal/useWorkbookHistory'
import { useSheetState } from './internal/useSheetState'
import { createSheetState, stripSheetState } from './internal/spreadsheetDataUtils'
import { parseWorkbookAsync } from '../../../services/yamlWorkerClient'
import { stringifyWorkbookAsync } from '../../../services/yamlStringifyWorkerClient'
import { TABLE_STORAGE_KEY, BUFFER_STORAGE_KEY } from '../../../utils/storageKeys'

type ParseLifecycleHooks = {
  onParseStart?: () => void
  onParseSuccess?: () => void
  onParseError?: (_error: Error) => void
}

type UseSpreadsheetDataController = {
  history: WorkbookHistory
  notice: Notice | null
  setNotice: React.Dispatch<React.SetStateAction<Notice | null>>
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
  rows: TableRow[]
  columns: string[]
  columnOrder: string[]
  setColumnOrder: React.Dispatch<React.SetStateAction<string[]>>
  updateRows: (_rows: TableRow[]) => void
  handleAddRow: () => void
  handleAddColumn: () => void
  handleAddSheet: () => void
  handleDeleteSheet: (_index?: number) => void
  handleRenameSheet: (_index: number, _name: string) => void
  moveColumn: (_columnKey: string, _direction: 'left' | 'right') => void
  applyYamlBuffer: () => void
  ingestYamlContent: (
    _content: string,
    _options?: {
      successNotice?: LocalizedText
      errorNoticePrefix?: LocalizedText
    },
  ) => Promise<boolean>
  handleFileUpload: (_event: React.ChangeEvent<HTMLInputElement>, _onLoaded?: () => void) => void
  handleDownloadYaml: () => void
  handleCopyYaml: () => Promise<void>
  handleCellChange: (_rowIndex: number, _columnKey: string, _value: string) => void
}

const readPersistedValue = (key: string): string | null => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null
  }
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

const writePersistedValue = (key: string, value: string): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return
  }
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // ignore storage write failures (quota, privacy mode, etc.)
  }
}

const removePersistedValue = (key: string): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return
  }
  try {
    window.localStorage.removeItem(key)
  } catch {
    // noop
  }
}

// Function Header: Manages sheets/rows/YAML state and exposes primary data mutations.
export const useSpreadsheetDataController = (
  initialSheets: TableSheet[],
  parseHooks?: ParseLifecycleHooks,
): UseSpreadsheetDataController => {
  const persistenceDefaults = React.useMemo(() => {
    const fallbackYaml = stringifyWorkbook(createSheetState(initialSheets).map(stripSheetState))
    if (typeof window === 'undefined') {
      return {
        initialSheets,
        initialTableYaml: fallbackYaml,
        initialYamlBuffer: fallbackYaml,
      }
    }

    const storedTableYaml = readPersistedValue(TABLE_STORAGE_KEY)
    if (storedTableYaml) {
      try {
        const parsedSheets = parseWorkbook(storedTableYaml)
        const storedBuffer = readPersistedValue(BUFFER_STORAGE_KEY)
        return {
          initialSheets: parsedSheets,
          initialTableYaml: storedTableYaml,
          initialYamlBuffer: storedBuffer ?? storedTableYaml,
        }
      } catch {
        removePersistedValue(TABLE_STORAGE_KEY)
        removePersistedValue(BUFFER_STORAGE_KEY)
      }
    }

    return {
      initialSheets,
      initialTableYaml: fallbackYaml,
      initialYamlBuffer: fallbackYaml,
    }
  }, [initialSheets])

  const [notice, setNotice] = React.useState<Notice | null>(null)
  const { select } = useI18n()
  const [yamlDraft, setYamlDraft] = React.useState<string | null>(() =>
    persistenceDefaults.initialTableYaml === persistenceDefaults.initialYamlBuffer
      ? null
      : persistenceDefaults.initialYamlBuffer,
  )

  const {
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
  } = useSheetState({ initialSheets: persistenceDefaults.initialSheets, setNotice })

  const parseRequestIdRef = React.useRef<number>(0)

  const sheetsMemo = React.useMemo(() => sheets.map(stripSheetState), [sheets])
  const [serializedWorkbook, setSerializedWorkbook] = React.useState<{
    source: typeof sheetsMemo | null
    yaml: string
  }>({
    source: null,
    yaml: persistenceDefaults.initialTableYaml,
  })
  const tableYaml = serializedWorkbook.yaml

  const [savedWorkbook, setSavedWorkbook] = React.useState<
    { sheets: typeof sheets } | { yaml: string }
  >({ sheets })
  const saveSequence = React.useRef(0)
  const lastSavedSequence = React.useRef(0)
  const yamlBuffer = yamlDraft ?? tableYaml
  const [cellDraftDirty, setCellDraftDirty] = React.useState(false)
  const unloadWarningSuppressed = React.useRef(false)
  // A serialized comparison can clear the warning only for the current snapshot.
  const matchesSavedWorkbook = 'sheets' in savedWorkbook
    ? sheets === savedWorkbook.sheets
    : serializedWorkbook.source === sheetsMemo && tableYaml === savedWorkbook.yaml
  const workbookDirty = !matchesSavedWorkbook || cellDraftDirty
  const draftDirty = yamlDraft !== null
  const hasUnsavedChanges = workbookDirty || draftDirty

  // Function Header: Ask before an action discards workbook edits or unapplied YAML.
  const confirmDiscardChanges = React.useCallback((scope: 'all' | 'workbook' | 'draft' = 'all') => {
    const dirty = scope === 'workbook' ? workbookDirty : scope === 'draft' ? draftDirty : hasUnsavedChanges
    return !dirty || window.confirm(select(
      '未保存の変更があります。変更を破棄して続行しますか？',
      'You have unsaved changes. Discard them and continue?',
    ))
  }, [draftDirty, hasUnsavedChanges, select, workbookDirty])
  const latestConfirmDiscard = React.useRef(confirmDiscardChanges)
  React.useLayoutEffect(() => {
    latestConfirmDiscard.current = confirmDiscardChanges
  }, [confirmDiscardChanges])

  // Function Header: Suppress a duplicate prompt during explicitly confirmed logout.
  const setUnloadWarningSuppressed = React.useCallback((suppressed: boolean) => {
    unloadWarningSuppressed.current = suppressed
  }, [])

  React.useLayoutEffect(() => {
    if (!hasUnsavedChanges) {
      return
    }
    // Function Header: Request the browser's native navigation warning.
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (unloadWarningSuppressed.current) {
        return
      }
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [hasUnsavedChanges])

  // Function Header: Save the exact workbook snapshot captured for export.
  const captureSave = React.useCallback(() => {
    const sequence = ++saveSequence.current
    return {
      content: stringifyWorkbook(sheetsMemo),
      markSaved: (normalizedContent?: string) => {
        if (sequence > lastSavedSequence.current) {
          lastSavedSequence.current = sequence
          setSavedWorkbook(normalizedContent === undefined ? { sheets } : { yaml: normalizedContent })
        }
      },
    }
  }, [sheets, sheetsMemo])

  // Function Header: Keep unapplied text separate from generated workbook YAML.
  const setYamlBuffer = React.useCallback((value: string) => {
    setYamlDraft(value === tableYaml ? null : value)
  }, [tableYaml])

  React.useEffect(() => {
    let cancelled = false

    if (sheetsMemo.length === 0) {
      setSerializedWorkbook({ source: sheetsMemo, yaml: '[]\n' })
      return
    }

    stringifyWorkbookAsync(sheetsMemo)
      .then((yaml) => {
        if (!cancelled) {
          setSerializedWorkbook({ source: sheetsMemo, yaml })
        }
      })
      .catch(() => {
        if (!cancelled) {
          const fallbackYaml = stringifyWorkbook(sheetsMemo)
          setSerializedWorkbook({ source: sheetsMemo, yaml: fallbackYaml })
        }
      })

    return () => {
      cancelled = true
    }
  }, [sheetsMemo])

  React.useEffect(() => {
    writePersistedValue(TABLE_STORAGE_KEY, tableYaml)
  }, [tableYaml])

  React.useEffect(() => {
    writePersistedValue(BUFFER_STORAGE_KEY, yamlBuffer)
  }, [yamlBuffer])

  const parseAndApplyYaml = React.useCallback(
    async (
      content: string,
      options?: { successNotice?: LocalizedText; errorNoticePrefix?: LocalizedText },
      source: 'import' | 'editor' = 'import',
    ): Promise<boolean> => {
      const requestId = ++parseRequestIdRef.current

      try {
        const parsedSheets = await parseWorkbookAsync(content, {
          onParseStart: () => parseHooks?.onParseStart?.(),
          onParseSuccess: () => parseHooks?.onParseSuccess?.(),
          onParseError: (error: Error) => parseHooks?.onParseError?.(error),
        })

        if (parseRequestIdRef.current !== requestId) {
          return false
        }
        if (!latestConfirmDiscard.current(source === 'import' ? 'all' : 'workbook')) {
          return false
        }

        const parsed = createSheetState(parsedSheets)
        replaceSheets(parsed)
        if (source === 'import') {
          lastSavedSequence.current = ++saveSequence.current
          setSavedWorkbook({ sheets: parsed })
          setYamlDraft(null)
        } else {
          setYamlDraft((draft) => draft === content ? null : draft)
        }
        setNotice({
          text:
            options?.successNotice ??
            createLocalizedText('YAMLをテーブルに反映しました。', 'Applied the YAML to the table.'),
          tone: 'success',
        })
        return true
      } catch (error) {
        if (parseRequestIdRef.current !== requestId) {
          throw error
        }
        const message = error instanceof Error ? error.message : String(error)
        const noticeText = options?.errorNoticePrefix
          ? {
              ja: `${options.errorNoticePrefix.ja}: ${message}`,
              en: `${options.errorNoticePrefix.en}: ${message}`,
            }
          : createLocalizedText(message, message)
        setNotice({ text: noticeText, tone: 'error' })
        throw error
      }
    },
    [parseHooks, replaceSheets],
  )

  const applyYamlBuffer = React.useCallback((): void => {
    if (yamlDraft === null) {
      return
    }
    void parseAndApplyYaml(yamlDraft, undefined, 'editor').catch(() => {
      // Error notice already handled inside parseAndApplyYaml.
    })
  }, [parseAndApplyYaml, yamlDraft])

  const handleFileUpload = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>, onLoaded?: () => void): void => {
      const input = event.target
      const file = input.files?.[0]
      input.value = ''
      if (!file) {
        return
      }

      readFileAsText(file)
        .then((content) => {
          void parseAndApplyYaml(content, {
            successNotice: createLocalizedText('ファイルを読み込みました。', 'Loaded the file.'),
            errorNoticePrefix: createLocalizedText(
              'アップロードしたファイルを解析できませんでした',
              'Failed to parse the uploaded file',
            ),
          }).then((loaded) => {
            if (loaded) {
              onLoaded?.()
            }
          }).catch(() => {
            // Notice already handled in parseAndApplyYaml.
          })
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : String(error)
          setNotice({
            text: createLocalizedText(
              `ファイルの読み込みに失敗しました: ${message}`,
              `Failed to read the file: ${message}`,
            ),
            tone: 'error',
          })
        })
    },
    [parseAndApplyYaml, setNotice],
  )

  const handleDownloadYaml = React.useCallback((): void => {
    const save = captureSave()
    downloadTextFile('table.yaml', save.content)
    save.markSaved()
    setNotice({ text: createLocalizedText('table.yaml をダウンロードしました。', 'Downloaded table.yaml.'), tone: 'success' })
  }, [captureSave])

  const handleCopyYaml = React.useCallback(async (): Promise<void> => {
    try {
      await copyText(tableYaml)
      setNotice({
        text: createLocalizedText('YAMLをクリップボードにコピーしました。', 'Copied the YAML to the clipboard.'),
        tone: 'success',
      })
    } catch {
      setNotice({
        text: createLocalizedText('クリップボードへのコピーに失敗しました。', 'Failed to copy to the clipboard.'),
        tone: 'error',
      })
    }
  }, [tableYaml])

  const handleCellChange = React.useCallback(
    (rowIndex: number, columnKey: string, value: string): void => {
      const nextRows = rows.map((row, index) => {
        if (index !== rowIndex) {
          return row
        }
        const nextRow = cloneRow(row)
        const existing = nextRow[columnKey] ?? createCell()
        const nextCell = {
          ...existing,
          value,
        }
        if (nextCell.func) {
          delete nextCell.func
        }
        nextRow[columnKey] = nextCell
        return nextRow
      })
      updateRows(nextRows)
    },
    [rows, updateRows],
  )

  return {
    notice,
    setNotice,
    yamlBuffer,
    setYamlBuffer,
    tableYaml,
    setCellDraftDirty,
    setUnloadWarningSuppressed,
    confirmDiscardChanges,
    captureSave,
    history,
    sheets: sheetsMemo,
    activeSheetIndex,
    setActiveSheetIndex,
    rows,
    columns,
    columnOrder,
    setColumnOrder,
    updateRows,
    handleAddRow: addRow,
    handleAddColumn: addColumn,
    handleAddSheet: addSheet,
    handleDeleteSheet: deleteSheet,
    handleRenameSheet: renameSheet,
    moveColumn,
    applyYamlBuffer,
    ingestYamlContent: parseAndApplyYaml,
    handleFileUpload,
    handleDownloadYaml,
    handleCopyYaml,
    handleCellChange,
  }
}
