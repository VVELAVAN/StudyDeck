# StudyDeck

A clean, private study planner and flashcard app built with **plain HTML, CSS, and vanilla JavaScript**. There is no build step, backend, account, analytics, or external dependency. It works as a static site and is ready for GitHub Pages.

## Features

- **Day-by-day plan generator** — enter an exam date, a sustainable daily study time, and one topic per line. Topics are balanced across the available learning days.
- **Protected revision time** — schedules of 3–7 days reserve the final 2 days; schedules of 8 or more days reserve the final 3 days. The last reserved day includes a timed mock test and review. Very short 1–2 day timelines adapt automatically.
- **Daily checklists** — tick off sessions on the dashboard or full schedule. Overall and per-day progress update immediately.
- **Flashcards** — create, search, filter, edit, and delete question/answer cards grouped by topic.
- **“Quiz me” mode** — cards appear in a weighted random order. Missed cards stay due and receive more weight, so they resurface sooner. Correct answers use increasing review intervals of 1, 3, 7, 14, 30, and 60 days.
- **Live exam countdown** — days, hours, minutes, and seconds on the home screen.
- **JSON backup and restore** — export or import the plan, checklist progress, cards, review history, and theme preference. Imports are validated locally.
- **Light and dark themes** — the initial theme follows your device preference; the toggle saves your choice.
- **Responsive and accessible** — semantic controls, visible focus styles, labeled form fields, keyboard-operable dialogs and schedule sections, reduced-motion support, and a mobile bottom navigation bar.

## Run locally

No installation is needed.

### Option 1: open the file

Open `index.html` in a modern browser. All app features work from the local file, including local storage and JSON export/import.

### Option 2: use a small local server

From this folder, run either:

```sh
python3 -m http.server 8000
```

or, if you already have Node.js and `npx`:

```sh
npx serve .
```

Then open the local URL printed by the command (normally `http://localhost:8000` for Python). Stop the server with `Ctrl+C`.

## Publish with GitHub Pages

1. Create a GitHub repository and push these files to its **`main` branch**. Keep `index.html`, `style.css`, and `app.js` at the repository root.
2. In the GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Under **Branch**, choose **`main`** and **`/(root)`**, then click **Save**.
5. Wait for the deployment to finish. GitHub shows the public URL near the top of the Pages settings screen.

For a repository named `StudyDeck`, the project-site URL is usually:

```text
https://YOUR-USERNAME.github.io/StudyDeck/
```

The app uses relative asset URLs and hash-based navigation, so no custom routing or GitHub Actions workflow is required. After later pushes, allow a minute or two for Pages to update; a hard refresh can bypass a cached older version.

## Using StudyDeck

### Build a plan

1. Open **Study plan**.
2. Choose an exam date after today. The schedule runs from today through the day before the exam.
3. Enter your study hours per day and one topic per line.
4. Optionally group a topic with `Subject: Topic`, for example:

   ```text
   Biology: Cell division
   Biology: Genetics
   Chemistry: Atomic structure
   Mathematics: Integration
   ```

5. Select **Generate my plan**. Use the arrows on each day to expand its checklist.

If there are fewer topics than learning days, StudyDeck splits topics into numbered parts rather than leaving empty study days. Regenerating a plan asks for confirmation because it replaces existing checklist progress; flashcards are not changed.

### Review flashcards

1. Open **Flashcards → Add card**.
2. Enter a topic, question, and answer.
3. Choose **Quiz me**. If a topic filter is selected in the library, the quiz uses that topic; otherwise it uses the whole deck.
4. Recall the answer, reveal it, and honestly choose **Missed it** or **Got it**.

Only due cards are included when cards are due. If none are due, StudyDeck starts an extra practice round. During a quiz:

| Key | Action |
| --- | --- |
| `Space` | Reveal the answer |
| `1` | Mark as missed |
| `2` | Mark as correct |
| `Tab` / `Shift+Tab` | Move through controls |
| `Enter` | Activate the focused control |

### Back up or move to another device

Select **Backup** in the header:

- **Download backup** saves a dated `.json` file.
- To restore, choose that file and select **Import & replace data**. Importing replaces the current browser’s StudyDeck data after confirmation.

Export regularly, especially before clearing site data. Browser storage is device- and browser-specific; it does not automatically sync between devices or browsers.

## Files

```text
index.html   Semantic app layout, views, dialogs, and inline SVG icons
style.css    Responsive light/dark design, focus states, and print styles
app.js       State, plan generation, checklists, flashcards, and backup logic
README.md    Setup, usage, and GitHub Pages instructions
```

## Data and privacy

StudyDeck stores data under the `studydeck.v1` localStorage key. Data never leaves the browser unless you explicitly download a backup. JSON imports are read locally and are never uploaded.

For best results, use a current version of Chrome, Edge, Firefox, or Safari. The app uses standard browser features such as `<dialog>`, `localStorage`, `Blob`, and `crypto.randomUUID` (with a fallback for older browsers).
