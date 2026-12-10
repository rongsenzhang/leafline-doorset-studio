# QR encoder used for handover labels

The local copy of qrcode-generator 2.0.4 retains the original ES module and copyright notice. Leafline uses only the byte encoder and matrix reader to generate a four-module quiet zone and a human-readable SVG label. The QR payload contains a public Leafline URL and a demonstration trace ID. Generation runs in the browser.

* Author: Kazuhiko Arase.
* Upstream: [github.com/kazuhikoarase/qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).
* Distribution: [qrcode-generator 2.0.4 npm archive](https://registry.npmjs.org/qrcode-generator/-/qrcode-generator-2.0.4.tgz), verified against the npm SHA-512 integrity value `mZSiP6RnbHl4xL2Ap5HfkjLnmxfKcPWpWe/c+5XxCuetEenqmNFf1FH/ftXPCtFG5/TDobjsjz6sSNL0Sr8Z9g==`.
* Original module: `package/dist/qrcode.mjs`, SHA-256 `ea91d7118a5395289170da848b7c6758b996163bfbccf312591ab65a4911b7c0`.
* Licence: [MIT](LICENSE.txt).
