"""Runs an approved response action.

The agent never calls this. Only POST /actions/{id}/approve does, after a human clicks "Approve".
With DRY_RUN=true (the default, and what the demo uses) nothing touches the lab: we only
record what would have happened.
"""

from __future__ import annotations

import httpx

from . import config

DESCRIPTIONS = {
    "isolate_host": "isolate host {target} from the network (Wazuh active response)",
    "block_ip": "block IP {target} on the lab firewall",
    "kill_process": "kill process {target} on the affected host",
}


def execute(action_type: str, target: str, dry_run: bool) -> str:
    what = DESCRIPTIONS[action_type].format(target=target)  # KeyError is impossible: type is validated
    if dry_run:
        return f"DRY RUN: would {what}"
    if not config.LAB_RESPONSE_URL:
        raise RuntimeError("DRY_RUN=false but LAB_RESPONSE_URL is not set")
    r = httpx.post(f"{config.LAB_RESPONSE_URL}/{action_type}", json={"target": target}, timeout=30)
    r.raise_for_status()
    return f"EXECUTED: {what}"
