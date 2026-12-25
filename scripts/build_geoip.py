#!/usr/bin/env python3
"""Build the offline DB-IP Country Lite index from the pinned CSV.gz."""
import argparse
import gzip
import hashlib
import ipaddress
from pathlib import Path
import re
import struct

# https://download.db-ip.com/free/dbip-country-lite-2026-12.csv.gz
SHA256 = 'e6737dffa9fa0b5586ae25ccfebfd8fcc3d81bcc85e842735d414495a1c50fa0'
TARGET = Path(__file__).resolve().parents[1] / 'additions/browser/components/cloakfox/content/country.bin'


def build(path):
    # Each record stores the inclusive upper bound in network byte order and
    # the two-letter country. Only contiguous ranges can use this encoding.
    records = bytearray()
    count4 = 0
    digest = hashlib.sha256()
    next_start = {4: 0, 6: 0}
    with gzip.open(path, 'rb') as source:
        for line in source:
            digest.update(line)
            first, last, country = line.decode('ascii').strip().split(',')
            start, end = ipaddress.ip_address(first), ipaddress.ip_address(last)
            family = start.version
            if (family != end.version or start > end or int(start) != next_start[family]
                    or (family == 4 and next_start[6]) or not re.fullmatch('[A-Z]{2}', country)):
                raise ValueError(f'Invalid range starting at {first}')
            next_start[family] = int(end) + 1
            records.extend(end.packed)
            records.extend(country.encode('ascii'))
            count4 += family == 4
    if next_start != {4: 1 << 32, 6: 1 << 128} or digest.hexdigest() != SHA256:
        raise ValueError('Incomplete ranges or incorrect DB-IP release')
    return struct.pack('>4sI', b'CFX1', count4) + records


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv_gz', type=Path)
    TARGET.write_bytes(build(parser.parse_args().csv_gz))
