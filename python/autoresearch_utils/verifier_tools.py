def verify_claim_support(claims, evidence):
    evidence_ids = {item["evidence_id"] for item in evidence}
    unsupported = []
    for claim in claims:
        if claim["status"] == "supported" and not set(claim["evidence_ids"]).intersection(evidence_ids):
            unsupported.append(claim["claim_id"])
    return unsupported

