export function buildResearchGraph({ objective, manifest, hypotheses, experimentPlan, claims, evidence }) {
  const nodes = [
    { id: objective.id, type: "Objective" },
    { id: `${objective.id}:contract`, type: "ResearchContract" },
    { id: manifest.run_id, type: "Run" },
    ...hypotheses.map((item) => ({ id: item.hypothesis_id, type: "Hypothesis" })),
    { id: experimentPlan.plan_id, type: "ExperimentPlan" },
    ...claims.map((item) => ({ id: item.claim_id, type: "Claim" })),
    ...evidence.map((item) => ({ id: item.evidence_id, type: "Evidence" }))
  ];
  const edges = [
    { from: objective.id, to: `${objective.id}:contract`, type: "objective_has_contract" },
    { from: objective.id, to: manifest.run_id, type: "objective_has_run" },
    ...hypotheses.map((item) => ({ from: `${objective.id}:contract`, to: item.hypothesis_id, type: "turn_proposes_hypothesis" })),
    ...hypotheses.map((item) => ({ from: item.hypothesis_id, to: experimentPlan.plan_id, type: "hypothesis_tested_by_experiment" })),
    ...claims.flatMap((claim) => claim.evidence_ids.map((evidenceId) => ({ from: evidenceId, to: claim.claim_id, type: "evidence_supports_claim" })))
  ];
  return { nodes, edges };
}

