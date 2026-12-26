# Search History System

Every search executed by a visitor or signed-in account is persisted cleanly in SQLite:

- **Eligibility Searches (`match_logs`):** Stores `owner_key`, `country`, `state`, `level`, `category`, `results_count`, sanitized `profile_json`, and UTC timestamp.
- **Web & Google Searches (`web_search_logs`):** Stores `owner_key`, `query`, `provider`, `results_count`, and UTC timestamp.

Users can view, filter by tab, re-run (`↻ Search Again`), delete individual items, or clear all history anytime under `#history`.
