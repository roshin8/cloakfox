# Offline region suggestions

Open **about:cloakfox → Language & region → Region → Suggest a region from an IP address**. Paste a public IPv4 or IPv6 address and choose **Look up country**. Choose a matching preset to preview the language and timezone. Only **Save region** writes those settings to the selected container. Review any existing coordinates separately.

The lookup reads a packaged country index on demand. It never fetches a public address or contacts a lookup service. The address stays in the input until you close the section or change containers. The IP conflict checker is a separate opt-in feature.

IP allocation is an approximate indicator of country. A country can have multiple timezones and languages. The picker offers a subset of common presets. If there is no preset for a country, the result still shows its name and you can enter the settings manually.

## Data and attribution

[IP geolocation by DB-IP](https://db-ip.com/) using [IP to Country Lite](https://db-ip.com/db/download/ip-to-country-lite), December 2026, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled index converts the original contiguous CSV ranges into inclusive upper bounds and two-letter country codes. The browser filters local and special addresses before lookup.

To reproduce the index, download the [pinned CSV archive](https://download.db-ip.com/free/dbip-country-lite-2026-12.csv.gz) and run the following commands from the checkout.

```sh
python3 scripts/build_geoip.py dbip-country-lite-2026-12.csv.gz
node --test tests/fingerprint/test_region_country.mjs
```

The generator verifies the uncompressed SHA-256 digest before writing. Refreshing the dataset requires checking the publisher’s checksum, updating the digest, date and attribution, regenerating the index and reviewing the lookup tests. No scheduled downloads run in the browser.
