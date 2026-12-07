-- Blackwall backend schema (Supabase / Postgres).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to re-run: every statement uses IF NOT EXISTS.

-- Alerts, in the shared alert schema (agent/schemas.py).
create table if not exists alerts (
    alert_id        text primary key,
    timestamp       timestamptz not null,
    source          text not null default 'wazuh',
    rule_id         text not null,
    rule_name       text not null,
    rule_level      int,                       -- Wazuh rule.level, used by the baseline
    severity        text not null check (severity in ('low','medium','high','critical')),
    mitre_technique text,
    host_name       text not null,
    host_ip         text,
    "user"          text,
    process         jsonb not null default '{}'::jsonb,
    network         jsonb not null default '{}'::jsonb,
    file_hash       text,
    count           int not null default 1,
    raw             jsonb not null default '{}'::jsonb,
    label           text check (label in ('true_positive','false_positive','needs_human')),  -- ground truth for evaluation
    status          text not null default 'new' check (status in ('new','triaging','triaged','error')),
    created_at      timestamptz not null default now()
);
create index if not exists alerts_timestamp_idx on alerts (timestamp desc);
create index if not exists alerts_host_idx on alerts (host_name);

-- One row per triage run (the evaluation runs each alert 3 times, so there can be several).
create table if not exists verdicts (
    id               bigint generated always as identity primary key,
    alert_id         text not null references alerts(alert_id) on delete cascade,
    run_id           text,                     -- groups a batch evaluation run
    verdict          text not null check (verdict in ('true_positive','false_positive','needs_human')),
    confidence       real not null,
    mitre_technique  text,
    summary          text not null,
    reasoning        jsonb not null default '[]'::jsonb,
    proposed_actions jsonb not null default '[]'::jsonb,
    tool_calls       int not null default 0,
    duration_ms      int not null default 0,
    model            text,
    input_tokens     int not null default 0,
    output_tokens    int not null default 0,
    created_at       timestamptz not null default now()
);
create index if not exists verdicts_alert_idx on verdicts (alert_id, created_at desc);

-- Request-level trace of every triage call: latency, tokens, errors.
create table if not exists agent_traces (
    id           bigint generated always as identity primary key,
    alert_id     text not null references alerts(alert_id) on delete cascade,
    verdict_id   bigint references verdicts(id) on delete set null,
    ok           boolean not null,
    error        text,
    latency_ms   int not null,
    model        text,
    input_tokens int not null default 0,
    output_tokens int not null default 0,
    tool_calls   int not null default 0,
    created_at   timestamptz not null default now()
);

-- Proposed response actions. Nothing runs until a human approves it.
create table if not exists actions (
    id           bigint generated always as identity primary key,
    alert_id     text not null references alerts(alert_id) on delete cascade,
    verdict_id   bigint references verdicts(id) on delete set null,
    type         text not null check (type in ('isolate_host','block_ip','kill_process')),
    target       text not null,
    status       text not null default 'pending'
                 check (status in ('pending','approved','rejected','executed','failed')),
    dry_run      boolean not null default true,
    decided_by   text,
    decided_at   timestamptz,
    result       text,
    created_at   timestamptz not null default now()
);
create index if not exists actions_status_idx on actions (status);

-- Analyst feedback on a verdict (right / wrong).
create table if not exists feedback (
    id         bigint generated always as identity primary key,
    alert_id   text not null references alerts(alert_id) on delete cascade,
    verdict_id bigint references verdicts(id) on delete set null,
    correct    boolean not null,
    analyst    text not null,
    note       text,
    created_at timestamptz not null default now()
);

-- Threat-intel cache: VirusTotal (4/min, 500/day) and AbuseIPDB (1,000/day) are rate limited.
create table if not exists intel_cache (
    kind       text not null check (kind in ('ip','hash')),
    key        text not null,
    provider   text not null,
    result     jsonb not null,
    checked_at timestamptz not null default now(),
    primary key (kind, key)
);

-- Dashboard live updates (Member 5).
do $$
begin
    begin alter publication supabase_realtime add table alerts;   exception when others then null; end;
    begin alter publication supabase_realtime add table verdicts; exception when others then null; end;
    begin alter publication supabase_realtime add table actions;  exception when others then null; end;
end $$;
