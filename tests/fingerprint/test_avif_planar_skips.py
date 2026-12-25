"""AVIF row padding belongs in the stride, never the per-pixel skip."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2] / "firefox-src"


class AVIFSkips(unittest.TestCase):
    def test_actual_dav1d_aom_assignments(self):
        header = (ROOT / "gfx/layers/ImageContainer.h").read_text()
        decoder = (ROOT / "image/decoders/nsAVIFDecoder.cpp").read_text()
        for plane in ("Y", "Cb", "Cr"):
            self.assertIn(f"int32_t m{plane}Skip = 0;", header)
            self.assertNotIn(f"m{plane}Skip", decoder)
        for field, index, channel in (("Y", 0, "Y"), ("CbCr", 1, "U")):
            self.assertIn(f"data->m{field}Stride = aPicture->stride[{index}];", decoder)
            self.assertIn(f"data->m{field}Stride = colorImage->stride[AOM_PLANE_{channel}];", decoder)
