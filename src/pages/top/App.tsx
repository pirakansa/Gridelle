// File Header: Page-level component orchestrating the spreadsheet playground layout.
import React from 'react'
import { layoutTheme } from '../../utils/Theme'
import { redirectToLogin } from '../../utils/navigation'
import { clearAppStorage } from '../../utils/storageCleanup'
import { useSpreadsheetState } from './useSpreadsheetState'
import SpreadsheetTable from '../../components/block/SpreadsheetTable'
import MenuHeader from '../../components/block/MenuHeader'
import YamlPanel from '../../components/block/YamlPanel'
import SettingsOverlay from '../../components/block/SettingsOverlay'
import SheetTabsBar from '../../components/block/SheetTabsBar'
import GithubIntegrationPanel, {
  type GithubIntegrationLoadedFileInfo,
  type GithubIntegrationSaveNotice,
} from '../../components/block/GithubIntegrationPanel'
import {
  clearStoredProviderToken,
  getAuthClient,
  getLoginMode,
  getStoredProviderToken,
  setLoginMode,
  type AuthUser,
  type LoginMode,
} from '../../services/auth'
import {
  GithubRepositoryAccessError,
  commitRepositoryFileUpdate,
} from '../../services/githubRepositoryAccessService'
import GithubSavePreview from './GithubSavePreview'
import { createLocalizedText } from './types'

const DEFAULT_GITHUB_COMMIT_MESSAGE = 'Update'

type LoadedGithubFile = GithubIntegrationLoadedFileInfo & { yaml: string }
type GithubSavePreviewState = {
  file: LoadedGithubFile
  proposedContent?: string
  normalizedContent?: string
  save: { content: string; markSaved: (_normalizedContent?: string) => void }
}

