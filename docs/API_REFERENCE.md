# REST API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health status, counts, Google API status |
| `GET` | `/api/options` | Countries, 36 Indian States/UTs, levels, streams, categories, tags |
| `GET` | `/api/stats` | Summary metrics including live active visitors |
| `GET` | `/api/analytics` | Full SQLite analytics snapshot (masked emails, zero secrets) |
| `POST` | `/api/heartbeat` | Updates `active_visitors` presence timestamp |
| `GET` | `/api/scholarships` | Browse/filter scholarships |
| `GET` | `/api/scholarships/:id` | Single scholarship details |
| `POST` | `/api/scholarships` | Add community-submitted scholarship |
| `POST` | `/api/scholarships/:id/sync-dates` | Fetch live dates from official URL |
| `DELETE` | `/api/scholarships/:id` | Delete community-submitted scholarship |
| `POST` | `/api/match` | Match student profile & save search history |
| `POST` | `/api/discover` | Run live web/Google search & save web query history |
| `GET` | `/api/history` | Retrieve personal eligibility & web search history |
| `DELETE` | `/api/history/:id?kind=match\|web` | Delete one search history entry |
| `DELETE` | `/api/history` | Clear personal search history |
| `GET` | `/api/portals` | Directory of 58 official Central, State, Private & Global portals |
| `GET` | `/api/feed.json` | Open machine-readable JSON feed of all scholarships & portals |
| `GET/POST/DELETE` | `/api/bookmarks` | Saved scholarships & web results |
| `GET/POST/DELETE` | `/api/profiles` | Reusable saved student profiles |
| `POST/GET` | `/api/auth/*` | Register, login, profile update, change password, logout, me |
