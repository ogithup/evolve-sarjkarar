"""MCLP-MILP selection (Planned Structure main model) -- GP2.

v0 uses the greedy `plan.make_plan` (same objective, demo parity). This module only fixes the
interface so the MILP (PuLP + HiGHS) can be dropped in and compared with the greedy result.
"""
from __future__ import annotations


def select_milp(g, sc, k: int, d_min: float, alpha: float, locks=(), bans=None, time_limit_s: float = 30.0):
    """Return a PlanResult like make_plan. Not implemented in v0 (deliberate deviation, see README)."""
    raise NotImplementedError("MILP selection is planned for GP2; v0 uses the greedy make_plan.")
