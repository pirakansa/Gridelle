// File Header: Session-local workbook history including sheet focus and column order.
import React from 'react'
import type { SheetState } from './spreadsheetDataUtils'

const HISTORY_LIMIT = 30

type Snapshot = {
  sheets: SheetState[]
  activeSheetIndex: number
}

type History = {
  past: Snapshot[]
  present: Snapshot
  future: Snapshot[]
}

export type WorkbookHistory = {
  canUndo: boolean
  canRedo: boolean
  undo: () => void
  redo: () => void
}

// Function Header: Track the final state of each React batch so row and column changes undo together.
export function useWorkbookHistory(initialSheets: SheetState[]) {
  const [sheets, setSheets] = React.useState(initialSheets)
  const [activeSheetIndex, setActiveSheetIndex] = React.useState(0)
  const [history, setHistory] = React.useState<History>({
    past: [],
    present: { sheets, activeSheetIndex },
    future: [],
  })
  const { past, present, future } = history

  // Navigation updates focus without consuming an edit or discarding redo.
  if (present.sheets !== sheets) {
    setHistory({
      past: [...past, present].slice(-HISTORY_LIMIT),
      present: { sheets, activeSheetIndex },
      future: [],
    })
  } else if (present.activeSheetIndex !== activeSheetIndex) {
    setHistory({ ...history, present: { sheets, activeSheetIndex } })
  }

  // Function Header: Install a historical snapshot without recording an edit.
  const restore = React.useCallback((next: History) => {
    setSheets(next.present.sheets)
    setActiveSheetIndex(next.present.activeSheetIndex)
    setHistory(next)
  }, [])

  // Function Header: Start a fresh history only when parsing succeeded.
  const replaceSheets = React.useCallback((next: SheetState[]) => {
    const clamp = (index: number) => Math.max(0, Math.min(index, next.length - 1))
    setSheets(next)
    setActiveSheetIndex(clamp)
    setHistory((current) => ({
      past: [],
      present: { sheets: next, activeSheetIndex: clamp(current.present.activeSheetIndex) },
      future: [],
    }))
  }, [])

  // Function Header: Rewind one workbook edit.
  const undo = React.useCallback(() => {
    if (past.length) {
      restore({ past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] })
    }
  }, [past, present, future, restore])

  // Function Header: Replay one previously undone edit.
  const redo = React.useCallback(() => {
    if (future.length) {
      restore({ past: [...past, present], present: future[0], future: future.slice(1) })
    }
  }, [past, present, future, restore])

  return {
    sheets, setSheets, activeSheetIndex, setActiveSheetIndex, replaceSheets,
    history: { canUndo: past.length > 0, canRedo: future.length > 0, undo, redo },
  }
}
