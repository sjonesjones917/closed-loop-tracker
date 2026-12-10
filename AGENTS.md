# Automation limits

Keep GitHub Actions paused for this repository. This includes reruns, old branches, manual triggers and newly added workflows. Do not re-enable executions, add other hosted jobs or change these limits without explicit owner approval.

- Run development checks locally or on separately approved infrastructure. Report which checks ran and which are still pending. Never claim a skipped check passed.
- Before opening a pull request, look for the same change in existing work. Use one working branch and one pull request per change. Never create a duplicate, an empty commit or a temporary branch to launch tests.
- Do not run parallel copies of a test suite or retry automatically. Investigate failures before proposing any rerun.
- Use notifications for status. Avoid polling loops. Stop on account restrictions, usage warnings or rate limits.
- If a requested release requires paused automation, report that dependency. Preserve all verification and deployment requirements.
