"""Comparison logic only. Synthetic reports provide no hardware evidence."""
import unittest

from probe_hardware_consistency import LENGTHS, compare


def fixture(arch):
    return dict(arch=arch, version="159", fixture=1,
                metrics={key: [size, 0.5, 0.3, 0.2] for key, size in LENGTHS.items()})


class HardwareReports(unittest.TestCase):
    def test_equal_and_different(self):
        a, b = fixture("arm64"), fixture("x86_64")
        self.assertEqual(compare(a, b), [])
        for name in LENGTHS:
            with self.subTest(name=name):
                b = fixture("x86_64")
                b["metrics"][name][2] += 0.001
                self.assertEqual(compare(a, b), [name])

    def test_inconclusive(self):
        a = fixture("arm64")
        for change in [dict(arch="arm64"), dict(version="158"), dict(fixture=2),
                       dict(metrics={}), dict(metrics=None)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                compare(a, fixture("x86_64") | change)

    def test_missing_or_invalid_audio(self):
        for row in [[], [960, 0, 0, 0], [960, 1, float("nan"), 1], [1, 1, 1, 1]]:
            b = fixture("x86_64")
            b["metrics"]["opus"] = row
            with self.subTest(row=row), self.assertRaises(ValueError):
                compare(fixture("arm64"), b)
