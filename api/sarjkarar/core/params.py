"""Plain parameter containers for the core. Loading YAML is done outside the core (settings.py)."""
from __future__ import annotations

from dataclasses import dataclass, field

NK = 7
CRITERIA = ("trafik", "nufus", "market", "anayol", "elektrik", "rakip", "arsa")
W0 = (0.28, 0.22, 0.16, 0.12, 0.07, 0.10, 0.05)


@dataclass(frozen=True)
class CoreParams:
    window_km: tuple[float, float] = (6.4, 5.2)
    cover_r: float = 0.6
    access_r: float = 0.8
    stab_r: float = 0.2
    stab_kernel_r: float = 0.5
    mc_runs: int = 1000
    mc_sigma: float = 0.4
    mc_seed: int = 42
    mc_mode: str = "lognormal"        # lognormal | dirichlet
    mc_beta: float = 50.0
    noise_runs: int = 200
    noise_rel_sd: float = 0.10
    noise_seed: int = 7
    sim_tol_km: float = 0.3
    cell_test_tol_km: float = 0.35
    rel_good: float = 0.85
    rel_mid: float = 0.60
    cr_limit: float = 0.10
    ri_7: float = 1.32
    saaty: tuple[int, ...] = (1, 3, 5, 7, 9)
    ahp_method: str = "geomean"       # geomean | eigen
    distance_fn: str = "exp"          # exp | fuzzy
    fuzzy: dict = field(default_factory=lambda: {"trafik": (0.1, 1.0), "anayol": (0.1, 1.5),
                                                  "elektrik": (0.2, 2.0), "rakip": (0.0, 1.5)})
    mask_near_dc_km: float | None = None
    rival_ac_share: float = 0.0
    strict_slope: bool = True         # locks obey the hard rules (slope, excluded area, d_min); False = demo
    mask_priority: dict = field(default_factory=lambda: {1: 3, 2: 2, 5: 1})
    backtest_k: int = 5
    backtest_hit_r: float = 0.5
    backtest_trials: int = 300
    backtest_seed: int = 99
    charger_rule: dict = field(default_factory=lambda: {"road_km": 0.3, "traffic_min": 0.6,
                                                         "dc_kw": 120, "ac_kw": 22})
    inner: dict | None = None         # criteria_inner: the extra layers inside Trafik / Elektrik / Ana yol / Rakip (None = demo formulas)

    @classmethod
    def from_config(cls, cfg: dict) -> "CoreParams":
        mc = cfg.get("MC", {})
        nt = cfg.get("noise_test", {})
        rel = cfg.get("reliability", {})
        bt = cfg.get("backtest", {})
        kw = dict(
            window_km=tuple(cfg.get("window_km", (6.4, 5.2))),
            cover_r=cfg.get("COVER_R", 0.6), access_r=cfg.get("ACCESS_R", 0.8),
            stab_r=cfg.get("STAB_R", 0.2), stab_kernel_r=cfg.get("stab_kernel_R", 0.5),
            mc_runs=mc.get("runs", 1000), mc_sigma=mc.get("sigma", 0.4), mc_seed=mc.get("seed", 42),
            mc_beta=mc.get("beta", 50.0), mc_mode=cfg.get("mc_mode", "lognormal"),
            noise_runs=nt.get("runs", 200), noise_rel_sd=nt.get("rel_sd", 0.1), noise_seed=nt.get("seed", 7),
            sim_tol_km=cfg.get("sim_tol_km", 0.3), cell_test_tol_km=cfg.get("cell_test_tol_km", 0.35),
            rel_good=rel.get("good", 0.85), rel_mid=rel.get("mid", 0.6),
            cr_limit=cfg.get("cr_limit", 0.1), ri_7=cfg.get("RI_7", 1.32),
            saaty=tuple(cfg.get("SAATY", (1, 3, 5, 7, 9))), ahp_method=cfg.get("ahp_method", "geomean"),
            distance_fn=cfg.get("distance_fn", "exp"),
            fuzzy={k: tuple(v) for k, v in cfg.get("fuzzy", {}).items()} or None,
            mask_near_dc_km=cfg.get("mask_near_dc_km"), rival_ac_share=cfg.get("rival_ac_share", 0.0),
            strict_slope=cfg.get("strict_slope", True),
            mask_priority={int(k): v for k, v in cfg.get("mask_priority", {1: 3, 2: 2, 5: 1}).items()},
            backtest_k=bt.get("k", 5), backtest_hit_r=bt.get("hit_r", 0.5),
            backtest_trials=bt.get("random_trials", 300), backtest_seed=bt.get("seed", 99),
            charger_rule=cfg.get("charger_rule") or None,
            inner=cfg["criteria_inner"] if (cfg.get("criteria_inner") or {}).get("enabled") else None,
        )
        return cls(**{k: v for k, v in kw.items() if v is not None})


@dataclass(frozen=True)
class PlanParams:
    k: int = 10
    d_min: float = 1.0
    alpha: float = 0.6
