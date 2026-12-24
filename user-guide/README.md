# SaiLoR User Guide

SaiLoR helps you run a **Systematic Literature Review (SLR)**: screen candidate papers, extract data
from the ones that survive, and — if you're a team — reconcile independent reviewers into one final
result. Everything for a review lives on your own disk, next to its PDFs: a **`project.json`** file
holding the schema and paper details, plus a sibling **`annotations/`** folder holding what's actually
been filled in. There is no account, no server, and no sync — and if you're used to older SaiLoR
projects that were a single JSON file, opening one still works exactly as before; it's upgraded to the
new layout automatically the next time it's saved.

<p align="center">
  <img src="screenshots/annotate-overview.png" alt="The three-pane annotation view: papers on the left, the PDF in the middle, annotation fields on the right" width="820">
</p>

## Before you start

**Read [Things to know](things-to-know.md) first.** It's short, and it covers the handful of
mistakes that are easy to make once and expensive to make twice — including one about hand-editing
the project JSON that will silently eat your changes if you don't know about it.

## Guide contents

| Page | What's in it |
| --- | --- |
| [Things to know](things-to-know.md) | Warnings worth reading before you rely on this for real review data |
| [Getting started](getting-started.md) | Opening a project, large projects, the three-pane layout, annotating, search, grabbing text from the PDF, highlighting/sticky notes/PDF export, validating, metadata corrections, new PDFs from a folder, AI annotation, the knowledge graph, settings, the interface language |
| [Screening](screening.md) | The fast include/exclude pass that usually comes before annotation, AI proposals, and starting the next phase from it |
| [Working with several reviewers](multi-reviewer.md) | Independent reviewers, Consolidation, agreement statistics, disagreements, metadata corrections, strict mode, AI evaluation, reviewer-seat identity |
| [Setting up a project](project-editor.md) | Building the annotation schema, adding papers, importing references, duplicate detection, project settings, strict mode, the review protocol, the AI prompt |
| [Upgrading from 1.x](upgrading-from-1x.md) | What to do, keep and enter again when you move from SaiLoR 1.x to 2.0 |
| [Git support](git.md) | Cloning, committing field by field, pulling, switching/creating branches, the merge summary and undo, and resolving merge conflicts (desktop app only) |

## Quick start

Download the installer for your system from the [releases page](https://github.com/Gram21/SaiLoR/releases)
and run it. See the main README's [Installing a release](../README.md#installing-a-release) for the
exact steps per system, including the one-time Gatekeeper/SmartScreen click-through an unsigned build
needs on macOS and Windows. On macOS, the README's install script and Homebrew cask skip that
click-through.

(Building and running from source instead — for development — is covered in the main README's own
[Quick start](../README.md#quick-start).)

From the start screen:

<p align="center">
  <img src="screenshots/start-screen.png" alt="The start screen: Open project, New annotation JSON, Edit annotation JSON, New from screening" width="700">
</p>

- **Open project…** — somebody handed you a project JSON file. Open it and start.
- **New annotation JSON…** — you're setting up a new review from scratch. See
  [Setting up a project](project-editor.md).
- **Edit annotation JSON…** — change an existing project's schema or paper list. Existing answers are
  preserved.
- **New from screening…** — build the next phase (annotation, or a second screening pass) from a
  finished screening project. See [Screening](screening.md).

## Desktop app and online demo

SaiLoR is a **desktop app (Tauri)**. Download and run the installer above.

The [online demo](https://gram21.github.io/SaiLoR/demo/) runs SaiLoR in your browser with a sample project.
Use it to try the interface before you install the app.
The demo has no git support and no AI support.

Warning: The demo does not keep your work. Use the desktop app for real review data.

## Getting help inside the app

Press **F1**, or the **?** button in the top-right corner, at any time. The help dialog describes the
screen you're actually looking at (the start screen, annotating, screening, or the project editor)
and lists that screen's keyboard shortcuts.

<p align="center">
  <img src="screenshots/help-dialog.png" alt="The in-app help dialog, showing a table of contents and the annotation workflow section" width="760">
</p>

## License

SaiLoR is free software, released under the **GNU General Public License v3.0**. See the
[LICENSE](../LICENSE) file, or [gnu.org/licenses/gpl-3.0](https://www.gnu.org/licenses/gpl-3.0.html).
