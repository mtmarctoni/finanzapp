# TODOS.md

Backlog items accepted during the `feat/analytics-by-tipo` review cycle that are still pending. Each is scheduled for a standalone change.

## 1. Wide URL filter sync in `useAnalyticsData`

- **Status**: pending
- **Prerequisite**: the `asArray()` URL-state guard (landed with the "Analytics by Tipo" PR).
- **What**: Write all filters (action, type, category, platform, que, period) to the URL on both the `/analytics` and `/analytics/tipo` pages, and debounce search keystrokes.
- **Why**: Current URL state is partial (`/analytics` keeps only a subset of filters); full sync makes browsing/sharing/back-forward consistent.
