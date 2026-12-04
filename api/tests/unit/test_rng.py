import numpy as np

from sarjkarar.core.rng import gauss, mulberry32

# Values produced by the demo's JS mulberry(42) (PDF section 4.6)
JS_42 = [0.6011037519, 0.4482905590, 0.8524657935]


def test_mulberry32_first_three_match_js():
    r = mulberry32(42)
    assert [round(r(), 10) for _ in range(3)] == JS_42


def test_fixture_stream(fx):
    r = mulberry32(42)
    assert [r() for _ in range(5)] == fx["rng42"]
    g = gauss(mulberry32(7))
    assert [g() for _ in range(3)] == fx["gauss7"]


def test_block_equals_sequential():
    a, b = mulberry32(123), mulberry32(123)
    seq = [a() for _ in range(1000)]
    assert np.array_equal(b.block(1000), np.array(seq))
    assert a() == b()          # state advanced identically
    g1, g2 = gauss(mulberry32(9)), gauss(mulberry32(9))
    assert np.allclose(g2.block(500), [g1() for _ in range(500)], rtol=0, atol=1e-15)
    assert len(mulberry32(1).block(0)) == 0


def test_gauss_rejection_fallback():
    class R:
        s = 0
        vals = [0.0, 0.5, 0.25]
        def __call__(self):
            v = self.vals[self.s % 3]
            self.s += 1
            return v
        def block(self, n):
            return np.array([0.0] * n)
    g = gauss(R())
    out = g.block(1)
    assert np.isfinite(out).all()
