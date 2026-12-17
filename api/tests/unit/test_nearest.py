"""#94: the picked cell first, then the nearest suitable cells."""
import numpy as np

from sarjkarar.core import advise as A


def test_pick_first_then_nearest_spaced_and_suitable():
    xy = np.array([[0.0, 0.0], [0.1, 0.0], [0.4, 0.0], [0.5, 0.0], [0.8, 0.0], [1.2, 0.0]])
    score = np.array([50, 90, 39, 45, 60, 99])
    ok = score >= 40
    # 1 is too close to the pick, 2 is below the threshold; nearest first, not best first
    assert A.nearest_first(xy, ok, score, (0.0, 0.0), 0, count=2, d_min=0.3) == [0, 3, 4]
    assert A.nearest_first(xy, ok, score, (0.0, 0.0), 0, count=9, d_min=0.3) == [0, 3, 4, 5]


def test_unsuitable_pick_is_not_listed():
    xy = np.array([[0.0, 0.0], [0.4, 0.0], [0.8, 0.0]])
    score = np.array([10, 50, 60])
    assert A.nearest_first(xy, score >= 40, score, (0.0, 0.0), 0, count=5, d_min=0.3) == [1, 2]
    assert A.nearest_first(xy, score >= 99, score, (0.0, 0.0), None, count=5, d_min=0.3) == []
