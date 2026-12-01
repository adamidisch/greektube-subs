# greektube-subs

## Working rules for every session (set by the owner, 2026-12-01)

Read these before any task. They apply to all of the owner's projects.

- **Language:** all replies to the owner are in Greek. At the start of a task say whether it needs low or high effort. No comma after «και».
- **Shipping:** when a change is ready and the checks pass, squash-merge it and confirm the Vercel deployment is READY and has no runtime errors yourself (the `ship-live` skill). Never ask the owner to merge, click or deploy. Purchases, billing and deleting customer data stay with the owner.
- **Design and UI text:** load the `design-flow` skill first. It reads the Notion page «Platform Foundation — Global Rules» (https://app.notion.com/p/3ec25b0f2c8b81cdacb1fc634ec1cb3d), the project design preferences in memory, `greek-fonts`, `pro-site-copy` and `ui-baseline-qa`. Collect all requested design changes and wait for «κάντο» before changing anything. Show mockups one image at a time.
- **Greek capitals never carry a tonos.** Names with a capital first letter keep it.
- **Text on screen:** short, concrete, no chatbot phrasing, never a technical error text. Minimum 14px, no heavy bold, light and dark, checked at 390, 768 and 1440px.
- **Sheets and buttons:** every bottom sheet closes by dragging its grab handle; buttons are slim and consistent.
- **Credits:** be frugal with tool calls. Do not repeat reads or runs. Anything that calls a metered service is checked with `credits-guard` first.
- **Always finish:** carry the task through to live without stopping partway. If something blocks, say exactly what and why in one line.
