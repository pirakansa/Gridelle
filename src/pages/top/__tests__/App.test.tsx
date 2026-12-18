/// <reference types="vitest" />
import React from 'react'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key')
vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'test.firebaseapp.com')

type MockSession = {
  user: {
    id: string
    displayName: string | null
    email: string | null
    isAnonymous: boolean
    providerIds: string[]
  }
  loginMode: 'guest' | 'github'
  providerId: string | null
  accessToken: string | null
}

type MockAuthCallbacks = {
  onAuthenticated: (_session: MockSession) => void
  onSignedOut: () => void
  onError?: (_error: unknown) => void
}

const authServiceMocks = vi.hoisted(() => {
  const defaultSession: MockSession = {
    user: {
      id: 'guest-user',
      displayName: null,
      email: null,
      isAnonymous: true,
      providerIds: ['anonymous'],
    },
    loginMode: 'guest',
    providerId: 'guest',
    accessToken: null,
  }

  const state = {
    defaultSession,
    currentSession: defaultSession as MockSession | null,
    callbacks: null as MockAuthCallbacks | null,
    loginWithProviderMock: vi.fn<(_providerId: string) => Promise<MockSession>>(),
    loginAsGuestMock: vi.fn<() => Promise<MockSession>>(),
    logoutMock: vi.fn(async () => undefined),
    setSession: (session: MockSession | null) => {
      state.currentSession = session
      const callbacks = state.callbacks
      if (callbacks) {
        if (session) {
          callbacks.onAuthenticated(session)
        } else {
          callbacks.onSignedOut()
        }
      }
    },
  }

  return state
})

vi.mock('../../../services/auth', () => {
  const state = authServiceMocks

  const subscribeAuthState = (callbacks: MockAuthCallbacks) => {
    state.callbacks = callbacks
    const session = state.currentSession
    if (session) {
      callbacks.onAuthenticated(session)
    } else {
      callbacks.onSignedOut()
    }
    return () => {
      state.callbacks = null
    }
  }

  const authClient = {
    subscribeAuthState,
    loginWithProvider: state.loginWithProviderMock,
    loginAsGuest: state.loginAsGuestMock,
    logout: state.logoutMock,
    getLoginOptions: vi.fn(() => []),
  }

  const getAuthClient = vi.fn(() => authClient)

  const readTokenMap = () => {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return {} as Record<string, string>
    }

    const raw = window.sessionStorage.getItem('gridelle/auth/providerTokens')
    if (!raw) {
      const legacy = window.localStorage.getItem('gridelle/githubAccessToken')
      return legacy ? { github: legacy } : {}
    }

    try {
      return JSON.parse(raw) as Record<string, string>
    } catch (error) {
      console.error('Failed to parse provider tokens in test mock.', error)
      return {}
    }
  }

  const writeTokenMap = (map: Record<string, string>) => {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return
    }

    const entries = Object.entries(map).filter(([, value]) => Boolean(value))
    if (entries.length === 0) {
      window.sessionStorage.removeItem('gridelle/auth/providerTokens')
    } else {
      window.sessionStorage.setItem('gridelle/auth/providerTokens', JSON.stringify(Object.fromEntries(entries)))
    }
    window.localStorage.removeItem('gridelle/auth/providerTokens')
    window.localStorage.removeItem('gridelle/githubAccessToken')
  }

  const setStoredProviderToken = vi.fn((providerId: string, token: string | null) => {
    const map = readTokenMap()
    if (!token) {
      delete map[providerId]
      writeTokenMap(map)
      return
    }

    map[providerId] = token
    writeTokenMap(map)
  })

  const getStoredProviderToken = vi.fn((providerId: string) => {
    const map = readTokenMap()
    return map[providerId] ?? null
  })

  const getStoredProviderTokens = vi.fn(() => readTokenMap())

  const clearStoredProviderToken = vi.fn((providerId: string) => {
    setStoredProviderToken(providerId, null)
  })

  const clearAllStoredProviderTokens = vi.fn(() => {
    writeTokenMap({})
  })

  const setLoginMode = vi.fn((mode: string | null) => {
    if (typeof window === 'undefined' || !window.localStorage) {
      return
    }

    if (!mode) {
      window.localStorage.removeItem('gridelle/loginMode')
      return
    }

    window.localStorage.setItem('gridelle/loginMode', mode)
  })

  const getLoginMode = vi.fn(() => {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null
    }

    return window.localStorage.getItem('gridelle/loginMode')
  })

  return {
    getAuthClient,
    getLoginMode,
    setLoginMode,
    getStoredProviderToken,
    getStoredProviderTokens,
    setStoredProviderToken,
    clearStoredProviderToken,
    clearAllStoredProviderTokens,
    resetAuthClient: vi.fn(),
    configureAuthClient: vi.fn(),
    getRequiredEnv: vi.fn(),
    getAuthFirebaseConfig: vi.fn(() => ({
      apiKey: 'test-key',
      authDomain: 'test.example.com',
    })),
    PROVIDER_TOKEN_STORAGE_KEY: 'gridelle/auth/providerTokens',
    LEGACY_GITHUB_TOKEN_STORAGE_KEY: 'gridelle/githubAccessToken',
    LOGIN_MODE_STORAGE_KEY: 'gridelle/loginMode',
    __authServiceMocks: state,
  }
})

const {
  logoutMock,
  loginWithProviderMock,
  loginAsGuestMock,
  setSession: setAuthSession,
  defaultSession: defaultAuthSession,
} = authServiceMocks

vi.mock('../../../utils/navigation', () => ({
  redirectToLogin: vi.fn(),
  redirectToTop: vi.fn(),
}))

