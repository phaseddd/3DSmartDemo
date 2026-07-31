// Thin executable Grok adapter. It is read-only and binds the review to one commit.
let meta = #{
    name: "review",
    description: "Independently review the complete active Gate at an exact commit",
    when_to_use: "Only with canonical absolute workspace/review_run_root paths, baseline_commit, review_target_commit, and implementer",
    phases: [ #{ title: "Full review", detail: "Inspect the exact commit, including product design, and return a terminal review state" } ],
};

fn is_absolute_forward_path(path_value) {
    if type_of(path_value) != "string" || path_value == "" { return false; }
    if path_value.contains("\\") || path_value.contains("//") || path_value.contains("/../") || path_value.contains("/./") { return false; }
    if path_value.ends_with("/..") || path_value.ends_with("/.") { return false; }
    let windows_absolute = path_value.len() >= 3 && path_value.sub_string(1, 2) == ":/";
    let posix_absolute = path_value.starts_with("/");
    if path_value.len() > 3 && path_value.ends_with("/") { return false; }
    windows_absolute || posix_absolute
}

let finding_schema = #{
    "type": "object",
    "required": ["id", "severity", "title", "evidence", "affected_paths", "contract"],
    "properties": #{
        "id": #{ "type": "string" },
        "severity": #{ "type": "string", "enum": ["critical", "high", "medium", "low"] },
        "title": #{ "type": "string" },
        "evidence": #{ "type": "array", "items": #{ "type": "string" } },
        "affected_paths": #{ "type": "array", "items": #{ "type": "string" } },
        "contract": #{ "type": "string" },
    },
};

let review_schema = #{
    "type": "object",
    "required": ["status", "baseline_commit", "review_target_commit", "resolved_commit", "scope_complete", "summary", "findings", "infrastructure_gaps", "new_scope_items", "stall_evidence", "commands_run", "coverage", "design_evidence", "artifact_paths", "repository_writes"],
    "properties": #{
        "status": #{ "type": "string", "enum": ["CLEAN", "FAIL_PRODUCT", "INCONCLUSIVE", "NEW_SCOPE", "STALLED"] },
        "baseline_commit": #{ "type": "string" },
        "review_target_commit": #{ "type": "string" },
        "resolved_commit": #{ "type": "string" },
        "scope_complete": #{ "type": "boolean" },
        "summary": #{ "type": "string" },
        "findings": #{ "type": "array", "items": finding_schema },
        "infrastructure_gaps": #{ "type": "array", "items": #{ "type": "string" } },
        "new_scope_items": #{ "type": "array", "items": #{ "type": "string" } },
        "stall_evidence": #{ "type": "array", "items": #{ "type": "string" } },
        "commands_run": #{ "type": "array", "items": #{ "type": "string" } },
        "coverage": #{ "type": "array", "items": #{ "type": "string" } },
        "design_evidence": #{ "type": "array", "items": #{ "type": "string" } },
        "artifact_paths": #{ "type": "array", "items": #{ "type": "string" } },
        "repository_writes": #{ "type": "array", "items": #{ "type": "string" } },
    },
};

phase("Full review");
if args == () || args.workspace == () || args.baseline_commit == () || args.review_target_commit == () || args.implementer == () || args.review_run_root == () {
    let report = "Status: INCONCLUSIVE\n\nThis adapter requires workspace, baseline_commit, review_target_commit, implementer, and review_run_root.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "required review arguments are missing" });
}
if type_of(args.workspace) != "string" || type_of(args.review_run_root) != "string" || type_of(args.baseline_commit) != "string" || type_of(args.review_target_commit) != "string" || type_of(args.implementer) != "string" {
    let report = "Status: INCONCLUSIVE\n\nReview arguments must use the documented string types.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "review argument types are invalid" });
}
if !is_absolute_forward_path(args.workspace) || !is_absolute_forward_path(args.review_run_root) || args.baseline_commit == "" || args.baseline_commit == "none" || args.review_target_commit == "" || args.review_target_commit == "none" {
    let report = "Status: INCONCLUSIVE\n\nworkspace/review_run_root must be absolute forward-slash paths without dot segments, and commit values must be non-empty.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "review argument contract failed" });
}
let workspace_prefix = args.workspace;
if !workspace_prefix.ends_with("/") { workspace_prefix += "/"; }
if args.review_run_root == args.workspace || args.review_run_root.starts_with(workspace_prefix) {
    let report = "Status: INCONCLUSIVE\n\nreview_run_root must be outside the workspace.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "external review path check failed" });
}
if args.implementer != "codex" {
    let report = "Status: INCONCLUSIVE\n\nThe Grok review adapter can only review an implementation produced by the independent Codex path.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "implementer and reviewer execution paths are identical" });
}

