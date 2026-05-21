def summarize_run(manifest, claims, evidence_health):
    return {
        "run_id": manifest["run_id"],
        "status": manifest["status"],
        "runtime": manifest["runtime"]["kind"],
        "claim_count": len(claims),
        "evidence_health": evidence_health["label"],
        "unknown_claims": sum(1 for claim in claims if claim["status"] in {"unknown", "not_tested"}),
    }