vi.mock('../../../services/githubRepositoryAccessService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../services/githubRepositoryAccessService')>(),
  commitRepositoryFileUpdate: vi.fn(),
}))

vi.mock('../../../components/block/GithubIntegrationPanel', () => ({
  default: (props: React.ComponentProps<typeof import('../../../components/block/GithubIntegrationPanel').default>) => (
    <>
      <button type="button" onClick={() => props.onYamlContentLoaded?.({
        yaml: '- name: Remote\n  rows:\n    - key: remote\n', repository: { owner: 'test', repository: 'fixtures' },
        branch: 'main', filePath: 'test.yaml', mode: 'repository', sha: 'loaded-sha',
      })}>Load GitHub fixture</button>
      <button type="button" onClick={() => props.onYamlContentLoaded?.({
        yaml: '- name: Remote\n  rows:\n    - key: first\n    - key: keep\n    - key: last\n',
        repository: { owner: 'test', repository: 'fixtures' },
        branch: 'main', filePath: 'partial.yaml', mode: 'repository', sha: 'partial-sha',
      })}>Load partial save fixture</button>
      {props.lastLoadedFileInfo && <button type="button" onClick={props.onSaveLastLoadedFile}>Save GitHub fixture</button>}
    </>
  ),
}))

import { commitRepositoryFileUpdate } from '../../../services/githubRepositoryAccessService'
import App from '../App'

const writeTextMock = vi.fn(async (_text: string) => undefined)
const TABLE_STORAGE_KEY = 'gridelle:tableYaml'
const BUFFER_STORAGE_KEY = 'gridelle:yamlBuffer'

beforeEach(() => {
  setAuthSession(defaultAuthSession)
  loginWithProviderMock.mockReset()
  loginAsGuestMock.mockReset()
  logoutMock.mockClear()
  loginWithProviderMock.mockResolvedValue(defaultAuthSession)
  loginAsGuestMock.mockResolvedValue(defaultAuthSession)
  writeTextMock.mockClear()
  const clipboard = { writeText: writeTextMock }
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: clipboard,
    configurable: true,
  })
  Object.defineProperty(window.navigator, 'clipboard', {
    value: clipboard,
    configurable: true,
  })
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.clear()
    window.sessionStorage.clear()
  }
})

