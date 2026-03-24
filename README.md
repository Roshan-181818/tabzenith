# TabZenith Employee Portal Extension

TabZenith is a Chrome Extension (Manifest V3) that tracks focus behavior and provides an employee dashboard with salary scoring, analytics, feedback workflows, and attendance visualization.

## What This Extension Does

- Tracks tab behavior and computes focus/behavior metrics.
- Shows a dashboard with salary score, month, bonus, and payslip request.
- Provides a My Data page to enter employee details and view graphs/analysis.
- Provides a Feedback page to submit personal and HR-related concerns.
- Provides a Contact Support page with counsellor contact details.
- Shows an attendance calendar with present days in green and absent days in red.

## Project Files

- manifest.json: Extension config, permissions, popup, service worker.
- background.js: Main event orchestration and behavior analysis scheduling.
- analyzer.js: Focus/chaos/fatigue logic and metrics computation.
- tracker.js: Tab event tracking helpers.
- state.js: State persistence/hydration logic.
- interventions.js: Interventions, overlays, and support actions.
- focus-challenge.js: Focus challenge lifecycle handling.
- content.js: Content script UI on web pages.
- popup.html / popup.js: Quick popup status and controls.
- leaderboard.html / leaderboard.js: Main employee portal UI and interactions.

## How to Install and Run

1. Open Chrome and go to chrome://extensions.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this project folder.
5. Reload the extension after code changes.
6. Open the popup and click Open Salary Leaderboard to launch the portal page.

## How to Operate the Portal

### 1. Dashboard

- View Salary Score, Current Month, Top Bonus, and My Payslip status.
- Click REQUEST under My Payslip to generate a payslip from current score + salary settings.
- Top Performers and Red List tables auto-refresh from extension status data.

### 2. My Data

Use this page to manage employee profile inputs:

- Employee Name
- Department
- Base Salary
- Focus Score
- Projects Completed
- Tasks Completed
- Attendance (%)
- Overtime (Hours)

Actions:

- Save and Analyze: Saves data to local extension storage and updates charts/insights.
- Reset to Default: Restores default sample values.

Outputs shown on this page:

- Employee Performance Graph (bar chart)
- 6 Month Momentum Trend (line chart)
- Insight cards (productivity, reliability, growth, risk band, projected payout)
- Analysis highlights with recommendations

### 3. Feedback

Use this page to submit HR-related concerns:

- Personal Problems
- Health Issues
- Change in Job Role (Yes/No)
- Job Role Change Details
- Promotion Discussion (Not Requested/Requested/In Review)
- Promotion Details

Actions:

- Submit Feedback: Saves feedback form to local extension storage.
- Clear: Resets all fields.

### 4. Calendar (from Dashboard)

- Click CALENDAR on the Current Month card.
- A monthly attendance calendar opens in a modal.
- Green dates indicate present days.
- Red dates indicate absent days.
- Calendar summary shows present count, absent count, and attendance percentage.

### 5. Contact Support

Contact counsellors directly from the support section using listed phone numbers and email IDs.

## Key Features Used

- Manifest V3 service worker architecture.
- Persistent local storage via chrome.storage.local.
- Runtime messaging between popup/page and background.
- Behavior-aware focus scoring and session metrics.
- Leaderboard and salary score visualization.
- Dynamic HTML rendering for tables and cards.
- Canvas-based chart rendering (bar and trend graphs).
- Attendance calendar generation with day-level status colors.
- Feedback workflow for personal/health/job role/promotion concerns.
- Sidebar multi-view navigation (Dashboard, My Data, Feedback, Contact Support).

## Data Persistence

The extension stores operational and UI data in chrome.storage.local, including:

- Session/behavior tracking state
- Focus score and salary score
- Leaderboard month and entries
- Employee profile form data
- Feedback form data

## Troubleshooting

- If the popup says background is not ready, reload the extension and reopen popup.
- If portal values do not update, reload extension and refresh leaderboard page.
- If calendar opens with unexpected month, verify Current Month value in dashboard card.

## Notes

- This project uses demo/sample values in some fallback leaderboard scenarios.
- Some browser pages (like chrome:// URLs) cannot be handled by content script features.
