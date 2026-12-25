from pathlib import Path
import sys
import unittest
import xml.etree.ElementTree as ET
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from release_update import update_xml, validate_mar_info
class UpdateXML(unittest.TestCase):
    def test_native_complete_patch(self):
        xml = update_xml('155.0.1', '20260908010101', 'https://updates.owner.net/release.mar', 50, 'a'*128)
        patch = ET.fromstring(xml).find('update/patch')
        self.assertEqual(patch.attrib['hashFunction'], 'sha512')
        self.assertEqual(patch.attrib['type'], 'complete')
    def test_unsafe_metadata(self):
        for url in ['http://updates.owner.net/a.mar', 'https://user@updates.owner.net/a.mar', 'https://updates.owner.net/a.dmg']:
            with self.assertRaises(ValueError):
                update_xml('155.0.1','20260908010101',url,10,'a'*128)

class SignedChannels(unittest.TestCase):
    def test_only_exact_channel_and_product_are_accepted(self):
        for channel, other in [('release', 'beta'), ('beta', 'release')]:
            info = f'  - MAR channel name: cloakfox-{channel}\n  - Product version: 162.0.1\n'
            validate_mar_info(info, channel, '162.0.1')
            for invalid in (info.replace(channel, other), info.replace('162', '159'),
                            info + info, info.replace('cloakfox-', ''), ''):
                with self.subTest(info=invalid), self.assertRaises(ValueError):
                    validate_mar_info(invalid, channel, '162.0.1')