describe('App', () => {
  it('advances the GitHub save SHA and disconnects after importing a local workbook', async () => {
    const user = userEvent.setup()
    setAuthSession({ ...defaultAuthSession, loginMode: 'github', accessToken: 'fake-token' })
    localStorage.setItem('gridelle/loginMode', 'github')
    const commit = vi.mocked(commitRepositoryFileUpdate)
    let finishPendingSave: (_sha: string) => void = () => undefined
    const pendingSave = new Promise<string>((resolve) => { finishPendingSave = resolve })
    commit.mockReset().mockResolvedValueOnce('first-save-sha').mockResolvedValueOnce('second-save-sha')
      .mockReturnValueOnce(pendingSave)
    render(<App />)

    const openGitHub = async () => {
      await user.click(screen.getByTestId('menu-tab-file'))
      await user.click(screen.getByRole('button', { name: 'GitHubファイル連携' }))
    }
    await openGitHub()
    await user.click(screen.getByRole('button', { name: 'Load GitHub fixture' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await openGitHub()
    const save = screen.getByRole('button', { name: 'Save GitHub fixture' })
    const confirmSave = async () => user.click(screen.getByRole('button', { name: '変更を確認して保存' }))
    await user.click(save)
    expect(commit).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'GitHubに保存する変更を確認' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(save).toHaveFocus()
    expect(commit).not.toHaveBeenCalled()
    await user.click(save)
    fireEvent.doubleClick(screen.getByTestId('cell-box-0-key'))
    const editor = screen.getByTestId('cell-0-key')
    fireEvent.change(editor, { target: { value: 'later edit' } })
    fireEvent.keyDown(editor, { key: 'Enter', code: 'Enter' })
    await confirmSave()
    await user.click(save)
    expect(screen.getByLabelText('YAMLの差分')).toHaveTextContent('later edit')
    await user.click(screen.getByRole('button', { name: 'この変更を保存対象から外す' }))
    expect(await screen.findByText('YAMLに変更はありません。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '変更を確認して保存' })).toBeDisabled()
    expect(commit).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '除外した変更をすべて戻す' }))
    expect(screen.getByLabelText('YAMLの差分')).toHaveTextContent('later edit')
    await confirmSave()
    expect(commit).toHaveBeenNthCalledWith(1, expect.objectContaining({ expectedSha: 'loaded-sha', content: expect.not.stringContaining('later edit') }))
    expect(commit).toHaveBeenNthCalledWith(2, expect.objectContaining({ expectedSha: 'first-save-sha', content: expect.stringContaining('later edit') }))
    await user.click(save)
    await confirmSave()
    expect(commit).toHaveBeenNthCalledWith(3, expect.objectContaining({ expectedSha: 'second-save-sha' }))

    await user.click(screen.getByRole('button', { name: '閉じる' }))
    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByTestId('open-yaml-panel'))
    await user.upload(screen.getByLabelText('YAMLファイルを読み込む'), new File(['- name: Local\n  rows:\n    - key: local\n'], 'local.yaml'))
    expect(await screen.findByTestId('cell-display-0-key')).toHaveTextContent('local')
    await act(async () => finishPendingSave('old-workbook-sha'))
    await user.click(screen.getByRole('button', { name: '閉じる' }))
    await openGitHub()
    expect(screen.queryByRole('button', { name: 'Save GitHub fixture' })).not.toBeInTheDocument()
  })
  it('saves only included changes and leaves the excluded edit in the workbook', async () => {
    const user = userEvent.setup()
    setAuthSession({ ...defaultAuthSession, loginMode: 'github', accessToken: 'fake-token' })
    localStorage.setItem('gridelle/loginMode', 'github')
    const commit = vi.mocked(commitRepositoryFileUpdate)
    commit.mockReset().mockResolvedValue('partial-save-sha')
    render(<App />)

    const openGitHub = async () => {
      await user.click(screen.getByTestId('menu-tab-file'))
      await user.click(screen.getByRole('button', { name: 'GitHubファイル連携' }))
    }
    await openGitHub()
    await user.click(screen.getByRole('button', { name: 'Load partial save fixture' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    for (const [index, value] of [[2, 'included'], [0, 'excluded']] as const) {
      fireEvent.doubleClick(screen.getByTestId(`cell-box-${index}-key`))
      const editor = screen.getByTestId(`cell-${index}-key`)
      fireEvent.change(editor, { target: { value } })
      fireEvent.keyDown(editor, { key: 'Enter', code: 'Enter' })
    }

    await openGitHub()
    const save = screen.getByRole('button', { name: 'Save GitHub fixture' })
    await user.click(save)
    const message = screen.getByRole('textbox', { name: 'コミットメッセージ' })
    expect(message).toHaveValue('Update')
    await user.clear(message)
    await user.type(message, '   ')
    expect(screen.getByRole('button', { name: '変更を確認して保存' })).toBeDisabled()
    expect(commit).not.toHaveBeenCalled()
    await user.type(message, 'Save selected rows  ')
    const exclude = screen.getAllByRole('button', { name: 'この変更を保存対象から外す' })
    expect(exclude).toHaveLength(2)
    await user.click(exclude[0])
    await waitFor(() => expect(screen.getByLabelText('YAMLの差分')).not.toHaveTextContent('excluded'))
    await user.click(screen.getByRole('button', { name: '変更を確認して保存' }))
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      commitMessage: 'Save selected rows',
      expectedSha: 'partial-sha',
      content: '- name: Remote\n  rows:\n    - key: first\n    - key: keep\n    - key: included\n',
    }))
    expect(screen.getByTestId('cell-display-0-key')).toHaveTextContent('excluded')
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)

    await user.click(save)
    expect(screen.getByRole('textbox', { name: 'コミットメッセージ' })).toHaveValue('Update')
    const nextDiff = screen.getByLabelText('YAMLの差分')
    expect(nextDiff).toHaveTextContent('+ - key: excluded')
    expect(nextDiff).not.toHaveTextContent('+ - key: included')
    await user.click(screen.getByRole('button', { name: 'キャンセル' }))
    await user.click(screen.getByRole('button', { name: '閉じる' }))

    const shouldWarn = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    await user.keyboard('{Control>}z{/Control}')
    expect(screen.getByTestId('cell-display-0-key')).toHaveTextContent('first')
    await waitFor(() => expect(shouldWarn()).toBe(false))
    await user.keyboard('{Control>}y{/Control}')
    expect(screen.getByTestId('cell-display-0-key')).toHaveTextContent('excluded')
    expect(shouldWarn()).toBe(true)
  })

  it('supports workbook history buttons and shortcuts outside editable fields', async () => {
    const user = userEvent.setup()
    render(<App />)
    const undo = screen.getByRole('button', { name: '元に戻す' })
    const redo = screen.getByRole('button', { name: 'やり直す' })
    expect(undo).toBeDisabled()
    expect(redo).toBeDisabled()
    await user.click(screen.getByTestId('menu-tab-structure'))
    await user.click(screen.getByRole('button', { name: '行を追加' }))
    expect(screen.getAllByTestId(/row-number-/)).toHaveLength(6)
    await user.click(undo)
    expect(screen.getAllByTestId(/row-number-/)).toHaveLength(5)
    await user.click(redo)
    expect(screen.getAllByTestId(/row-number-/)).toHaveLength(6)
    const field = document.createElement('textarea')
    document.body.appendChild(field)
    expect(fireEvent.keyDown(field, { ctrlKey: true, key: 'z' })).toBe(true)
    field.remove()
    expect(undo).toBeEnabled()
    fireEvent.keyDown(window, { ctrlKey: true, key: 'z' })
    expect(undo).toBeDisabled()
    fireEvent.keyDown(window, { metaKey: true, shiftKey: true, key: 'Z' })
    expect(undo).toBeEnabled()
    fireEvent.keyDown(window, { metaKey: true, key: 'z' })
    fireEvent.keyDown(window, { ctrlKey: true, key: 'y' })
    expect(screen.getAllByTestId(/row-number-/)).toHaveLength(6)
  })

  it('初期表示でサンプルYAMLをテーブルにレンダリングする', () => {
    render(<App />)
    expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('テーブル編集')
    expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('YAML Export')
    expect(within(screen.getByTestId('sheet-tab-0')).getByRole('button', { name: 'バックログ' })).toBeInTheDocument()
  })

  it('設定メニューのヘッダーを表示する', () => {
    render(<App />)
    expect(screen.getByLabelText('Gridelleメニュー')).toBeInTheDocument()
  })

  it('ユーザーメニューでログアウトボタンを確認できる', () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('menu-tab-user'))
    expect(screen.getByTestId('logout-button')).toBeInTheDocument()
  })

  it('warns when an active cell has an uncommitted change and stops after Escape', () => {
    render(<App />)
    const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    fireEvent.doubleClick(screen.getByTestId('cell-box-0-feature'))
    const editor = screen.getByTestId('cell-0-feature')
    expect(warns()).toBe(false)
    fireEvent.change(editor, { target: { value: 'uncommitted edit' } })
    expect(warns()).toBe(true)
    fireEvent.keyDown(editor, { key: 'Escape' })
    expect(warns()).toBe(false)
  })

  it('suppresses the unload prompt during confirmed logout and restores it on failure', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    let failLogout!: (_error: Error) => void
    let warnedDuringLogout: boolean | undefined
    logoutMock.mockImplementationOnce(() => {
      warnedDuringLogout = warns()
      return new Promise((_resolve, reject) => { failLogout = reject })
    })
    render(<App />)
    fireEvent.doubleClick(screen.getByTestId('cell-box-0-feature'))
    fireEvent.change(screen.getByTestId('cell-0-feature'), { target: { value: 'uncommitted edit' } })
    fireEvent.click(screen.getByTestId('menu-tab-user'))
    fireEvent.click(screen.getByTestId('logout-button'))
    expect(confirm).toHaveBeenCalledOnce()
    expect(warnedDuringLogout).toBe(false)
    await act(async () => failLogout(new Error('test logout failure')))
    expect(warns()).toBe(true)
    confirm.mockRestore()
    log.mockRestore()
  })

  it('ヘルプタブでバージョン情報を確認できる', () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('menu-tab-help'))
    expect(screen.getByTestId('app-version')).toHaveTextContent(import.meta.env.VITE_APP_VERSION)
  })

  it('各行に行番号を表示する', () => {
    render(<App />)
    const rowNumbers = Array.from({ length: 5 }, (_, index) =>
      within(screen.getByTestId(`row-number-${index}`)).getByRole('button', {
        name: `行${index + 1}を選択`,
      }).textContent,
    )
    expect(rowNumbers).toEqual(['1', '2', '3', '4', '5'])
  })

  it('メイン画面にYAML入力エリアを表示しない', () => {
    render(<App />)
    expect(screen.queryByTestId('yaml-textarea')).not.toBeInTheDocument()
  })

  it('メニューからYAML入力パネルを開閉できる', async () => {
    const user = userEvent.setup()
    await act(async () => {
      render(<App />)
    })

    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByRole('button', { name: 'YAML入力 / プレビュー' }))
    expect(await screen.findByRole('dialog', { name: 'YAML入力 / プレビュー' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '閉じる' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'YAML入力 / プレビュー' })).not.toBeInTheDocument()
    })
  })

  it('YAML出力画面のトリガーを表示しない', () => {
    render(<App />)
    expect(screen.queryByRole('button', { name: 'YAML出力' })).not.toBeInTheDocument()
  })

  it('YAML入力を反映するとテーブル内容が更新される', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByRole('button', { name: 'YAML入力 / プレビュー' }))
    const textarea = (await screen.findByTestId('yaml-textarea')) as HTMLTextAreaElement
    await user.clear(textarea)
    await user.type(
      textarea,
      '- name: 新シート{enter}  rows:{enter}    - feature: 新規カード{enter}      owner: Carol{enter}      status: DONE{enter}      effort: 2{enter}',
    )

    await user.click(screen.getByRole('button', { name: 'YAMLを反映' }))

    expect(await screen.findByTestId('cell-display-0-feature')).toHaveTextContent('新規カード')
  expect(screen.getByTestId('cell-display-0-owner')).toHaveTextContent('Carol')
    const firstTab = await screen.findByTestId('sheet-tab-0')
    expect(within(firstTab).getByRole('button', { name: '新シート' })).toBeInTheDocument()
  })

  it('YAMLを新規作成ボタンでテンプレートを挿入できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByRole('button', { name: 'YAML入力 / プレビュー' }))

    const textarea = (await screen.findByTestId('yaml-textarea')) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'dummy' } })
    const confirm = vi.spyOn(window, 'confirm')
    confirm.mockReturnValueOnce(false).mockReturnValueOnce(true)

    await user.click(screen.getByTestId('yaml-create-new'))
    expect(textarea.value).toBe('dummy')

    await user.click(screen.getByTestId('yaml-create-new'))
    confirm.mockRestore()

    await waitFor(() => {
      expect(textarea.value).toContain('name: "Sheet 1"')
      expect(textarea.value).toContain('rows:')
    })
  })

  it('YAMLの func sum を評価して列を集計する', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByRole('button', { name: 'YAML入力 / プレビュー' }))
    const textarea = (await screen.findByTestId('yaml-textarea')) as HTMLTextAreaElement
    await user.clear(textarea)
    await user.type(
      textarea,
      '- name: 集計{enter}  rows:{enter}    - metric: 5{enter}    - metric: 7{enter}    - metric:{enter}        value: ""{enter}        func:{enter}          name: sum{enter}          key: metric',
    )

    await user.click(screen.getByRole('button', { name: 'YAMLを反映' }))

    const metricCell = await screen.findByTestId('cell-display-2-metric')
    await waitFor(() => {
      expect(metricCell).toHaveTextContent('12')
    })
    const metricCellBox = screen.getByTestId('cell-box-2-metric')
    expect(metricCellBox).toHaveAttribute('data-has-function', 'true')
    expect(screen.getByTestId('cell-func-indicator-2-metric')).toHaveTextContent('Fx')
    await user.click(screen.getByTestId('menu-tab-selection'))
    await user.click(metricCellBox)
    await waitFor(() => {
      expect(screen.getByTestId('selection-function-summary').textContent).toContain('sum(key=metric)')
    })
  })

  it('関数設定をコピーして別セルへ貼り付けできる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-file'))
    await user.click(screen.getByRole('button', { name: 'YAML入力 / プレビュー' }))
    const textarea = (await screen.findByTestId('yaml-textarea')) as HTMLTextAreaElement
    await user.clear(textarea)
    await user.type(
      textarea,
      '- name: 集計{enter}  rows:{enter}    - metric: 5{enter}      total: ""{enter}    - metric: 7{enter}      total: ""{enter}' +
        '    - metric: 0{enter}      total:{enter}        value: ""{enter}        func:{enter}          name: sum{enter}          key: metric',
    )

    await user.click(screen.getByRole('button', { name: 'YAMLを反映' }))

    const sourceCell = await screen.findByTestId('cell-box-2-total')
    await user.click(sourceCell)
    await user.click(screen.getByTestId('menu-tab-selection'))
    await user.click(screen.getByTestId('copy-function-config'))

    const targetCell = screen.getByTestId('cell-box-0-total')
    await user.click(targetCell)
    await user.click(screen.getByTestId('paste-function-config'))

    await waitFor(() => {
      expect(screen.getByTestId('cell-box-0-total')).toHaveAttribute('data-has-function', 'true')
      expect(screen.getByTestId('cell-display-0-total')).toHaveTextContent('12')
    })
  })

  it('セルに複数行のテキストを入力できる', async () => {
    render(<App />)

    const editableBox = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(editableBox)
    const targetCell = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement
    fireEvent.change(targetCell, { target: { value: 'Line1\nLine2' } })
    expect(targetCell.value).toBe('Line1\nLine2')
    fireEvent.keyDown(targetCell, { key: 'Enter', code: 'Enter' })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature').textContent).toBe('Line1\nLine2')
    })
  })

  it('編集モード中にテキストエリアをクリックしても編集が継続する', async () => {
    const user = userEvent.setup()
    render(<App />)

    const editableBox = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(editableBox)
    const editor = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement

    await user.click(editor)

    expect(screen.getByTestId('cell-0-feature')).toBeInTheDocument()
    expect(editor).toHaveFocus()
  })

  it('列の並べ替えができる', async () => {
    const user = userEvent.setup()
    render(<App />)

    const beforeTitles = screen.getAllByTestId('column-title').map((node) => node.textContent)
    expect(beforeTitles).toEqual(['feature', 'owner', 'status', 'effort'])

    await user.click(screen.getByTestId('menu-tab-structure'))
    await user.click(screen.getByTestId('column-select-1'))

    const moveLeftButton = await screen.findByTestId('move-selected-columns-left')
    expect(moveLeftButton).toBeEnabled()
    await user.click(moveLeftButton)

    const afterTitles = screen.getAllByTestId('column-title').map((node) => node.textContent)
    expect(afterTitles).toEqual(['owner', 'feature', 'status', 'effort'])
  })

  it('列を追加すると自動採番された列が連続して追加される', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    await user.click(screen.getByRole('button', { name: '列を追加' }))

    await waitFor(() => {
      const titles = screen.getAllByTestId('column-title').map((node) => node.textContent)
      expect(titles).toContain('column_5')
    })

    expect(await screen.findByTestId('cell-display-0-column_5')).toHaveTextContent('')

    await user.click(screen.getByRole('button', { name: '列を追加' }))

    await waitFor(() => {
      const titles = screen.getAllByTestId('column-title').map((node) => node.textContent)
      expect(titles).toContain('column_6')
    })

    expect(await screen.findByTestId('cell-display-0-column_6')).toHaveTextContent('')
  })

  it('選択行の下に行を追加できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    const rowButton = within(screen.getByTestId('row-number-0')).getByRole('button', {
      name: '行1を選択',
    })
    await user.click(rowButton)

    const insertRowButton = screen.getByTestId('insert-row-below-selection')
    expect(insertRowButton).toBeEnabled()

    await user.click(insertRowButton)

    await waitFor(() => {
      expect(screen.getAllByTestId(/row-number-/)).toHaveLength(6)
    })

    const insertedRowCell = await screen.findByTestId('cell-display-1-feature')
    expect(insertedRowCell).toHaveTextContent('')
  })

  it('選択列の右に列を追加できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    await user.click(screen.getByTestId('column-select-0'))

    const insertColumnButton = screen.getByTestId('insert-column-right-of-selection')
    expect(insertColumnButton).toBeEnabled()

    await user.click(insertColumnButton)

    await waitFor(() => {
      const titles = screen.getAllByTestId('column-title').map((node) => node.textContent)
      expect(titles).toEqual(['feature', 'column_5', 'owner', 'status', 'effort'])
    })

    const insertedColumnCell = await screen.findByTestId('cell-display-0-column_5')
    expect(insertedColumnCell).toHaveTextContent('')
  })

  it('列ヘッダーのボタンで列全体を選択できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('column-select-1'))

    await waitFor(() => {
      expect(screen.getByTestId('cell-box-0-owner')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-1-owner')).toHaveAttribute('data-selected', 'true')
    })
  })

  it('選択列を左へ移動できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))
    await user.click(screen.getByTestId('column-select-2'))

    const moveLeftButton = screen.getByTestId('move-selected-columns-left')
    expect(moveLeftButton).toBeEnabled()

    await user.click(moveLeftButton)

    await waitFor(() => {
      const titles = screen.getAllByTestId('column-title').map((node) => node.textContent)
      expect(titles).toEqual(['feature', 'status', 'owner', 'effort'])
    })

    expect(screen.getByTestId('cell-box-0-status')).toHaveAttribute('data-selected', 'true')
  })

  it('選択列を右へ移動できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))
    await user.click(screen.getByTestId('column-select-0'))

    const moveRightButton = screen.getByTestId('move-selected-columns-right')
    expect(moveRightButton).toBeEnabled()

    await user.click(moveRightButton)

    await waitFor(() => {
      const titles = screen.getAllByTestId('column-title').map((node) => node.textContent)
      expect(titles).toEqual(['owner', 'feature', 'status', 'effort'])
    })

    expect(screen.getByTestId('cell-box-0-feature')).toHaveAttribute('data-selected', 'true')
  })

  it('複数列を移動しても選択範囲が拡張されない', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    await user.click(screen.getByTestId('column-select-1'))
    fireEvent.click(screen.getByTestId('column-select-2'), { shiftKey: true })

    const moveRightButton = screen.getByTestId('move-selected-columns-right')
    expect(moveRightButton).toBeEnabled()

    await user.click(moveRightButton)

    await waitFor(() => {
      expect(screen.getByTestId('cell-box-0-owner')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-0-status')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-0-feature')).not.toHaveAttribute('data-selected')
      expect(screen.getByTestId('cell-box-0-effort')).not.toHaveAttribute('data-selected')
    })
  })

  it('選択行を下へ移動できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    const firstRowButton = within(screen.getByTestId('row-number-0')).getByRole('button', {
      name: '行1を選択',
    })
    await user.click(firstRowButton)

    const moveDownButton = screen.getByTestId('move-selected-rows-down')
    expect(moveDownButton).toBeEnabled()

    await user.click(moveDownButton)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('YAML Export')
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('テーブル編集')
    })

    expect(screen.getByTestId('cell-box-1-feature')).toHaveAttribute('data-selected', 'true')
  })

  it('選択行を上へ移動できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    const secondRowButton = within(screen.getByTestId('row-number-1')).getByRole('button', {
      name: '行2を選択',
    })
    await user.click(secondRowButton)

    const moveUpButton = screen.getByTestId('move-selected-rows-up')
    expect(moveUpButton).toBeEnabled()

    await user.click(moveUpButton)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('YAML Export')
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('テーブル編集')
    })

    expect(screen.getByTestId('cell-box-0-feature')).toHaveAttribute('data-selected', 'true')
  })

  it('複数行を移動しても選択範囲が拡張されない', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    const secondRowButton = within(screen.getByTestId('row-number-1')).getByRole('button', {
      name: '行2を選択',
    })
    await user.click(secondRowButton)

    const thirdRowButton = within(screen.getByTestId('row-number-2')).getByRole('button', {
      name: '行3を選択',
    })
    fireEvent.click(thirdRowButton, { shiftKey: true })

    const moveUpButton = screen.getByTestId('move-selected-rows-up')
    expect(moveUpButton).toBeEnabled()

    await user.click(moveUpButton)

    await waitFor(() => {
      expect(screen.getByTestId('cell-box-0-feature')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-1-feature')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-2-feature')).not.toHaveAttribute('data-selected')
    })
  })

  it('すべての列を削除するとテーブルが空状態になる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('menu-tab-structure'))

    await user.click(screen.getByTestId('column-select-0'))
    fireEvent.click(screen.getByTestId('column-select-3'), { shiftKey: true })

    const deleteColumnsButton = screen.getByTestId('delete-selected-columns')
    expect(deleteColumnsButton).toBeEnabled()

    await user.click(deleteColumnsButton)

    expect(await screen.findByText('すべての列を削除しました。')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.queryAllByTestId('column-title')).toHaveLength(0)
    })

    expect(await screen.findByText('表示するデータがありません。')).toBeInTheDocument()
  })

  it('セルの値をコピーできる', async () => {
    const user = userEvent.setup()
    render(<App />)

    const targetCell = screen.getByTestId('cell-box-0-feature')
    await user.click(targetCell)
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()
    await user.keyboard('{Control>}c{/Control}')

    expect(await screen.findByText('セルの値をコピーしました。')).toBeInTheDocument()
  })

  it('ドラッグ操作で複数セルを選択できる', async () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('menu-tab-selection'))
    const firstCell = screen.getByTestId('cell-box-0-feature')
    const targetCell = screen.getByTestId('cell-box-1-owner')

    fireEvent.click(firstCell)
    fireEvent.click(targetCell, { shiftKey: true })

    const summary = await screen.findByText(/4セル選択中/)
    expect(summary.textContent).toContain('4セル')
  })

  it('貼り付けで複数セルに値を反映できる', async () => {
    render(<App />)
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    const clipboardData = {
      getData: vi.fn().mockReturnValue('feature\towner\nAPI\tDana'),
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: clipboardData,
    })
    Object.defineProperty(pasteEvent, 'preventDefault', {
      value: vi.fn(),
    })

    fireEvent(shell, pasteEvent)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('API')
      expect(screen.getByTestId('cell-display-1-owner')).toHaveTextContent('Dana')
    })
  })

  it('複数行セルを貼り付けてもセル内の改行を保持する', async () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    const clipboardData = {
      getData: vi.fn().mockReturnValue('"Line1\nLine2"'),
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: clipboardData,
    })
    Object.defineProperty(pasteEvent, 'preventDefault', {
      value: vi.fn(),
    })

    fireEvent(shell, pasteEvent)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature').textContent).toBe('Line1\nLine2')
    })
  })

  it('複数行セルを複数選択してコピー・ペーストできる', async () => {
    const user = userEvent.setup()
    render(<App />)

    const cellA = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(cellA)
    const editorA = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement
    fireEvent.change(editorA, { target: { value: 'Line1\nLine2' } })
    fireEvent.blur(editorA)

    const cellB = screen.getByTestId('cell-box-0-owner')
    fireEvent.doubleClick(cellB)
    const editorB = (await screen.findByTestId('cell-0-owner')) as HTMLTextAreaElement
    fireEvent.change(editorB, { target: { value: 'Owner1\nOwner2' } })
    fireEvent.blur(editorB)

    fireEvent.click(cellA)
    fireEvent.click(screen.getByTestId('cell-box-0-owner'), { shiftKey: true })

    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()
    await user.keyboard('{Control>}c{/Control}')
    await screen.findByText('セルの値をコピーしました。')

    const copiedText = '"Line1\nLine2"\t"Owner1\nOwner2"'

    fireEvent.click(screen.getByTestId('cell-box-1-feature'))
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    const clipboardData = {
      getData: vi.fn().mockReturnValue(copiedText),
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: clipboardData,
    })
    Object.defineProperty(pasteEvent, 'preventDefault', {
      value: vi.fn(),
    })
    fireEvent(shell, pasteEvent)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-1-feature').textContent).toBe('Line1\nLine2')
      expect(screen.getByTestId('cell-display-1-owner').textContent).toBe('Owner1\nOwner2')
    })
  })

  it('空のセルをコピーしてペーストすると既存の値を消去できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    const sourceCell = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(sourceCell)
    const editor = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement
    await user.clear(editor)
    fireEvent.keyDown(editor, { key: 'Enter', code: 'Enter' })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('')
    })

    const targetCell = screen.getByTestId('cell-box-1-feature')
    fireEvent.click(targetCell)
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    const clipboardData = {
      getData: vi.fn().mockReturnValue(''),
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: clipboardData,
    })
    Object.defineProperty(pasteEvent, 'preventDefault', {
      value: vi.fn(),
    })

    fireEvent(shell, pasteEvent)

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('')
    })
  })

  it('セル編集中に複数行をペーストしても範囲展開されない', async () => {
    render(<App />)

    const editableBox = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(editableBox)
    const editor = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement

    fireEvent.change(editor, { target: { value: '' } })
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    const clipboardData = {
      getData: vi.fn().mockReturnValue('Line1\nLine2'),
    }
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: clipboardData,
    })

    fireEvent(editor, pasteEvent)
    fireEvent.change(editor, { target: { value: 'Line1\nLine2' } })
    fireEvent.blur(editor)

    expect(clipboardData.getData).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature').textContent).toBe('Line1\nLine2')
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('YAML Export')
    })
  })

  it('DELキーで選択セルの内容を削除できる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()

    fireEvent.keyDown(shell, { key: 'Delete', code: 'Delete' })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature').textContent).toBe('')
    })
    expect(await screen.findByText('選択セルの内容を削除しました。')).toBeInTheDocument()
  })

  it('カーソルキーで選択セルを移動できる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()

    fireEvent.keyDown(shell, { key: 'ArrowDown', code: 'ArrowDown' })
    await waitFor(() => {
      expect(screen.getByTestId('cell-box-1-feature')).toHaveAttribute('data-selected', 'true')
    })
    expect(screen.getByTestId('cell-box-0-feature')).not.toHaveAttribute('data-selected')

    fireEvent.keyDown(shell, { key: 'ArrowRight', code: 'ArrowRight' })
    await waitFor(() => {
      expect(screen.getByTestId('cell-box-1-owner')).toHaveAttribute('data-selected', 'true')
    })
  })

  it('Shift+カーソルキーで選択範囲を拡張できる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const shell = screen.getByTestId('interactive-table-shell')
    shell.focus()

    fireEvent.keyDown(shell, { key: 'ArrowDown', code: 'ArrowDown' })
    fireEvent.keyDown(shell, { key: 'ArrowDown', code: 'ArrowDown', shiftKey: true })

    await waitFor(() => {
      expect(screen.getByTestId('cell-box-1-feature')).toHaveAttribute('data-selected', 'true')
      expect(screen.getByTestId('cell-box-2-feature')).toHaveAttribute('data-selected', 'true')
    })
  })

  it('選択範囲に一括入力できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    fireEvent.click(screen.getByTestId('cell-box-1-effort'), { shiftKey: true })

    await user.click(screen.getByTestId('menu-tab-selection'))
  const bulkInput = screen.getByTestId('bulk-input') as HTMLTextAreaElement
    await user.clear(bulkInput)
    await user.type(bulkInput, 'DONE')
    await user.click(screen.getByTestId('bulk-apply'))

    expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('DONE')
    expect(screen.getByTestId('cell-display-1-effort')).toHaveTextContent('DONE')
  })

  it('一括入力で改行区切りの値を行ごとに反映できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    fireEvent.click(screen.getByTestId('cell-box-2-feature'), { shiftKey: true })

    await user.click(screen.getByTestId('menu-tab-selection'))
  const bulkInput = screen.getByTestId('bulk-input') as HTMLTextAreaElement
    fireEvent.change(bulkInput, { target: { value: 'First\nSecond\nThird' } })
    await user.click(screen.getByTestId('bulk-apply'))

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('First')
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('Second')
      expect(screen.getByTestId('cell-display-2-feature')).toHaveTextContent('Third')
    })
  })

  it('一括入力で複数列を選択しても改行を含む文字列をそのまま適用できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    fireEvent.click(screen.getByTestId('cell-box-0-owner'), { shiftKey: true })

    await user.click(screen.getByTestId('menu-tab-selection'))
    const bulkInput = screen.getByTestId('bulk-input') as HTMLTextAreaElement
    fireEvent.change(bulkInput, { target: { value: 'Line1\nLine2' } })
    await user.click(screen.getByTestId('bulk-apply'))

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature').textContent).toBe('Line1\nLine2')
      expect(screen.getByTestId('cell-display-0-owner').textContent).toBe('Line1\nLine2')
    })
  })

  it('テーブル編集内容がリロード後も保持される', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)

    const targetCell = screen.getByTestId('cell-box-0-feature')
    fireEvent.doubleClick(targetCell)
    const editor = (await screen.findByTestId('cell-0-feature')) as HTMLTextAreaElement
    await user.clear(editor)
    await user.type(editor, '永続化テスト')
    fireEvent.keyDown(editor, { key: 'Enter', code: 'Enter' })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('永続化テスト')
      expect(window.localStorage.getItem(TABLE_STORAGE_KEY)).toContain('永続化テスト')
      expect(window.localStorage.getItem(BUFFER_STORAGE_KEY)).toContain('永続化テスト')
    })

    unmount()

    render(<App />)

    expect(await screen.findByTestId('cell-display-0-feature')).toHaveTextContent('永続化テスト')
  })

  it('フィルハンドルで下方向に値をコピーできる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const handle = screen.getByTestId('fill-handle')
    const targetCell = screen.getByTestId('cell-box-1-feature')

    await act(async () => {
      fireEvent.pointerDown(handle)
    })

    await act(async () => {
      fireEvent.pointerEnter(targetCell)
    })

    await act(async () => {
      fireEvent.pointerUp(window)
    })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-1-feature')).toHaveTextContent('テーブル編集')
    })
  })

  it('フィルハンドルで右方向に値をコピーできる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-feature'))
    const handle = screen.getByTestId('fill-handle')
    const targetCell = screen.getByTestId('cell-box-0-owner')

    await act(async () => {
      fireEvent.pointerDown(handle)
    })

    await act(async () => {
      fireEvent.pointerEnter(targetCell)
    })

    await act(async () => {
      fireEvent.pointerUp(window)
    })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-owner')).toHaveTextContent('テーブル編集')
    })
  })

  it('フィルハンドルで左方向に値をコピーできる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-0-owner'))
    const handle = screen.getByTestId('fill-handle')
    const targetCell = screen.getByTestId('cell-box-0-feature')

    await act(async () => {
      fireEvent.pointerDown(handle)
    })

    await act(async () => {
      fireEvent.pointerEnter(targetCell)
    })

    await act(async () => {
      fireEvent.pointerUp(window)
    })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('Alice')
    })
  })

  it('フィルハンドルで上方向に値をコピーできる', async () => {
    render(<App />)

    fireEvent.click(screen.getByTestId('cell-box-1-feature'))
    const handle = screen.getByTestId('fill-handle')
    const targetCell = screen.getByTestId('cell-box-0-feature')

    await act(async () => {
      fireEvent.pointerDown(handle)
    })

    await act(async () => {
      fireEvent.pointerEnter(targetCell)
    })

    await act(async () => {
      fireEvent.pointerUp(window)
    })

    await waitFor(() => {
      expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('YAML Export')
    })
  })

  it('行番号をクリックすると行全体が選択される', () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('menu-tab-selection'))
    const rowButton = within(screen.getByTestId('row-number-2')).getByRole('button', {
      name: '行3を選択',
    })

    fireEvent.click(rowButton)

    const summary = screen.getByTestId('selection-summary')
    expect(summary.textContent).toContain('4セル選択中')
    const functionSummary = screen.getByTestId('selection-function-summary')
    expect(functionSummary.textContent).toContain('関数情報: 未設定')
  })

  it('関数メニューのデフォルトが sum になる', () => {
    render(<App />)
    fireEvent.click(screen.getByTestId('menu-tab-macro'))

    const selectElement = screen.getByTestId('macro-function-select') as HTMLSelectElement
    expect(selectElement.value).toBe('sum')
    const firstOption = selectElement.querySelector('option')
    expect(firstOption).not.toBeNull()
    expect(firstOption?.value).toBe('sum')
  })

  it('シートを切り替えると別データが表示される', async () => {
    const user = userEvent.setup()
    render(<App />)

    const secondTab = screen.getByTestId('sheet-tab-1')
    await user.click(within(secondTab).getByRole('button', { name: '完了済み' }))

    expect(screen.getByTestId('cell-display-0-feature')).toHaveTextContent('リリースノート作成')
    expect(within(secondTab).getByRole('button', { name: '完了済み' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('シート名を変更できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.dblClick(screen.getByTestId('sheet-tab-0'))
    const renameInput = await screen.findByTestId('sheet-name-input')
    await user.clear(renameInput)
    await user.type(renameInput, 'メインシート{enter}')

    const firstTab = screen.getByTestId('sheet-tab-0')
    expect(within(firstTab).getByRole('button', { name: 'メインシート' })).toBeInTheDocument()
    expect(await screen.findByText('シート名を「メインシート」に更新しました。')).toBeInTheDocument()
  })

  it('シートを追加すると空のシートが生成される', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByTestId('add-sheet-button'))
    await waitFor(() => {
      expect(screen.getByTestId('sheet-tab-2')).toBeInTheDocument()
    })
    const newSheetTab = screen.getByTestId('sheet-tab-2')
    const newSheetButton = within(newSheetTab).getByRole('button', { name: 'Sheet 3' })
    expect(newSheetButton).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('表示するデータがありません。')).toBeInTheDocument()
  })

  it('アクティブシートを削除できる', async () => {
    const user = userEvent.setup()
    render(<App />)

    const deleteButton = screen.getByTestId('delete-sheet-button-0')
    expect(deleteButton).toBeEnabled()

    await user.click(deleteButton)

    await waitFor(() => {
      expect(screen.queryByTestId('sheet-tab-1')).not.toBeInTheDocument()
    })
    const remainingTab = screen.getByTestId('sheet-tab-0')
    expect(within(remainingTab).getByRole('button', { name: '完了済み' })).toBeInTheDocument()
    expect(screen.getByTestId('delete-sheet-button-0')).toBeDisabled()
  })
})