let prompt = "You are an independent read-only reviewer for Horizon Smart Industry Campus. Use shell and inspection tools now; do not answer from memory.\n";
prompt += "Read Plan/README.md, WORKFLOW.md, PRODUCT.md, ARCHITECTURE.md, ROADMAP.md, and DECISIONS.md.\n";
prompt += "Create or use an external run directory under the supplied review_run_root. Do not write any file in the project tree, including Plan/README.md and Plan/REVIEW.md.\n";
prompt += "Verify baseline_commit exists and is an ancestor of review_target_commit. Check out the exact review_target_commit in the host-provided isolated worktree and verify git rev-parse HEAD equals that value before testing.\n";
prompt += "Review the complete active Gate, not only the last finding: data/schema/generator/validator/tests; route geometry with full road widths and building/site clearance; coordinates and export adapter; camera frustum and composition; actual Blender layout PNG and design quality; build/test results; and public-boundary/asset provenance. Do not treat missing infrastructure evidence as a product defect.\n";
prompt += "Return CLEAN only when every required domain was actually inspected and evidenced. Missing tools, evidence, scope, commit binding, visual inspection, or isolation are infrastructure_gaps and require INCONCLUSIVE. Return FAIL_PRODUCT only for reproducible current-Gate defects, NEW_SCOPE only with concrete new_scope_items, and STALLED only with evidence that the proposed fix made no material progress. Record any repository write; a non-empty repository_writes array invalidates the review. There is no artificial limit on findings or exploration.\n";
prompt += "Baseline commit: " + json_encode(args.baseline_commit) + "\nTarget commit: " + json_encode(args.review_target_commit) + "\nWorkspace: " + json_encode(args.workspace) + "\nExternal run root: " + json_encode(args.review_run_root);

let result = agent(prompt, #{
    label: "independent-reviewer",
    phase: "Full review",
    capability_mode: "execute",
    isolation_worktree: true,
    output_schema: review_schema,
});

if result == () || result.success != true || result.output == () {
    let report = "Status: INCONCLUSIVE\n\nThe reviewer did not return usable structured output.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "review infrastructure returned no usable result" });
}

let output = result.output;
let raw_report = json_encode(output);
let raw_report_path = write_scratch_file("review-result.raw.json", raw_report);
if output.baseline_commit != args.baseline_commit || output.review_target_commit != args.review_target_commit || output.resolved_commit != args.review_target_commit {
    let report = "Status: INCONCLUSIVE\n\nReviewer returned a different commit than requested.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review commit binding failed" });
}
if output.repository_writes.len() > 0 {
    let report = "Status: INCONCLUSIVE\n\nThe reviewer wrote to the repository under review.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review isolation check failed" });
}
if output.scope_complete != true || output.infrastructure_gaps.len() > 0 {
    let report = "Status: INCONCLUSIVE\n\nThe complete review scope or required infrastructure evidence was unavailable.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review scope is incomplete" });
}
if output.status == "CLEAN" && (output.findings.len() > 0 || output.new_scope_items.len() > 0 || output.stall_evidence.len() > 0) {
    let report = "Status: INCONCLUSIVE\n\nCLEAN conflicted with non-empty findings or terminal-state evidence.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review result consistency check failed" });
}
if output.status == "FAIL_PRODUCT" && (output.findings.len() == 0 || output.new_scope_items.len() > 0 || output.stall_evidence.len() > 0) {
    let report = "Status: INCONCLUSIVE\n\nFAIL_PRODUCT requires findings and cannot also carry NEW_SCOPE or STALLED evidence.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review result consistency check failed" });
}
if output.status == "NEW_SCOPE" && (output.new_scope_items.len() == 0 || output.findings.len() > 0 || output.stall_evidence.len() > 0) {
    let report = "Status: INCONCLUSIVE\n\nNEW_SCOPE requires scope items and cannot also carry product findings or STALLED evidence.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review result consistency check failed" });
}
if output.status == "STALLED" && (output.stall_evidence.len() == 0 || output.findings.len() > 0 || output.new_scope_items.len() > 0) {
    let report = "Status: INCONCLUSIVE\n\nSTALLED requires stall evidence and cannot also carry product findings or new-scope items.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review result consistency check failed" });
}
if output.status == "INCONCLUSIVE" {
    let report = "Status: INCONCLUSIVE\n\nINCONCLUSIVE was returned without an infrastructure gap or incomplete scope.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review result consistency check failed" });
}
if output.coverage.len() == 0 || output.commands_run.len() == 0 || output.design_evidence.len() == 0 {
    let report = "Status: INCONCLUSIVE\n\nThe reviewer did not return scope, command, and actual design evidence.\n";
    let report_path = write_scratch_file("review-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "review evidence is incomplete" });
}

let report = json_encode(output);
let report_path = write_scratch_file("review-result.json", report);
complete(#{ path: report_path, report: report, status: output.status, summary: output.summary, review_target_commit: output.review_target_commit });
