// File Header: Show the YAML changes and target before committing a workbook to GitHub.
import React from 'react'
import Button from '../../components/atom/Button'
import type { GithubRepositoryCoordinates } from '../../services/githubRepositoryAccessService'
import { useI18n } from '../../utils/i18n'

import { formatYamlDiff } from './utils/formatYamlDiff'

type Props = {
  repository: GithubRepositoryCoordinates
  path: string
  branch: string
  before: string
  after: string
  onCancel: () => void
  onConfirm: () => void
}

// Function Header: Present the captured diff and require explicit confirmation.
export default function GithubSavePreview({ repository, path, branch, before, after, onCancel, onConfirm }: Props): React.ReactElement {
  const { select } = useI18n()
  const heading = React.useRef<HTMLHeadingElement>(null)
  React.useLayoutEffect(() => {
    heading.current?.focus()
  }, [])
  const diff = React.useMemo(() => before === after ? null : formatYamlDiff(before, after), [before, after])
  return (
    <section aria-labelledby="github-save-preview-title" className="space-y-3">
      <h3 id="github-save-preview-title" ref={heading} tabIndex={-1} className="font-semibold">
        {select('GitHubに保存する変更を確認', 'Review changes before saving to GitHub')}
      </h3>
      <p className="break-all">{repository.owner}/{repository.repository} · {branch} · {path}</p>
      {diff === null ? (
        <p>{select('YAMLに変更はありません。', 'There are no YAML changes.')}</p>
      ) : (
        <pre
          aria-label={select('YAMLの差分', 'YAML diff')}
          tabIndex={0}
          className="max-h-96 overflow-auto rounded border p-3 text-sm"
        >
          {diff}
        </pre>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCancel}>{select('キャンセル', 'Cancel')}</Button>
        <Button onClick={onConfirm}>{select('変更を確認して保存', 'Confirm and save')}</Button>
      </div>
    </section>
  )
}
