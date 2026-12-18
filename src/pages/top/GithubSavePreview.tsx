// File Header: Show the YAML changes and target before committing a workbook to GitHub.
import React from 'react'
import Button from '../../components/atom/Button'
import type { GithubRepositoryCoordinates } from '../../services/githubRepositoryAccessService'
import { useI18n } from '../../utils/i18n'

import { parseWorkbookAsync } from '../../services/yamlWorkerClient'
import { stringifyWorkbookAsync } from '../../services/yamlStringifyWorkerClient'
import { createSheetState, stripSheetState } from './hooks/internal/spreadsheetDataUtils'
import { groupYamlDiff, revertYamlDiffBlock } from './utils/formatYamlDiff'

const DEFAULT_GITHUB_COMMIT_MESSAGE = 'Update'

type Props = {
  repository: GithubRepositoryCoordinates
  path: string
  branch: string
  before: string
  after: string
  originalProposal: string
  onRevert: (_content: string, _normalizedContent?: string) => void
  onCancel: () => void
  onConfirm: (_commitMessage: string) => void
}

// Function Header: Present the captured diff and require explicit confirmation.
export default function GithubSavePreview({ repository, path, branch, before, after, originalProposal, onRevert, onCancel, onConfirm }: Props): React.ReactElement {
  const { select } = useI18n()
  const heading = React.useRef<HTMLHeadingElement>(null)
  React.useLayoutEffect(() => {
    heading.current?.focus()
  }, [])
  const diff = React.useMemo(() => before === after ? null : groupYamlDiff(before, after), [before, after])
  const [isValidating, setIsValidating] = React.useState(false)
  const [revertError, setRevertError] = React.useState(false)
  const [commitMessage, setCommitMessage] = React.useState(DEFAULT_GITHUB_COMMIT_MESSAGE)
  const trimmedMessage = commitMessage.trim()
  const messageError = select('コミットメッセージを入力してください。', 'Enter a commit message.')

  // Function Header: Exclude the selected block only when the resulting YAML can be parsed.
  const revertBlock = async (index: number) => {
    if (!diff || isValidating) return
    setIsValidating(true)
    setRevertError(false)
    const content = revertYamlDiffBlock(diff, index)
    try {
      const parsed = await parseWorkbookAsync(content)
      const normalized = await stringifyWorkbookAsync(createSheetState(parsed).map(stripSheetState))
      onRevert(content, normalized)
      heading.current?.focus()
    } catch {
      console.error('Could not revert the YAML change')
      setRevertError(true)
    } finally {
      setIsValidating(false)
    }
  }
  return (
    <section aria-labelledby="github-save-preview-title" className="space-y-3">
      <h3 id="github-save-preview-title" ref={heading} tabIndex={-1} className="font-semibold">
        {select('GitHubに保存する変更を確認', 'Review changes before saving to GitHub')}
      </h3>
      <p className="break-all">{repository.owner}/{repository.repository} · {branch} · {path}</p>
      {diff === null ? (
        <p>{select('YAMLに変更はありません。', 'There are no YAML changes.')}</p>
      ) : (
        <div
          aria-label={select('YAMLの差分', 'YAML diff')}
          tabIndex={0}
          className="max-h-96 overflow-auto rounded border p-3 text-sm"
        >
          {diff.map(({ lines, changed }, index) => (
            <div key={index}>
              {changed && <Button disabled={isValidating} onClick={() => { void revertBlock(index) }}>
                {select('この変更を保存対象から外す', 'Exclude this change from save')}
              </Button>}
              <pre>{lines.join('\n')}</pre>
            </div>
          ))}
        </div>
      )}
      {revertError && <p role="alert">{select('この変更を除くとYAMLが無効になります。', 'Excluding this change would make the YAML invalid.')}</p>}
      {diff !== null && <p>{select('保存対象から外した変更は、ワークブックに残ります。', 'Excluded changes stay in your workbook.')}</p>}
      <div>
        <label htmlFor="github-save-commit-message" className="block font-medium">
          {select('コミットメッセージ', 'Commit message')}
        </label>
        <input
          id="github-save-commit-message"
          type="text"
          className="w-full rounded border p-2"
          value={commitMessage}
          onChange={(event) => setCommitMessage(event.target.value)}
          required
          aria-invalid={!trimmedMessage}
          aria-describedby={trimmedMessage ? undefined : 'github-save-commit-message-error'}
        />
        {!trimmedMessage && <p id="github-save-commit-message-error" role="alert">{messageError}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCancel}>{select('キャンセル', 'Cancel')}</Button>
        {after !== originalProposal && <Button disabled={isValidating} onClick={() => {
          setRevertError(false)
          onRevert(originalProposal)
          heading.current?.focus()
        }}>{select('除外した変更をすべて戻す', 'Restore all excluded changes')}</Button>}
        <Button disabled={!trimmedMessage || isValidating || (after === before && after !== originalProposal)}
          onClick={() => onConfirm(trimmedMessage)}>{select('変更を確認して保存', 'Confirm and save')}</Button>
      </div>
    </section>
  )
}
