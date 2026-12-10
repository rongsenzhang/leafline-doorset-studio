# Reproduce the public rate checks

[Open the interactive benchmark](https://rongsenzhang.github.io/leafline-doorset-studio/public-rates.html). The public data supports three different purchasing questions. A channel spread for the **same** closer SKU is comparable on its published tax basis. A different doorset size or an incomplete pocket kit is a different supply item. The application computes each case independently.

## Evidence observed on 10 December 2026

| Item and source | Unit and dated price observation | Independent cross-check |
| --- | --- | --- |
| Briton 2003V.SES, sprayed silver | Door Hardware Online £50.99 ex VAT and £61.19 inc VAT per closer; WME £146.13 inc VAT per closer | Verify the specified SKU in both merchant pages and WME’s variant feed. The Allegion leaflet supplies the 2003V family limits of 1,100 mm door width and 80 kg mass, plus the SES finish code. Its PDF metadata is dated November 2017. No combined-assembly evidence was established. [Door Hardware Online](https://www.doorhardware-online.co.uk/briton-hardware-2003v-ses-door-hardware-online) · [WME](https://wmestore.co.uk/products/briton-adjustable-door-closer-2003v-ses) · [Manufacturer PDF, pp. 2–3](https://www.allegion.co.uk/content/dam/allegionuk/Downloads/Briton%202003V%20Door%20Closer%20leaflet.pdf#page=3) |
| Door Supplies Online prehung glazed FD30 doorset | WPFD1G27-Fire-Set, 686-mm leaf, £532.00 inc VAT. WPFD1G926-Fire-Set, 926-mm leaf, £541.00 inc VAT. Each is one base listing variant. | The [variant feed](https://www.doorsuppliesonline.co.uk/products/pre-assembled-primed-white-flush-1g-glazed-fire-door.js) gives the different SKUs, identifiers, prices in pence and sizes. The [product page](https://www.doorsuppliesonline.co.uk/products/pre-assembled-primed-white-flush-1g-glazed-fire-door) gives the tax basis, supply description and optional configurations. The 926-mm leaf is paired with a 996-mm set in the size label. |
| Portman pocket kits PFD30 SD / PFD30 ID | £608.00 / £804.00 ex VAT per kit. These are historical April 2025 list prices checked against the original edition in December 2026. | Width bands of 626–926 mm and 927–1,250 mm apply to the two selected rows for a door up to 2,100 mm high and 44 mm thick. Carriage is separately charged at cost. [Publisher’s PDF, price rows p. 5](https://portman-pocketdoors.co.uk/sites/default/files/2026-06/portman_price_list_april_2025.pdf#page=5) · [Terms p. 2](https://portman-pocketdoors.co.uk/sites/default/files/2026-06/portman_price_list_april_2025.pdf#page=2) |

The observation date identifies when Leafline checked these representations. The PDFs retain their own editions. Merchant pages can change by region, date, stock and customer terms. The compared figures cover listed goods; freight, installation, discounts, checked component compatibility and company costs require additional evidence. A known gross retail price stays gross. Missing net or gross values remain empty, including where an assumed tax percentage could yield a number. Multiplying published unit gross prices can round differently from an invoice that calculates tax on the net subtotal.

## Verify with the actual publisher files

From the repository root, install the [Python dependency](requirements.txt) and run:

```sh
python -m pip install -r research/public_rates/requirements.txt
python research/public_rates/verify.py /tmp/leafline-rates-fresh --fetch
node --test tests/public-rates.test.mjs
```

To verify the static historical price list independently, use `python research/public_rates/verify.py /tmp/portman-fresh --case kit --fetch`. The doorset and closer groups can also be run separately with `--case doorset` and `--case closer`.

The fetch option requires curl, a working connection and a new or empty directory. With the default `--case all` it downloads **six** original public responses and reports their SHA-256 hashes. The two PDFs must match the frozen edition hashes before any extraction is accepted. The program extracts the two catalogue rows and supplier terms with pypdf, checks the model-family figures in Allegion’s leaflet, reads prices from both merchants’ own storefronts, and checks variant IDs, sizes and amounts from the variant feeds. The storefront’s product-page VAT label for the prehung set was checked separately by reading its “Price (Inc VAT)” heading. Its taxable Boolean alone does not establish an inclusive selling price. See [public-rates.json](../../site/data/public-rates.json) for dates, identifiers, public links, locators, observed response lengths and SHA-256 values. No publisher PDF or merchant HTML is redistributed.

On a later visit, merchant page bytes may change as a result of dynamic content. The verifier compares the actual fields separately and fails if the checked values no longer agree. If a publisher declines a download, save the original response yourself using the corresponding `localName` from the manifest and verify the complete local directory without `--fetch`. A new edition or different observed price should receive a newly dated record.

Expected values in pence: `dho-closer.inc=6119`, `dho-closer.ex=5099`, `wme-closer.inc=14613`, `set-686.inc=53200`, `set-926.inc=54100`, `kit-standard.ex=60800`, `kit-intermediate.ex=80400`. For three closers the published gross extensions are £183.57 and £438.39, a £254.82 difference. The two channels describe the same SKU, but delivery and commercial terms can still differ.

The optional worked comparison reads the actual training pack’s Rev C D02. The 926-mm variant matches its nominal width and height, while the retailer describes an FD30 product and supplies no acoustic evidence in this observation. The training requirement is FD60S and 35 dB. The worked comparison retains a hold and leaves the existing training price untouched.

For the interactive checks, serve `site/` locally and run `node tests/public-rates-browser.mjs` with Playwright installed. Set `QA_BASE_URL` to the site root and `QA_BROWSER` to `chromium` or `webkit`. It checks the 320, 390 and 1,440 px layouts, both SKU prices, missing rates, D02 requirement comparison and downloadable receipts.
