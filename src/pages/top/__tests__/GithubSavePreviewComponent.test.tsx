// File Header: Verify that an exclusion cannot create invalid YAML in the save preview.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import GithubSavePreview from '../GithubSavePreview'

it('keeps the current proposal when excluding a block would leave an unresolved alias', async () => {
  const user = userEvent.setup()
  const onRevert = vi.fn()
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const before = '- name: Sheet\n  rows:\n    - key: old\n    - key: keep\n    - key: old\n'
  const after = '- name: Sheet\n  rows:\n    - key: &ref new\n    - key: keep\n    - key: *ref\n'
  try {
    render(<GithubSavePreview
      repository={{ owner: 'example', repository: 'fixtures' }}
      path="sheet.yaml"
      branch="main"
      before={before}
      after={after}
      originalProposal={after}
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
      onRevert={onRevert}
    />)
    const actions = screen.getAllByRole('button', { name: /この変更を保存対象から外す|Exclude this change from save/ })
    await user.click(actions[0])
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(onRevert).not.toHaveBeenCalled()
    expect(screen.getByText(/&ref new/)).toBeInTheDocument()
  } finally {
    log.mockRestore()
  }
})