// Function Header: Composes the top page using modular sub-components wired to state hooks.
export default function App(): React.ReactElement {
  const authClient = React.useMemo(() => getAuthClient(), [])
  const [isYamlInputOpen, setYamlInputOpen] = React.useState<boolean>(false)
  const [isGithubIntegrationOpen, setGithubIntegrationOpen] = React.useState<boolean>(false)
  const [githubRepositoryUrl, setGithubRepositoryUrl] = React.useState<string>('')
  const latestGithubFile = React.useRef<LoadedGithubFile | null>(null)
  const githubSaveTrigger = React.useRef<HTMLElement | null>(null)
  const [githubSavePreview, setGithubSavePreview] = React.useState<GithubSavePreviewState | null>(null)
  const [githubLastLoadedFile, setGithubLastLoadedFile] = React.useState<GithubIntegrationLoadedFileInfo | null>(null)
  const [isGithubSaveInProgress, setGithubSaveInProgress] = React.useState<boolean>(false)
  const [githubSaveNotice, setGithubSaveNotice] = React.useState<GithubIntegrationSaveNotice | null>(null)
  const [loginMode, setLoginModeState] = React.useState<LoginMode | null>(() => getLoginMode())
  const [currentUser, setCurrentUser] = React.useState<AuthUser | null>(null)
  const [isLoggingOut, setLoggingOut] = React.useState<boolean>(false)
  const spreadsheet = useSpreadsheetState(isLoggingOut)
  const [logoutError, setLogoutError] = React.useState<string | null>(null)
  const [menuHeaderHeight, setMenuHeaderHeight] = React.useState<number>(0)
  const [windowHeight, setWindowHeight] = React.useState<number>(() => {
    if (typeof window === 'undefined') {
      return 0
    }
    return window.innerHeight
  })

  React.useEffect(() => {
    if (!loginMode) {
      const storedMode = getLoginMode()
      if (storedMode) {
        setLoginModeState(storedMode)
      }
    }
  }, [loginMode])

  React.useEffect(() => {
    const unsubscribe = authClient.subscribeAuthState({
      onAuthenticated: (session) => {
        setCurrentUser(session.user)
        setLogoutError(null)

        const mode = session.loginMode
        setLoginMode(mode)
        setLoginModeState(mode)

        if (mode === 'guest') {
          clearStoredProviderToken('github')
          return
        }

        if (!session.accessToken && !getStoredProviderToken('github')) {
          redirectToLogin()
        }
      },
      onSignedOut: () => {
        clearAppStorage()
        setLoginModeState(null)
        setCurrentUser(null)
        redirectToLogin()
      },
      onError: (authError) => {
        console.error('認証状態の監視でエラーが発生しました', authError)
        setLogoutError('認証状態の取得に失敗しました。再度ログインし直してください。')
      },
    })

    return () => {
      unsubscribe()
    }
  }, [authClient])

  const openYamlInput = React.useCallback(() => {
    setYamlInputOpen(true)
  }, [])

  const closePanel = React.useCallback(() => {
    setYamlInputOpen(false)
  }, [])

  const openGithubIntegration = React.useCallback(() => {
    setGithubIntegrationOpen(true)
  }, [])

  const closeGithubIntegration = React.useCallback(() => {
    setGithubIntegrationOpen(false)
    githubSaveTrigger.current = null
    setGithubSavePreview(null)
  }, [])

  const handleRepositoryUrlSubmit = React.useCallback((url: string) => {
    setGithubRepositoryUrl(url)
  }, [])

  const handleGithubYamlLoaded = React.useCallback(
    async ({ yaml, ...info }: GithubIntegrationLoadedFileInfo & { yaml: string }) => {
      try {
        const loaded = await spreadsheet.ingestYamlContent(yaml, {
          successNotice: createLocalizedText(
            `GitHubから ${info.filePath} を読み込みました。`,
            `Loaded ${info.filePath} from GitHub.`,
          ),
          errorNoticePrefix: createLocalizedText(
            'GitHubファイルの解析に失敗しました',
            'Failed to parse the GitHub file',
          ),
        })
        if (!loaded) {
          return
        }
        latestGithubFile.current = { ...info, yaml }
        setGithubLastLoadedFile(info)
        setGithubSaveNotice(null)
        closeGithubIntegration()
      } catch (error) {
        console.error('GitHubファイルの取り込みでエラーが発生しました', error)
      }
    },
    [closeGithubIntegration, setGithubLastLoadedFile, spreadsheet],
  )

  // Function Header: Disconnect the repository target after a successful local import.
  const handleLocalFileUpload = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    spreadsheet.handleFileUpload(event, () => {
      latestGithubFile.current = null
      setGithubSavePreview(null)
      setGithubLastLoadedFile(null)
      setGithubSaveNotice(null)
    })
  }, [spreadsheet])

  // Function Header: Capture the exact payload that the user will review.
  const prepareGithubFileSave = React.useCallback(() => {
    const loadedFile = latestGithubFile.current
    if (!loadedFile || loadedFile.mode !== 'repository' || isGithubSaveInProgress) {
      return
    }

    setGithubSaveNotice(null)
    githubSaveTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setGithubSavePreview({ file: loadedFile, save: spreadsheet.captureSave() })
  }, [isGithubSaveInProgress, spreadsheet])

  // Function Header: Write the reviewed payload only while its original target is current.
  const handleGithubFileSave = React.useCallback(async () => {
    if (!githubSavePreview || isGithubSaveInProgress || latestGithubFile.current !== githubSavePreview.file) {
      return
    }
    const { file: loadedFile, save, proposedContent = save.content } = githubSavePreview
    setGithubSavePreview(null)
    setGithubSaveNotice(null)
    setGithubSaveInProgress(true)

    try {
      const sha = await commitRepositoryFileUpdate({
        repository: loadedFile.repository,
        branch: loadedFile.branch,
        filePath: loadedFile.filePath,
        content: proposedContent,
        expectedSha: loadedFile.sha ?? null,
        commitMessage: DEFAULT_GITHUB_COMMIT_MESSAGE,
      })
      if (latestGithubFile.current !== loadedFile) {
        return
      }
      const updatedFile = { ...loadedFile, sha, yaml: proposedContent }
      latestGithubFile.current = updatedFile
      setGithubLastLoadedFile(updatedFile)
      save.markSaved(githubSavePreview.normalizedContent)
      setGithubSaveNotice({
        tone: 'success',
        message: {
          ja: 'GitHubにUpdateコミットを作成しました。',
          en: 'Created an Update commit on GitHub.',
        },
      })
    } catch (error) {
      if (latestGithubFile.current !== loadedFile) {
        return
      }
      if (error instanceof GithubRepositoryAccessError) {
        setGithubSaveNotice({
          tone: 'error',
          message: {
            ja: error.jaMessage,
            en: error.enMessage,
          },
        })
      } else {
        setGithubSaveNotice({
          tone: 'error',
          message: {
            ja: 'GitHubへの保存に失敗しました。時間を置いて再度お試しください。',
            en: 'Failed to save to GitHub. Please try again later.',
          },
        })
      }
    } finally {
      setGithubSaveInProgress(false)
    }
  }, [githubSavePreview, isGithubSaveInProgress])

  React.useLayoutEffect(() => {
    if (!githubSavePreview && !isGithubSaveInProgress && isGithubIntegrationOpen) {
      githubSaveTrigger.current?.focus()
      githubSaveTrigger.current = null
    }
  }, [githubSavePreview, isGithubIntegrationOpen, isGithubSaveInProgress])

  const handleLogout = React.useCallback(async () => {
    if (isLoggingOut || !spreadsheet.confirmDiscardChanges()) {
      return
    }

    spreadsheet.setUnloadWarningSuppressed(true)
    setLoggingOut(true)
    setLogoutError(null)

    try {
      await authClient.logout()
      clearAppStorage()
      setLoginModeState(null)
      setCurrentUser(null)
    } catch (error) {
      spreadsheet.setUnloadWarningSuppressed(false)
      console.error('トップ画面のログアウト処理でエラーが発生しました', error)
      setLogoutError('ログアウトに失敗しました。時間を置いて再度お試しください。')
    } finally {
      setLoggingOut(false)
    }
  }, [authClient, isLoggingOut, setLoginModeState, spreadsheet])

  const handleCreateNewYaml = React.useCallback(() => {
    if (!spreadsheet.confirmDiscardChanges('draft')) {
      return
    }
    const template = [
      '- name: "Sheet 1"',
      '  rows:',
      '    - feature: ""',
      '      owner: ""',
      '      status: ""',
      '      effort: ""',
    ].join('\n')
    spreadsheet.setYamlBuffer(`${template}\n`)
  }, [spreadsheet])

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const handleResize = () => {
      setWindowHeight(window.innerHeight)
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  const tableHeight = React.useMemo(() => {
    if (windowHeight === 0 || menuHeaderHeight === 0) {
      return null
    }
    return Math.max(windowHeight - menuHeaderHeight, 0)
  }, [menuHeaderHeight, windowHeight])
  return (
    <div className={layoutTheme.pageShell} data-login-mode={loginMode ?? 'none'} inert={isLoggingOut}>
      <div className="contents" inert={githubSavePreview !== null}>
        <MenuHeader
          history={spreadsheet.history}
          onHeightChange={setMenuHeaderHeight}
          onYamlInputClick={openYamlInput}
          onGithubIntegrationClick={openGithubIntegration}
          notice={spreadsheet.notice}
          sheetNames={spreadsheet.sheets.map((sheet) => sheet.name)}
          currentSheetName={spreadsheet.currentSheetName}
          columns={spreadsheet.columns}
          onAddRow={spreadsheet.handleAddRow}
          onInsertRowBelowSelection={spreadsheet.handleInsertRowBelowSelection}
          onMoveSelectedRowsUp={spreadsheet.handleMoveSelectedRowsUp}
          onMoveSelectedRowsDown={spreadsheet.handleMoveSelectedRowsDown}
          onAddColumn={spreadsheet.handleAddColumn}
          onInsertColumnRightOfSelection={spreadsheet.handleInsertColumnRightOfSelection}
          onDeleteSelectedColumns={spreadsheet.handleDeleteSelectedColumns}
          onMoveSelectedColumnsLeft={spreadsheet.handleMoveSelectedColumnsLeft}
          onMoveSelectedColumnsRight={spreadsheet.handleMoveSelectedColumnsRight}
          canMoveSelectedColumnsLeft={spreadsheet.canMoveSelectedColumnsLeft}
          canMoveSelectedColumnsRight={spreadsheet.canMoveSelectedColumnsRight}
          canMoveSelectedRowsUp={spreadsheet.canMoveSelectedRowsUp}
          canMoveSelectedRowsDown={spreadsheet.canMoveSelectedRowsDown}
          onDeleteSelectedRows={spreadsheet.handleDeleteSelectedRows}
          selectionSummary={spreadsheet.selectionSummary}
          selectionFunctionSummary={spreadsheet.selectionFunctionSummary}
          onClearSelection={spreadsheet.clearSelection}
          hasSelection={Boolean(spreadsheet.selection)}
          bulkValue={spreadsheet.bulkValue}
          onBulkValueChange={spreadsheet.setBulkValue}
          onBulkApply={spreadsheet.applyBulkInput}
          selectionTextColor={spreadsheet.selectionTextColor}
          selectionBackgroundColor={spreadsheet.selectionBackgroundColor}
          onApplySelectionTextColor={spreadsheet.applySelectionTextColor}
          onApplySelectionBackgroundColor={spreadsheet.applySelectionBackgroundColor}
          onClearSelectionStyles={spreadsheet.clearSelectionStyles}
          onApplySelectionFunction={spreadsheet.applySelectionFunction}
          onCopySelectionFunction={spreadsheet.copySelectionFunctionConfig}
          onPasteSelectionFunction={spreadsheet.pasteSelectionFunctionConfig}
          selectionRange={spreadsheet.selection}
          macroFunctions={spreadsheet.macroFunctions}
          loadedMacroModules={spreadsheet.loadedMacroModules}
          onLoadWasmModule={spreadsheet.loadWasmModule}
          sheetColumns={spreadsheet.sheetColumns}
          loginMode={loginMode}
          userEmail={currentUser?.email ?? null}
          onLogout={handleLogout}
          isLoggingOut={isLoggingOut}
          logoutError={logoutError}
        />
        <main className={layoutTheme.contentWrapper}>
          <SpreadsheetTable
            availableHeight={tableHeight ?? undefined}
            rows={spreadsheet.rows}
            columns={spreadsheet.columns}
            activeRange={spreadsheet.activeRange}
            selection={spreadsheet.selection}
            fillPreview={spreadsheet.fillPreview}
            isFillDragActive={spreadsheet.isFillDragActive}
            editingCell={spreadsheet.editingCell}
            onRowNumberClick={spreadsheet.handleRowNumberClick}
            onColumnHeaderClick={spreadsheet.handleColumnHeaderClick}
            onPointerDown={spreadsheet.handleCellPointerDown}
            onPointerEnter={spreadsheet.handleCellPointerEnter}
            onCellClick={spreadsheet.handleCellClick}
            onCellDoubleClick={spreadsheet.handleCellDoubleClick}
            onTableKeyDown={spreadsheet.handleTableKeyDown}
            onStartFillDrag={spreadsheet.startFillDrag}
            onCellChange={spreadsheet.handleCellChange}
            onCellDraftChange={spreadsheet.setCellDraftDirty}
            onPaste={spreadsheet.handlePaste}
            onCellEditorBlur={spreadsheet.handleCellEditorBlur}
            onCellEditorKeyDown={spreadsheet.handleCellEditorKeyDown}
          />
          <SheetTabsBar
            sheetNames={spreadsheet.sheets.map((sheet) => sheet.name)}
            activeSheetIndex={spreadsheet.activeSheetIndex}
            onSelectSheet={spreadsheet.handleSelectSheet}
            onAddSheet={spreadsheet.handleAddSheet}
            onDeleteSheet={spreadsheet.handleDeleteSheet}
            onRenameSheet={spreadsheet.handleRenameSheet}
          />
        </main>
        {isYamlInputOpen && (
          <SettingsOverlay
            title="YAML入力 / プレビュー"
            description="YAMLを編集してテーブルへ反映できます。"
            onClose={closePanel}
            panelId="yaml-input"
          >
            <YamlPanel
              yamlBuffer={spreadsheet.yamlBuffer}
              notice={spreadsheet.notice}
              onChange={spreadsheet.setYamlBuffer}
              onApply={spreadsheet.applyYamlBuffer}
              onFileUpload={handleLocalFileUpload}
              onDownload={spreadsheet.handleDownloadYaml}
              onCopy={spreadsheet.handleCopyYaml}
              onCreateNew={handleCreateNewYaml}
            />
          </SettingsOverlay>
        )}
      </div>
      {isGithubIntegrationOpen && (
        <SettingsOverlay
          title="GitHubファイル連携"
          description="GitHub上のYAMLを読み込む機能のプレビューです。"
          onClose={closeGithubIntegration}
          panelId="github-file-actions"
        >
          {githubSavePreview ? (
            <GithubSavePreview
              repository={githubSavePreview.file.repository}
              path={githubSavePreview.file.filePath}
              branch={githubSavePreview.file.branch}
              before={githubSavePreview.file.yaml}
              after={githubSavePreview.proposedContent ?? githubSavePreview.save.content}
              originalProposal={githubSavePreview.save.content}
              onRevert={(content, normalizedContent) => setGithubSavePreview((current) =>
                current === githubSavePreview ? { ...current, proposedContent: content, normalizedContent } : current,
              )}
              onCancel={() => setGithubSavePreview(null)}
              onConfirm={handleGithubFileSave}
            />
          ) : null}
          <div hidden={githubSavePreview !== null}>
            <GithubIntegrationPanel
              initialRepositoryUrl={githubRepositoryUrl}
              onRepositoryUrlSubmit={handleRepositoryUrlSubmit}
              onYamlContentLoaded={handleGithubYamlLoaded}
              lastLoadedFileInfo={githubLastLoadedFile}
              onSaveLastLoadedFile={prepareGithubFileSave}
              isSavingLastLoadedFile={isGithubSaveInProgress}
              lastLoadedFileSaveNotice={githubSaveNotice}
            />
          </div>
        </SettingsOverlay>
      )}
    </div>
  )
}
