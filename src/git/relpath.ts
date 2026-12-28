// [impl->req~dat-169~1]
import { annotationsDirProblem, DEFAULT_ANNOTATIONS_DIR, isFeedbackPath } from '../model/annotationsDir'

/** The project's `annotations/` folder, git-style (forward slashes,
 *  repo-root-relative) — derived from the project file's own `relPath` so
 *  the renderer can recognise it in a `git status` listing. */
export function annotationsRelDir(relPath: string, name: string = DEFAULT_ANNOTATIONS_DIR): string {
  // Always one folder directly inside the project file's directory — a name
  // that could reach anywhere else is replaced by the default.
  const folder = annotationsDirProblem(name) === null ? name : DEFAULT_ANNOTATIONS_DIR
  // [impl->req~git-215~1]
  const dir = relPath.split(/[\\/]/).slice(0, -1).join('/')
  return dir === '' ? folder : `${dir}/${folder}`
}

// [impl->req~dat-390~1]
/**
 * Of a parsed `git status`, the paths that must not be left lying around when
 * a merge starts: every tracked modification, plus untracked files sitting
 * inside the project's own `annotations/` folder.
 */
export function mergeBlockingPaths(
  changes: { path: string; code: string }[],
  annotationsDir: string,
): string[] {
  return changes
    // Untracked feedback files are plain project files: a merge never touches
    // them (names are unique per run) and the commit panel handles them.
    .filter(
      (c) =>
        c.code !== '??' ||
        (c.path.startsWith(`${annotationsDir}/`) && !isFeedbackPath(c.path.slice(annotationsDir.length + 1))),
    )
    .map((c) => c.path)
}
