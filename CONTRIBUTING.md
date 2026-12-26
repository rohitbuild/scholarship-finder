# Contributing to Scholarship Finder

Thank you for helping students discover verified scholarships!

1. Fork [Scholarship Finder](https://github.com/rohitbuild/scholarship-finder).
2. Add or update scholarship records inside `backend/seed_data.py` and official dates in `backend/date_sync.py`.
3. Verify every URL points to an official `.gov.in`, `.nic.in`, foundation, or university portal.
4. Run the automated test suite:
   ```bash
   python -m unittest discover -s tests -v
   ```
5. Open a pull request describing your change.
