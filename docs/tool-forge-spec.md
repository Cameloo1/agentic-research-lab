# Tool Forge Spec

Tool Forge lets agents propose tools safely.

Lifecycle:

```text
proposed -> quarantined -> tested -> verified -> promoted -> deprecated
```

Promotion requires:

- input schema
- output schema
- permission manifest
- tests
- docs
- sample run
- verifier approval

No generated tool can run globally while quarantined.

