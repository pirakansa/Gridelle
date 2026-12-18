# GitHub Integration

Gridelle includes repository workflows for loading YAML files from GitHub and writing changes back when the user has permission.

## Supported Loading Flows

- Paste a GitHub blob URL to load a specific file.
- Browse repository branches and trees after repository access is verified.
- Inspect pull requests and copy or load YAML payloads from touched files.

The integration panel keeps the last loaded file metadata so the top page can reuse the repository, branch, path, and SHA when preparing a commit.

## Commit Flow

When the user has collaborator access and a file was loaded in repository mode, Gridelle can write the current YAML workbook back to the same repository path as a new commit.

Choose **Save to GitHub** to compare the version you loaded or last saved with the YAML you are about to save. The preview shows additions with a plus sign and removals with a minus sign. Check the destination repository, branch, and file path. Edit the commit message if needed, then confirm to create the commit. The message defaults to `Update` and cannot be blank. Cancel to return to the GitHub panel.

Use **Exclude this change from save** to omit a block of changed lines from the commit. Excluded changes stay in your workbook as unsaved edits. Choose **Restore all excluded changes** to return to the original preview. For large changes, a single block can include several edits. If an exclusion would make the YAML invalid, Gridelle keeps the previous preview.

Gridelle checks that the file on GitHub matches the version you loaded or last saved. If the file changed or is no longer at that path, Gridelle stops the save and keeps your edits open. Download your edited YAML before reloading the latest version, then reconcile your changes and try saving again.

The service layer for these operations lives under `src/services/githubRepositoryAccess/` and `src/services/githubRepositoryAccessService.ts`. Page components should call those services instead of directly handling Octokit request details.

## Authentication Notes

Firebase login is the default application login. Offline mode provides a guest session and GitHub personal access token input, which is useful for local experiments where an external identity provider should not be contacted.

GitHub credentials are scoped to the current browser tab through `sessionStorage`. Closing the tab, logging out, or clearing the session cache removes the stored token and requires authentication again. See [Configuration and Authentication](configuration-and-authentication.md#token-lifetime) for migration and lifetime details.
