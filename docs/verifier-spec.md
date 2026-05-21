# Verifier Spec

The verifier must not share the builder agent's authority.

Verifier responsibilities:

- clean workspace checks
- artifact presence checks
- artifact hash validation
- unsupported claim detection
- benchmark/rubric edit detection
- independent test replay when a runtime is available
- `verifier_report.json` production

Dry-run verifier checks are deterministic static checks over the run folder.

