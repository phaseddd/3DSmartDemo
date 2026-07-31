// Thin executable Grok adapter. Product requirements and state remain in Plan/*.md.
let meta = #{
    name: "implement",
    description: "Implement one user-authorized work package without self-passing a Gate",
    when_to_use: "Only when args contains an explicit workspace, work_package, and baseline_commit",
    phases: [ #{ title: "Implement", detail: "Read the canonical Plan files, change only the authorized work package, and return a candidate commit" } ],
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

let implementation_schema = #{
    "type": "object",
    "required": ["status", "summary", "baseline_commit", "candidate_commit", "working_tree_clean", "changed_paths", "commands", "results", "blockers", "external_artifacts"],
    "properties": #{
        "status": #{ "type": "string", "enum": ["CHANGED", "NO_CHANGE", "BLOCKED", "INCONCLUSIVE"] },
        "summary": #{ "type": "string" },
        "baseline_commit": #{ "type": "string" },
        "candidate_commit": #{ "type": "string" },
        "working_tree_clean": #{ "type": "boolean" },
        "changed_paths": #{ "type": "array", "items": #{ "type": "string" } },
        "commands": #{ "type": "array", "items": #{ "type": "string" } },
        "results": #{ "type": "array", "items": #{ "type": "string" } },
        "blockers": #{ "type": "array", "items": #{ "type": "string" } },
        "external_artifacts": #{ "type": "array", "items": #{ "type": "string" } },
    },
};

phase("Implement");
if args == () || args.workspace == () || args.work_package == () || args.baseline_commit == () {
    let report = "Status: INCONCLUSIVE\n\nThis adapter requires args.workspace, args.work_package, and args.baseline_commit.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "required implementation arguments are missing" });
}
if type_of(args.workspace) != "string" || type_of(args.work_package) != "string" || type_of(args.baseline_commit) != "string" {
    let report = "Status: INCONCLUSIVE\n\nworkspace, work_package, and baseline_commit must be strings.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "implementation argument types are invalid" });
}
let work_package = args.work_package;
work_package.trim();
let baseline_commit = args.baseline_commit;
baseline_commit.trim();
if !is_absolute_forward_path(args.workspace) || work_package == "" || baseline_commit == "" || baseline_commit == "none" || baseline_commit != args.baseline_commit {
    let report = "Status: INCONCLUSIVE\n\nworkspace must be an absolute forward-slash path, and work_package/baseline_commit must be non-empty canonical strings.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "implementation argument contract failed" });
}

let prompt = "You are the implementation agent for Horizon Smart Industry Campus. Use tools now; do not answer from memory.\n";
prompt += "Read Plan/README.md first, then Plan/WORKFLOW.md, PRODUCT.md, ARCHITECTURE.md, ROADMAP.md, and DECISIONS.md.\n";
prompt += "Verify that Plan/README.md next_action authorizes this work package, the supplied baseline commit exists and is an ancestor of the current clean HEAD. The coordinator captures the exact start HEAD outside tracked files; do not require HEAD to equal baseline_commit.\n";
prompt += "The user-authorized work package is:\n";
prompt += json_encode(args.work_package);
prompt += "\nOnly modify files required by that package. Do not modify Plan/REVIEW.md, do not flip a Gate, do not create repository evidence directories, and do not perform an independent review of your own change.\n";
prompt += "Run every relevant validation command, record exact paths and outcomes, and create a candidate commit descended from the starting HEAD that the coordinator can review. If tools, baseline, or required evidence are unavailable, return INCONCLUSIVE rather than guessing.\n";
prompt += "Return only the structured implementation schema. Echo baseline_commit exactly. candidate_commit must be an exact commit hash or an empty string when no commit was created. CHANGED requires a clean working tree and a candidate commit.\n";
prompt += "Workspace: " + json_encode(args.workspace) + "\nBaseline commit: " + json_encode(args.baseline_commit);

let result = agent(prompt, #{
    label: "implementer",
    phase: "Implement",
    capability_mode: "all",
    output_schema: implementation_schema,
});

if result == () || result.success != true || result.output == () {
    let report = "Status: INCONCLUSIVE\n\nThe implementation agent did not return usable structured output.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, report: report, status: "INCONCLUSIVE", summary: "implementation infrastructure returned no usable result" });
}

let output = result.output;
let raw_report = json_encode(output);
let raw_report_path = write_scratch_file("implement-result.raw.json", raw_report);
if output.baseline_commit != args.baseline_commit {
    let report = "Status: INCONCLUSIVE\n\nThe implementation result did not bind to the requested baseline commit.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "implementation baseline binding failed" });
}
if output.status == "CHANGED" && (output.candidate_commit == "" || output.working_tree_clean != true) {
    let report = "Status: INCONCLUSIVE\n\nCHANGED requires an exact candidate commit and a clean working tree.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "implementation result consistency check failed" });
}
if output.status == "BLOCKED" && output.blockers.len() == 0 {
    let report = "Status: INCONCLUSIVE\n\nBLOCKED did not identify a concrete blocker.\n";
    let report_path = write_scratch_file("implement-report.md", report);
    complete(#{ path: report_path, raw_path: raw_report_path, report: report, status: "INCONCLUSIVE", summary: "implementation result consistency check failed" });
}

let report = json_encode(output);
let report_path = write_scratch_file("implement-result.json", report);
complete(#{ path: report_path, report: report, status: output.status, summary: output.summary, candidate_commit: output.candidate_commit });
